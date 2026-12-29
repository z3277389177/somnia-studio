"""Ensure src/ is importable when running pytest or unittest directly."""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
for entry in (str(SRC), str(ROOT)):
    if entry not in sys.path:
        sys.path.insert(0, entry)

# 独立脚本而非 pytest 用例（模块级 argparse / 加载候选源码 / 顶层断言），
# 被 pytest 收集会 SystemExit、自我递归或跨模块污染后报错；只能 `python tests/<file>.py` 单独运行。
collect_ignore = [
    "test_admin_layout.py",
    "test_full_image_viewer.py",
    "test_media_selection.py",
    "test_proxy_status_receipt.py",
    "test_proxy_url_import.py",
    "test_quota_account_binding.py",
    "test_video_rolling_cooldown.py",
    "test_vm_wait.py",
    "test_wake_confirmation.py",
]
