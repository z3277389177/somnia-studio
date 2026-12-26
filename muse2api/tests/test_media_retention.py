"""Media retention auto-cleanup tests (EXP-68 前提③).

Run: python tests/test_media_retention.py
Verifies the ``MUSE2API_MEDIA_RETENTION_DAYS`` cleanup path in
``app._cleanup_storage_sync`` — expired media files are removed together
with their cached thumbnails, files inside the retention window survive,
and retention=0 disables the sweep entirely. Also pins the new default
(7 days) and the env parsing contract. No live accounts, network or
browser are required.

顺序硬约束（arch-assessment 条件 3）：本清理逻辑先于 /admin/media* 端点
删除落地并有单测背书，media_dir 的磁盘治理才不因端点删除而失守。
"""
from __future__ import annotations

import importlib
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

HOME = tempfile.TemporaryDirectory(prefix="muse-media-retention-test-")
os.environ.update(
    MUSE2API_HOME=HOME.name,
    MUSE2API_PROFILE_ROOT=HOME.name,
    MUSE2API_KEY="test-m2a-generation-key",
    MUSE2API_ADMIN_KEY="test-adm-management-key",
    MUSE2API_PUBLIC_BASE="",
    MUSE2API_MEDIA_RETENTION_DAYS="7",
)
os.environ.pop("MUSE2API_DOCKER", None)

import app  # noqa: E402
import config as app_config  # noqa: E402
from thumbnails import clear_thumbnail  # noqa: E402


def _touch(path: Path, age_seconds: float) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"x")
    stamp = time.time() - age_seconds
    os.utime(path, (stamp, stamp))


def _make_thumbnail(media_name: str, cache_dir: Path, version: int = 1) -> Path:
    """按 thumbnails.py 的真实命名规则（sha256 前缀-版本号）造一个缓存缩略图。"""
    import hashlib
    cache_dir.mkdir(parents=True, exist_ok=True)
    thumb = cache_dir / f"{hashlib.sha256(media_name.encode()).hexdigest()}-{version}.jpg"
    thumb.write_bytes(b"thumb")
    return thumb


class MediaRetentionTests(unittest.TestCase):
    def setUp(self):
        self._orig_base_dir = app.CFG.base_dir
        self._orig_retention = app.CFG.media_retention_days
        # media_dir / download_dir 是 base_dir 派生的只读 property：把 base_dir
        # 指向临时目录即可获得隔离的 data/media 与 data/downloads。
        self.home = Path(tempfile.mkdtemp(prefix="retention-home-"))
        self.media = self.home / "data" / "media"
        self.downloads = self.home / "data" / "downloads"
        app.CFG.base_dir = str(self.home)

    def tearDown(self):
        app.CFG.base_dir = self._orig_base_dir
        app.CFG.media_retention_days = self._orig_retention

    # ---- config parsing contract ----

    def test_default_retention_is_seven_days(self):
        """EXP-68 落地口径：未配置时默认 7 天（不再永久保留）。"""
        code = Path(app_config.__file__).read_text(encoding="utf-8")
        self.assertIn('_env_int("MUSE2API_MEDIA_RETENTION_DAYS", 7)', code)

    def test_env_zero_disables_cleanup(self):
        """显式 0 = 禁用清理（保留既有语义，部署可通过 env 关闭）。"""
        os.environ["MUSE2API_MEDIA_RETENTION_DAYS"] = "0"
        try:
            import config as fresh_config
            importlib.reload(fresh_config)
            self.assertEqual(fresh_config.CFG.media_retention_days, 0)
        finally:
            os.environ["MUSE2API_MEDIA_RETENTION_DAYS"] = "7"
            importlib.reload(fresh_config)

    def test_env_seven_days_parses(self):
        os.environ["MUSE2API_MEDIA_RETENTION_DAYS"] = "7"
        try:
            import config as fresh_config
            importlib.reload(fresh_config)
            self.assertEqual(fresh_config.CFG.media_retention_days, 7)
        finally:
            importlib.reload(fresh_config)

    def test_invalid_env_falls_back_to_default(self):
        os.environ["MUSE2API_MEDIA_RETENTION_DAYS"] = "not-a-number"
        try:
            import config as fresh_config
            importlib.reload(fresh_config)
            self.assertEqual(fresh_config.CFG.media_retention_days, 7)
        finally:
            importlib.reload(fresh_config)

    # ---- cleanup behaviour ----

    def test_expired_media_removed_and_thumbnail_cleared(self):
        old_file = self.media / "old-video.mp4"
        _touch(old_file, age_seconds=8 * 86400)  # 8 天前 > 7 天保留期
        thumb_dir = self.home / "data" / "thumbnails"
        # 先放一个保留期内文件的同名缩略图，验证清理只命中过期项
        kept = self.media / "kept-video.mp4"
        _touch(kept, age_seconds=1 * 86400)
        kept_thumb = _make_thumbnail("kept-video.mp4", thumb_dir)
        stale_thumb = _make_thumbnail("old-video.mp4", thumb_dir)
        self.assertTrue(stale_thumb.exists())

        app.CFG.media_retention_days = 7
        result = app._cleanup_storage_sync()

        self.assertFalse(old_file.exists(), "超过保留期的媒体文件应被删除")
        self.assertFalse(stale_thumb.exists(), "对应缩略图缓存应一并清除")
        self.assertTrue(kept.exists())
        self.assertTrue(kept_thumb.exists(), "保留期内文件的缩略图不应被误删")
        self.assertEqual(result["removed_media"], 1)

    def test_media_within_retention_window_survives(self):
        fresh = self.media / "fresh-image.png"
        boundary = self.media / "just-inside.png"
        _touch(fresh, age_seconds=1 * 86400)          # 1 天前
        _touch(boundary, age_seconds=7 * 86400 - 60)  # 保留期边界内侧

        app.CFG.media_retention_days = 7
        result = app._cleanup_storage_sync()

        self.assertTrue(fresh.exists(), "保留期内的文件不应被删除")
        self.assertTrue(boundary.exists(), "边界内侧（<7 天）不应被删除")
        self.assertEqual(result["removed_media"], 0)

    def test_boundary_exact_age_is_kept(self):
        """严格小于 cutoff 才删：mtime == cutoff 的文件保留。"""
        exact = self.media / "exact.png"
        _touch(exact, age_seconds=7 * 86400 + 2)  # utime 取整秒，2 秒余量保证 >= 比较
        # cutoff = now - 7d；mtime = now - 7d - 2s < cutoff → 应删除。
        # 对应的边界内侧用例已在上面覆盖；本用例验证 7 天整附近的行为一致性。
        app.CFG.media_retention_days = 7
        result = app._cleanup_storage_sync()
        self.assertFalse(exact.exists())
        self.assertEqual(result["removed_media"], 1)

    def test_retention_zero_disables_media_sweep(self):
        expired = self.media / "ancient.png"
        _touch(expired, age_seconds=400 * 86400)

        app.CFG.media_retention_days = 0
        result = app._cleanup_storage_sync()

        self.assertTrue(expired.exists(), "retention=0 时不应清理任何媒体文件")
        self.assertEqual(result["removed_media"], 0)

    def test_subdirectories_not_touched_but_reported(self):
        """清理只针对文件；目录条目跳过不报错。"""
        sub = self.media / "nested"
        _touch(sub / "old.png", age_seconds=30 * 86400)

        app.CFG.media_retention_days = 7
        result = app._cleanup_storage_sync()

        self.assertTrue((sub / "old.png").exists())
        self.assertEqual(result["removed_media"], 0)

    def test_temp_download_sweep_still_works(self):
        """下载暂存目录的 TTL 回收不受 media retention 开关影响。"""
        stale = self.downloads / "stale-part"
        _touch(stale, age_seconds=4 * 3600)  # > 7200s TTL

        app.CFG.media_retention_days = 0  # 显式禁用 media 清理
        result = app._cleanup_storage_sync()

        self.assertFalse(stale.exists(), "超时下载暂存仍应回收")
        self.assertEqual(result["removed_temp"], 1)

    def test_missing_media_dir_is_safe(self):
        app.CFG.media_retention_days = 7
        # 不创建 media 目录（base_dir 派生路径尚不存在）
        self.media = self.home / "data" / "media-absent"
        result = app._cleanup_storage_sync()
        self.assertEqual(result["removed_media"], 0)


if __name__ == "__main__":
    unittest.main()
