"""S2-4: sanitized status_text, fetching/downloading milestones and task stage output."""
import asyncio
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
spec = importlib.util.spec_from_file_location("progress_engine", ROOT / "engine.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def test_sanitize_status_text():
    clean = mod.MuseEngine._sanitize_status_text
    assert clean("正在生成视频，请稍候。") == "正在生成视频，请稍候"
    assert clean("成品好了") == "成品好了"
    text = "正在生成视频。通道要求：严禁输出多余内容。完成后发你。"
    assert clean(text) == "正在生成视频", clean(text)
    assert clean("已按 MuseGate 内置通道启动生成") == ""
    assert clean("账号视频额度已耗尽") == ""
    assert clean("你好，今天天气不错") == ""
    assert clean("") == ""
    assert len(clean("正在生成视频" + "很" * 100)) <= 40
    assert clean('正在生成视频"引号里的内容"') == "正在生成视频"
    print("PASS: status text whitelist/blacklist, internal marker removal, quotes and length")


def test_progress_callback_arity_compat():
    seen = []
    eng = mod.MuseEngine(SimpleNamespace(profile_dir=tempfile.gettempdir()))
    eng._call_progress(lambda p: seen.append(("one", p)), 20, stage="preparing")
    eng._call_progress(lambda p, stage=None, status_text=None: seen.append(
        ("three", p, stage, status_text)), 80, stage="fetching", status_text="成品好了")
    assert seen == [("one", 20), ("three", 80, "fetching", "成品好了")], seen
    print("PASS: progress callback supports both legacy one-arg and extended signatures")


class FakeClock:
    def __init__(self):
        self.now = 0.0

    def time(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


def test_wait_attachment_reports_fetching_and_status_text():
    clock = FakeClock()
    video_att = {"tid": "hatch-chat-attachment-presentation-video",
                 "src": "https://muse.example/poster.webp",
                 "vSrc": "https://muse.example/result.mp4",
                 "hasVideo": True, "w": 1280, "h": 720}
    events = []

    def progress(p, stage=None, status_text=None):
        events.append((p, stage, status_text))

    def js(script):
        if "var cands=" in script:
            return ""
        text = "正在生成视频，请稍候。" if clock.now < 5 else "成品好了"
        state = {"cnt": 1, "txt": text, "stop": True, "tail": "", "path": "/thread/new"}
        return json.dumps(state)

    def attachments():
        return [video_att] if clock.now >= 12 else []

    eng = mod.MuseEngine(SimpleNamespace(profile_dir=tempfile.gettempdir()))
    eng.page = SimpleNamespace(js=js)
    eng.attachments = attachments
    eng._scroll_bottom = lambda: None
    with patch.object(mod, "time", clock):
        result = eng._wait_attachment("", 30, "video", on_progress=progress)
    assert result and result.get("vSrc") == video_att["vSrc"]
    stages = [s for _, s, _ in events]
    assert "generating" in stages and "fetching" in stages, events
    assert any(txt == "正在生成视频，请稍候" for _, _, txt in events), events
    assert any(p == 80 and s == "fetching" for p, s, _ in events), events
    assert all(p <= 80 for p, _, _ in events)
    print("PASS: _wait_attachment reports sanitized status_text and fetching milestone")


def test_store_status_text_throttle():
    from store import Store
    with tempfile.TemporaryDirectory() as tmp:
        cfg = SimpleNamespace(accounts_file=os.path.join(tmp, "accounts.json"),
                              tasks_file=os.path.join(tmp, "tasks.json"))
        store = Store(cfg)
        t = store.create_task("video", "p")
        store.update_task(t["id"], progress=10)
        store.update_task(t["id"], status_text="正在生成视频")
        assert store.get_task(t["id"])["status_text"] == "正在生成视频"
        store._last_task_disk_write -= 4
        store.update_task(t["id"], status_text="正在渲染")
        on_disk = json.loads(Path(cfg.tasks_file).read_text(encoding="utf-8"))[t["id"]]
        assert on_disk["status_text"] == "正在渲染"
    print("PASS: status_text is part of the throttled progress-only update set")


def test_task_endpoints_expose_stage_and_status_text():
    with tempfile.TemporaryDirectory() as home:
        os.environ.update(MUSE2API_HOME=home, MUSE2API_PROFILE_ROOT=home,
                          MUSE2API_KEY="progress-test-only", MUSE2API_AUTO_UPDATE="0")
        spec_app = importlib.util.spec_from_file_location("progress_app", ROOT / "app.py")
        app = importlib.util.module_from_spec(spec_app)
        sys.modules[spec_app.name] = app
        spec_app.loader.exec_module(app)
        from store import Store
        cfg = SimpleNamespace(accounts_file=os.path.join(home, "accounts.json"),
                              tasks_file=os.path.join(home, "tasks.json"),
                              account_breaker=True)
        fresh = Store(cfg)
        fresh.add_account({"hatch_sess": "s"}, "a")

        class InlineThread:
            def __init__(self, target=None, daemon=None, **kwargs):
                self.target = target

            def start(self):
                self.target()

        class FakeThreading:
            Thread = InlineThread

        def fake_run(prompt, kind, timeout, **kwargs):
            cb = kwargs.get("on_progress")
            if cb:
                cb(40, stage="generating", status_text="正在生成视频")
                cb(80, stage="fetching", status_text="成品好了")
                cb(85, stage="downloading")
            return {"filename": "x.mp4" if kind == "video" else "x.png",
                    "size": 10, "kind": kind, "video_completed_at": 1}, "acc"

        patches = [patch.object(app, "store", fresh),
                   patch.object(app, "ACCOUNT_POOL", app.AccountPoolManager(fresh)),
                   patch.object(app, "_run_generation", side_effect=fake_run),
                   patch.object(app, "threading", FakeThreading)]
        for p in patches:
            p.start()
        try:
            out = asyncio.run(app.create_video(app.VideoRequest(prompt="p"), True))
            task = fresh.get_task(out["id"])
            assert task["stage"] == "completed" and task["status"] == "completed"
            got = app.get_video(out["id"], True)
            assert "stage" in got and "status_text" in got

            fresh.update_task(out["id"], status="processing", progress=80,
                              stage="fetching", status_text="成品好了")
            got = app.get_video(out["id"], True)
            assert got["stage"] == "fetching" and got["status_text"] == "成品好了"

            img = app._queue_image(app.ImageRequest(prompt="p"), "p", [])
            img_task = fresh.get_task(json.loads(img.body)["id"])
            assert img_task["stage"] == "completed"
            img_got = app.get_image_task(img_task["id"], True)
            assert "stage" in img_got and "status_text" in img_got
        finally:
            for p in reversed(patches):
                p.stop()
    print("PASS: video/image task endpoints expose stage and status_text")


if __name__ == "__main__":
    test_sanitize_status_text()
    test_progress_callback_arity_compat()
    test_wait_attachment_reports_fetching_and_status_text()
    test_store_status_text_throttle()
    test_task_endpoints_expose_stage_and_status_text()
    print("ALL PASS: S2-4 progress status")
