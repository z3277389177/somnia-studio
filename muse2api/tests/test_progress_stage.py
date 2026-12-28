"""Stage/status_text progress bridge and task response compatibility tests (no network, no browser)."""
from __future__ import annotations

import json
import os
import sys
import tempfile
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT))

_HOME = tempfile.mkdtemp(prefix="m2a-progress-test-")
os.environ.update(
    MUSE2API_HOME=_HOME,
    MUSE2API_PROFILE_ROOT=_HOME,
    MUSE2API_KEY="progress-test-only",
    MUSE2API_TRANSPORT="noise",
    MUSE2API_AUTO_UPDATE="0",
)

from muse2api import app, rust_bridge  # noqa: E402
from muse2api.config import Config  # noqa: E402
from muse2api.store import Store  # noqa: E402


class _FakeResp:
    def __init__(self, lines):
        self._lines = lines

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def raise_for_status(self):
        return None

    def iter_lines(self, decode_unicode=True):
        return iter(self._lines)


class _FakeSession:
    def __init__(self, lines, capture):
        self.lines, self.capture = lines, capture

    def post(self, url, **kwargs):
        self.capture.append({"url": url, **kwargs})
        return _FakeResp(self.lines)


def test_rust_bridge_generate_streams_progress_and_result():
    lines = [
        json.dumps({"type": "progress", "progress": 40, "stage": "generating"}),
        json.dumps({"type": "progress", "progress": 60, "stage": "generating", "status_text": "正在渲染 5 秒视频"}),
        json.dumps({"type": "progress", "progress": 80, "stage": "fetching"}),
        json.dumps({"type": "progress", "progress": 85, "stage": "downloading"}),
        json.dumps({"type": "result", "ok": True, "result": {"filename": "video.mp4", "size": 12, "kind": "video"}}),
    ]
    capture = []
    client = SimpleNamespace(
        engine=SimpleNamespace(cfg=SimpleNamespace(rust_worker_port=18619, media_dir=_HOME)),
        account_id="acc-1", proxy=None,
    )
    seen = []
    with patch.object(rust_bridge, "_get_session", return_value=_FakeSession(lines, capture)):
        res = rust_bridge.generate_via_rust(
            client, {"vm_id": "vm", "token": "t"}, "prompt", "video", 30.0, [],
            on_progress=lambda p, stage=None, status_text=None: seen.append((p, stage, status_text)),
        )
    assert res == {"filename": "video.mp4", "size": 12, "kind": "video"}, res
    assert seen[0] == (20, "preparing", None), seen
    assert seen[1] == (40, "generating", None), seen
    assert seen[2] == (60, "generating", "正在渲染 5 秒视频"), seen
    assert seen[3] == (80, "fetching", None), seen
    assert seen[4] == (85, "downloading", None), seen
    assert capture and capture[0]["stream"] is True, capture
    print("PASS: rust_bridge generate consumes NDJSON progress and returns final result")


def test_rust_bridge_generate_error_event_raises_domain_error():
    lines = [json.dumps({"type": "error", "ok": False, "error_kind": "quota", "message": "7-day video limit reached"})]
    capture = []
    client = SimpleNamespace(
        engine=SimpleNamespace(cfg=SimpleNamespace(rust_worker_port=18619, media_dir=_HOME)),
        account_id="acc-1", proxy=None,
    )
    with patch.object(rust_bridge, "_get_session", return_value=_FakeSession(lines, capture)):
        try:
            rust_bridge.generate_via_rust(client, {"vm_id": "vm", "token": "t"}, "p", "video", 30.0, [])
        except app.MuseQuotaExhaustedError as exc:
            assert "7-day video limit reached" in str(exc)
        else:
            raise AssertionError("quota error event must raise MuseQuotaExhaustedError")
    print("PASS: rust_bridge generate surfaces worker error events as domain errors")


def test_task_responses_expose_stage_and_status_text():
    with tempfile.TemporaryDirectory() as tmp:
        cfg = Config(base_dir=tmp, db_path=os.path.join(tmp, "muse2api.db"), account_breaker=True)
        cfg.ensure_dirs()
        fresh = Store(cfg)
        img = fresh.create_task("image", "cat")
        fresh.update_task(img["id"], status="processing", progress=40, stage="generating", status_text="正在绘制")
        vid = fresh.create_task("video", "dog")
        fresh.update_task(vid["id"], status="processing", progress=80, stage="fetching", status_text="已出片")
        legacy = fresh.create_task("video", "legacy")
        fresh.update_task(legacy["id"], status="queued", progress=0)
        with patch.object(app, "store", fresh):
            img_out = app.get_image_task(img["id"], True)
            vid_out = app.get_video(vid["id"], True)
            legacy_out = app.get_video(legacy["id"], True)
        assert img_out["stage"] == "generating" and img_out["status_text"] == "正在绘制", img_out
        assert img_out["progress"] == 40
        assert vid_out["stage"] == "fetching" and vid_out["progress"] == 80, vid_out
        assert legacy_out["stage"] == "queued" and legacy_out["status_text"] == "", legacy_out
    print("PASS: image/video task GET exposes stage and status_text with legacy defaults")


def test_video_task_create_and_image_queue_include_stage():
    with tempfile.TemporaryDirectory() as tmp:
        cfg = Config(base_dir=tmp, db_path=os.path.join(tmp, "muse2api.db"), account_breaker=True)
        cfg.ensure_dirs()
        fresh = Store(cfg)
        acc = fresh.add_account({"hatch_sess": "s"}, "s")
        fresh.mark(acc["id"], True, "")
        with patch.object(app, "store", fresh), \
             patch.object(app, "_prepare_reference_images", side_effect=lambda x: x), \
             patch.object(app, "_read_video_file_duration", return_value=None), \
             patch.object(app, "_resolve_video_duration_sec", return_value=5), \
             patch.object(app, "_run_generation", side_effect=lambda *a, **k: ({"filename": "v.mp4", "size": 10, "kind": "video", "duration": 5}, acc["id"])):
            import asyncio
            req = app.VideoRequest(prompt="sunset", seconds=5)
            out = asyncio.run(app.create_video(req, True))
        assert out["stage"] == "preparing" and "status_text" in out, out
        task = fresh.get_task(out["id"])
        assert task["stage"] in ("queued", "preparing", "completed"), task
    print("PASS: video task creation response includes stage/status_text")


def main():
    test_rust_bridge_generate_streams_progress_and_result()
    test_rust_bridge_generate_error_event_raises_domain_error()
    test_task_responses_expose_stage_and_status_text()
    test_video_task_create_and_image_queue_include_stage()
    print("ALL PASS: progress stage & task response compatibility")


if __name__ == "__main__":
    main()
