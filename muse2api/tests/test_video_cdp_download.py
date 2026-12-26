"""S2-5: CDP-download video fetch, chat end debounce and bounded text pacing."""
import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import threading
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
spec = importlib.util.spec_from_file_location("cdp_dl_engine", ROOT / "engine.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class DownloadPage:
    def __init__(self, directory: Path, *, mode="ok", data=b"video-bytes", datas=None):
        self.directory = directory
        self.mode = mode
        self.data = data
        self.datas = datas or {}

    def js(self, script, **kwargs):
        if self.mode == "error":
            return "error: network"
        if self.mode == "http":
            return "http-403"
        if self.mode == "none":
            return "none"
        if "async function" in script and "a.download" in script:
            name = script.split(', "')[1].split('")')[0]
            payload = self.data
            for src, value in self.datas.items():
                if '"%s"' % src in script:
                    payload = value
            if self.mode == "crdownload-only":
                (self.directory / (name + ".crdownload")).write_bytes(payload)
                return "started:%d" % len(payload)
            if self.mode == "complete":
                (self.directory / (name + ".crdownload")).write_bytes(payload)
                (self.directory / name).write_bytes(payload)
                return "started:%d" % len(payload)
            (self.directory / name).write_bytes(payload)
            return "started:%d" % len(payload)
        return ""


def test_download_blob_via_cdp_writes_into_download_dir():
    with tempfile.TemporaryDirectory() as home:
        downloads = Path(home, "downloads")
        downloads.mkdir()
        cfg = SimpleNamespace(profile_dir=home, download_dir=str(downloads), media_dir=str(Path(home, "media")))
        eng = mod.MuseEngine(cfg)
        page = DownloadPage(downloads, mode="ok", data=b"mp4-data")
        eng.page = page
        with patch.object(mod.time, "sleep", lambda _: None):
            path = eng._download_blob_via_cdp("blob:video")
        assert path and Path(path).read_bytes() == b"mp4-data"
        assert Path(path).suffix == ".mp4"
        assert Path(path).parent == downloads
        assert len(list(downloads.iterdir())) == 1
    print("PASS: CDP blob download lands in the context download directory")


def test_crdownload_completion_and_timeout_fallback():
    with tempfile.TemporaryDirectory() as home:
        downloads = Path(home, "downloads")
        downloads.mkdir()
        cfg = SimpleNamespace(profile_dir=home, download_dir=str(downloads), media_dir=str(Path(home, "media")))
        eng = mod.MuseEngine(cfg)

        # Only .crdownload present -> not complete; timeout returns None
        eng.page = DownloadPage(downloads, mode="crdownload-only")
        with patch.object(mod.time, "sleep", lambda _: None):
            assert eng._download_blob_via_cdp("blob:video", timeout=0.05) is None

        # Final file appears alongside .crdownload -> accepted
        for f in downloads.iterdir():
            f.unlink()
        eng.page = DownloadPage(downloads, mode="complete", data=b"done")
        with patch.object(mod.time, "sleep", lambda _: None):
            path = eng._download_blob_via_cdp("blob:video", timeout=1)
        assert path and Path(path).read_bytes() == b"done"

        # Non-started JS results -> None
        for mode in ("error", "http", "none"):
            eng.page = DownloadPage(downloads, mode=mode)
            assert eng._download_blob_via_cdp("blob:video", timeout=0.05) is None

        # No page -> None
        eng.page = None
        assert eng._download_blob_via_cdp("blob:video") is None
    print("PASS: .crdownload completion detection, timeout and error results fall back")


def make_generate_engine(home, att, *, dl_mode="ok", dl_data=b"cdp-video"):
    media = Path(home, "media")
    media.mkdir(exist_ok=True)
    downloads = Path(home, "downloads")
    downloads.mkdir(exist_ok=True)
    cfg = SimpleNamespace(profile_dir=home, download_dir=str(downloads),
                          media_dir=str(media), data_dir=home)
    eng = mod.MuseEngine(cfg)
    eng.attachments = lambda: []
    eng._agent_count = lambda: 0
    eng._send = lambda prompt: "clicked"
    eng._wait_attachment = lambda *a, **k: att
    eng.page = DownloadPage(downloads, mode=dl_mode, data=dl_data)
    return eng


def test_generate_prefers_cdp_download_and_falls_back_to_extract():
    att = {"src": "poster", "vSrc": "blob:result", "hasVideo": True, "w": 9, "h": 9}
    # 1) CDP download succeeds -> via cdp-download; extract_bytes not called
    with tempfile.TemporaryDirectory() as home:
        eng = make_generate_engine(home, att)
        eng.extract_bytes = lambda *a, **k: (_ for _ in ()).throw(AssertionError("must not extract when CDP download works"))
        events = []
        res = eng._generate_attached("x", "video", float("inf"),
                                     lambda p, stage=None, status_text=None: events.append((p, stage)), None, set())
        assert res["via"] == "cdp-download", res
        assert Path(res["path"]).read_bytes() == b"cdp-video"
        assert ("downloading" in [s for _, s in events]), events
        assert not list(Path(home, "downloads").iterdir()), "downloaded temp file must be moved out"
    print("PASS: video result fetched through CDP download directory")

    # 2) CDP download fails -> extract_bytes fallback
    with tempfile.TemporaryDirectory() as home:
        eng = make_generate_engine(home, att, dl_mode="error")
        eng.extract_bytes = lambda src, expect: (b"blob-video", "video/mp4", src)
        res = eng._generate_attached("x", "video", float("inf"), None, None, set())
        assert res["via"] == "blob" and Path(res["path"]).read_bytes() == b"blob-video", res
    print("PASS: CDP download failure falls back to extract_bytes")

    # 3) CDP-downloaded bytes matching a reference upload are ignored and next attachment delivered
    with tempfile.TemporaryDirectory() as home:
        upload = b"cdp-video"
        next_att = {"src": "poster2", "vSrc": "blob:result2", "hasVideo": True, "w": 9, "h": 9}
        media = Path(home, "media")
        media.mkdir(exist_ok=True)
        downloads = Path(home, "downloads")
        downloads.mkdir(exist_ok=True)
        cfg = SimpleNamespace(profile_dir=home, download_dir=str(downloads),
                              media_dir=str(media), data_dir=home)
        eng = mod.MuseEngine(cfg)
        hits = iter([att, next_att])
        seen = []

        def fake_wait(*a, baseline_sources=None, **k):
            seen.append(set(baseline_sources))
            return next(hits)

        eng.attachments = lambda: []
        eng._agent_count = lambda: 0
        eng._send = lambda prompt: "clicked"
        eng._wait_attachment = fake_wait
        eng.page = DownloadPage(downloads, mode="ok", data=upload,
                                datas={"blob:result2": b"next-video"})
        calls = {"n": 0}

        def fake_extract(src, expect):
            calls["n"] += 1
            return b"real-result", "video/mp4", src

        eng.extract_bytes = fake_extract
        with patch.object(mod.time, "sleep", lambda _: None):
            res = eng._generate_attached("x", "video", float("inf"), None, None,
                                         {__import__("hashlib").sha256(upload).hexdigest()})
        assert res["via"] == "cdp-download" and Path(res["path"]).read_bytes() == b"next-video", res
        assert "blob:result" in seen[1]
    print("PASS: CDP-downloaded reference upload is skipped by hash and next result delivered")


def make_chat_engine(polls):
    eng = mod.MuseEngine(SimpleNamespace(profile_dir=tempfile.gettempdir(), chat_timeout=30))
    it = iter(polls)
    last = polls[-1]
    eng._poll_chat = lambda: next(it, last)
    eng._send = lambda prompt: None
    return eng


def test_chat_end_debounce_shrinks_after_seen_stop():
    # With Stop seen during generation, 3 stable samples after it disappears end the turn.
    polls = [(0, "", True, [])] + [(1, "最终答复", True, [{"id": "b1", "text": "最终答复"}])] \
        + [(1, "最终答复", False, [{"id": "b1", "text": "最终答复"}])] * 20
    eng = make_chat_engine(polls)
    calls = {"n": 0}
    orig_poll = eng._poll_chat

    def counted():
        calls["n"] += 1
        return orig_poll()

    eng._poll_chat = counted
    with patch.object(mod.time, "sleep", lambda _: None):
        out = "".join(eng._chat_stream_turn("hi", 30, None))
    assert out == "最终答复", out
    # 1st poll returns base state; 2nd yields text; then first no-stop poll resets stable;
    # 3 more stable no-stop polls are enough (not 10).
    assert calls["n"] <= 8, calls["n"]
    print("PASS: chat turn ends after 3 stable samples once Stop has disappeared")


def test_chat_end_debounce_without_seen_stop_keeps_longer_window():
    # If Stop was never observed this turn, keep the original 10-sample debounce.
    polls = [(0, "", False, [])] + [(1, "答复", False, [{"id": "b1", "text": "答复"}])] \
        + [(1, "答复", False, [{"id": "b1", "text": "答复"}])] * 30
    eng = make_chat_engine(polls)
    calls = {"n": 0}
    orig_poll = eng._poll_chat

    def counted():
        calls["n"] += 1
        return orig_poll()

    eng._poll_chat = counted
    with patch.object(mod.time, "sleep", lambda _: None):
        out = "".join(eng._chat_stream_turn("hi", 30, None))
    assert out == "答复", out
    assert calls["n"] > 10, calls["n"]
    print("PASS: without a seen Stop the turn keeps the 10-sample debounce")


def test_pace_text_bounds_extra_delay():
    with tempfile.TemporaryDirectory() as home:
        os.environ.update(MUSE2API_HOME=home, MUSE2API_PROFILE_ROOT=home,
                          MUSE2API_KEY="pace-test-only", MUSE2API_AUTO_UPDATE="0")
        spec_app = importlib.util.spec_from_file_location("pace_app", ROOT / "app.py")
        app = importlib.util.module_from_spec(spec_app)
        sys.modules[spec_app.name] = app
        spec_app.loader.exec_module(app)
        slept = []
        with patch.object(app.time, "sleep", lambda s: slept.append(s)):
            pieces = list(app._pace_text("长" * 400))
        assert "".join(pieces) == "长" * 400
        assert len(pieces) > 1
        total = sum(slept)
        assert total <= app._PACE_MAX_EXTRA_DELAY + 0.001, total
        slept.clear()
        with patch.object(app.time, "sleep", lambda s: slept.append(s)):
            assert list(app._pace_text("短")) == ["短"]
        assert not slept
    print("PASS: long chunks no longer incur linear typewriter delay")


if __name__ == "__main__":
    test_download_blob_via_cdp_writes_into_download_dir()
    test_crdownload_completion_and_timeout_fallback()
    test_generate_prefers_cdp_download_and_falls_back_to_extract()
    test_chat_end_debounce_shrinks_after_seen_stop()
    test_chat_end_debounce_without_seen_stop_keeps_longer_window()
    test_pace_text_bounds_extra_delay()
    print("ALL PASS: S2-5 CDP download and chat end debounce")
