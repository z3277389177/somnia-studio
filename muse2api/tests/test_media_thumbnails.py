"""Offline HTTP and FFmpeg regression: previews must never download originals.

EXP-68: the /admin/media* management endpoints were removed with the UI;
this suite now covers only the kept /v1/media/{name}(+thumbnail) surface —
lazy JPEG generation, cache reuse, mtime invalidation, failure modes and
Range requests.
"""
import asyncio
import importlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from _asgi_client import Client


async def main():
    assert shutil.which("ffmpeg"), "Install ffmpeg to run thumbnail integration tests"
    with tempfile.TemporaryDirectory(prefix="muse-thumbnails-") as tmp:
        os.environ["MUSE2API_HOME"] = tmp
        os.environ["MUSE2API_KEY"] = "fixture-only"
        module = importlib.import_module("app")
        import thumbnails
        media = Path(module.CFG.media_dir)
        cache = Path(tmp) / "data" / "thumbnails"
        name = "preview #1.mp4"
        source = media / name
        subprocess.run([
            "ffmpeg", "-v", "error", "-f", "lavfi", "-i",
            "testsrc2=size=960x540:rate=24", "-t", "1", "-c:v", "libx264",
            "-threads", "1", "-pix_fmt", "yuv420p", str(source),
        ], check=True)
        original = source.read_bytes()
        path = f"/v1/media/{name}/thumbnail"
        async with Client(module.app, {"Authorization": "Bearer fixture-only"}) as client:
            # Concurrent requests share one generation; repeats reuse the JPEG.
            with patch.object(thumbnails.subprocess, "run", wraps=subprocess.run) as run:
                responses = await asyncio.gather(*(client.get(path) for _ in range(5)))
                assert all(r.status_code == 200 and r.body.startswith(b"\xff\xd8") for r in responses)
                assert len(responses[0].body) < len(original) / 2
                assert run.call_count == 1
                assert (await client.get(path)).body == responses[0].body
                assert run.call_count == 1
                # Replacing an existing video must invalidate both URL and cache.
                source.write_bytes(original)
                assert (await client.get(path)).status_code == 200
                assert run.call_count == 2
            assert len(list(cache.glob("*.jpg"))) == 1
            assert source.read_bytes() == original

            # Unsupported/missing/broken files never fall back to video bytes.
            (media / "broken.mp4").write_bytes(b"not a video")
            (media / "image.jpg").write_bytes(b"not a video")
            (media / "linked.mp4").symlink_to(source)
            for endpoint, expected in [
                ("broken.mp4", 503), ("missing.mp4", 404),
                ("image.jpg", 400), ("linked.mp4", 404), ("..\\escape.mp4", 400),
            ]:
                result = await client.get(f"/v1/media/{endpoint}/thumbnail")
                assert result.status_code == expected, (endpoint, result.status_code)
            assert len(list(cache.glob("*.jpg"))) == 1  # no partial files
            shutil.copyfile(source, media / "no-ffmpeg.mp4")
            with patch.object(thumbnails.subprocess, "run", side_effect=FileNotFoundError("ffmpeg")):
                assert (await client.get("/v1/media/no-ffmpeg.mp4/thumbnail")).status_code == 503

            # The original endpoint still supports ranges, only requested on play.
            result = await client.get(f"/v1/media/{name}", headers={"Range": "bytes=0-31"})
            assert result.status_code == 206 and result.body == original[:32]

            # EXP-68：管理端点已退役（404）；源文件删除后缓存缩略图随 retention
            # 清理路径回收（test_media_retention.py 覆盖），HTTP 侧只验证 404。
            assert (await client.get("/admin/media")).status_code == 404
            assert (await client.post("/admin/media/delete", json_data={"names": [name]})).status_code == 404
            assert (await client.delete(f"/admin/media/{name}")).status_code == 404
            source.unlink()
            from thumbnails import clear_thumbnail
            clear_thumbnail(str(cache), name)
            assert (await client.get(path)).status_code == 404
            assert not list(cache.glob("*.jpg"))
    print("PASS: lazy JPEG/cache/concurrency/invalidation, failures, ranges, removed admin surface 404")


if __name__ == "__main__":
    asyncio.run(main())
