"""Headless route-protection tests (EXP-68 阶段 3 · AC-3 单测形态).

Run: python tests/test_admin_auth.py
Covers two contracts of the stripped (headless) muse2api:

1. 被删端点集合一律 404：管理 UI（admin.html / login.html）、页面路由、
   登录会话通道（/login、/admin/logout、/admin/session）、extension /
   cookie-helper 分发、update / repo 在线升级、media 管理端点全部随
   headless 剥离退役 —— 攻击面收缩证据。
2. /admin/* 保留面只认 header 管理 Key（EXP-66 语义不回退）：生成 Key 401、
   管理 Key 200、无凭证 401。

Uses an in-memory standard-library ASGI client and a temporary
MUSE2API_HOME; no live accounts, network or browser are required.
"""
from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

HOME = tempfile.TemporaryDirectory(prefix="muse-headless-test-")
os.environ.update(
    MUSE2API_HOME=HOME.name,
    MUSE2API_PROFILE_ROOT=HOME.name,
    MUSE2API_KEY="test-api-key",
    MUSE2API_ADMIN_KEY="test-adm-key",
    MUSE2API_PUBLIC_BASE="",
)
os.environ.pop("MUSE2API_DOCKER", None)

import app  # noqa: E402
import config as app_config  # noqa: E402
from admin_auth import ADMIN_AUTH  # noqa: E402

API_KEY = "test-api-key"
ADMIN_KEY = "test-adm-key"

# arch-assessment §1.3 删除表：全部随 headless 剥离退役的端点
REMOVED_ENDPOINTS = [
    # 页面与静态 UI
    ("/", "GET"),
    ("/admin", "GET"),
    # 浏览器会话通道
    ("/login", "GET"),
    ("/login", "POST"),
    ("/admin/logout", "POST"),
    ("/admin/session", "GET"),
    # extension / cookie-helper 分发
    ("/admin/cookie-helper", "GET"),
    ("/admin/extension", "GET"),
    ("/admin/extension/files", "GET"),
    # media 管理端点（治理改由 MUSE2API_MEDIA_RETENTION_DAYS 自动清理）
    ("/admin/media", "GET"),
    ("/admin/media/delete", "POST"),
    ("/admin/media/whatever.png", "DELETE"),
    # 在线升级 / repo 维护
    ("/admin/update/check", "GET"),
    ("/admin/repo/status", "GET"),
    ("/admin/update/upgrade", "POST"),
    ("/admin/repo/pull", "POST"),
    ("/admin/repo/push", "POST"),
]

# 号池 20 端点 + apikey + 队列/保活配置（hono 转发的保留面，AC-1 路由级清单）
KEPT_ADMIN_GETS = [
    "/admin/status",
    "/admin/accounts",
    "/admin/tasks",
    "/admin/generation-queue",
    "/admin/keepalive/status",
    "/admin/apikey",
]


class Response:
    def __init__(self, status_code, headers, body):
        self.status_code = status_code
        self.headers = headers
        self.body = body

    def json(self):
        return json.loads(self.body.decode("utf-8", "replace"))


class ASGIClient:
    """Minimal async ASGI client (no httpx dependency)."""

    def __init__(self, application):
        self.application = application

    async def request(self, method, path, headers=None, body=b""):
        split = urlsplit(path)
        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": method.upper(),
            "scheme": "http",
            "path": split.path,
            "raw_path": split.path.encode("utf-8"),
            "query_string": split.query.encode("utf-8"),
            "root_path": "",
            "headers": [(k.lower().encode("latin-1"), str(v).encode("latin-1"))
                        for k, v in {"host": "testserver",
                                     "content-length": str(len(body)),
                                     **(headers or {})}.items()],
            "server": ("testserver", 80),
            "client": ("testclient", 12345),
        }
        messages = []
        sent = False

        async def receive():
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": body, "more_body": False}
            await asyncio.Event().wait()

        async def send(message):
            messages.append(message)

        await self.application(scope, receive, send)
        start = next(m for m in messages if m["type"] == "http.response.start")
        payload = b"".join(m.get("body", b"") for m in messages
                           if m["type"] == "http.response.body")
        return Response(start["status"], start.get("headers", []), payload)


class HeadlessRemovalTests(unittest.IsolatedAsyncioTestCase):
    """EXP-68 AC-3：被删端点一律 404（攻击面收缩证据）。"""

    async def asyncSetUp(self):
        ADMIN_AUTH.reset_for_tests()
        self.client = ASGIClient(app.app)

    async def test_removed_page_and_session_endpoints_are_404(self):
        for path, method in REMOVED_ENDPOINTS:
            res = await self.client.request(method, path,
                                            headers={"X-API-Key": ADMIN_KEY})
            self.assertEqual(res.status_code, 404,
                             f"{method} {path} 应已删除（期望 404，实际 {res.status_code}）")

    async def test_removed_endpoints_reject_even_without_credentials(self):
        # 无凭证也应 404（不是 401/403）：路由本身不存在，而非鉴权拒绝。
        for path, method in REMOVED_ENDPOINTS:
            res = await self.client.request(method, path)
            self.assertEqual(res.status_code, 404, f"{method} {path}")

    async def test_ui_files_absent_from_repo(self):
        for name in ("admin.html", "login.html"):
            self.assertFalse((ROOT / name).exists(), f"{name} 应已删除")
        self.assertFalse((ROOT / "web").exists(), "web/ UI 源码目录应已删除")
        self.assertFalse((ROOT / "extension").exists(), "extension/ 分发目录应已删除")

    async def test_admin_session_support_retracted(self):
        # admin_auth 模块不再暴露会话/密码/限流面
        import admin_auth
        for gone in ("verify_password", "create_session", "get_session",
                     "revoke_session", "rate_fail", "set_session_cookie",
                     "safe_next", "inject_base", "COOKIE_NAME"):
            self.assertFalse(hasattr(admin_auth, gone),
                             f"admin_auth.{gone} 应随会话通道退役")
        import config
        self.assertFalse(hasattr(config.CFG, "admin_password"),
                         "config.admin_password 应已退役")
        self.assertFalse(hasattr(config.CFG, "sessions_db"),
                         "config.sessions_db 应已退役")


class KeptRouteProtectionTests(unittest.IsolatedAsyncioTestCase):
    """保留面鉴权语义（EXP-66 行为矩阵抽样，不得回退）。"""

    async def asyncSetUp(self):
        ADMIN_AUTH.reset_for_tests()
        self.client = ASGIClient(app.app)
        self._orig_cfg = {
            "api_key": app.CFG.api_key,
            "admin_key": app.CFG.admin_key,
        }
        self._orig_from_env = app_config.ADMIN_KEY_FROM_ENV

    async def asyncTearDown(self):
        for key, value in self._orig_cfg.items():
            setattr(app.CFG, key, value)
        app_config.ADMIN_KEY_FROM_ENV = self._orig_from_env
        ADMIN_AUTH.reset_for_tests()

    async def test_admin_accepts_management_key(self):
        for path in KEPT_ADMIN_GETS:
            res = await self.client.request("GET", path,
                                            headers={"X-API-Key": ADMIN_KEY})
            self.assertEqual(res.status_code, 200, f"GET {path}")

    async def test_admin_rejects_generation_key(self):
        for path in ("/admin/status", "/admin/accounts", "/admin/apikey"):
            res = await self.client.request("GET", path,
                                            headers={"X-API-Key": API_KEY})
            self.assertEqual(res.status_code, 401, f"GET {path}")

    async def test_admin_rejects_missing_credentials(self):
        for path in ("/admin/status", "/admin/accounts"):
            res = await self.client.request("GET", path)
            self.assertEqual(res.status_code, 401, f"GET {path}")

    async def test_admin_accepts_management_key_bearer_form(self):
        res = await self.client.request("GET", "/admin/status",
                                        headers={"Authorization": f"Bearer {ADMIN_KEY}"})
        self.assertEqual(res.status_code, 200)

    async def test_fallback_mode_generation_key_still_works_when_admin_key_absent(self):
        """回退语义（EXP-66 §四.1）：未配置管理 Key 时生成 Key 放行 + WARN。"""
        app_config.ADMIN_KEY_FROM_ENV = False
        app.CFG.admin_key = ""
        ADMIN_AUTH.reset_for_tests()
        res = await self.client.request("GET", "/admin/status",
                                        headers={"X-API-Key": API_KEY})
        self.assertEqual(res.status_code, 200)

    async def test_probes_and_v1_media_stay_open(self):
        res = await self.client.request("GET", "/healthz")
        self.assertEqual(res.status_code, 200)
        res = await self.client.request("GET", "/readyz")
        self.assertEqual(res.status_code, 200)
        res = await self.client.request("GET", "/v1/media/definitely-missing.png")
        self.assertEqual(res.status_code, 404)  # 路由存在（无鉴权），文件不存在


if __name__ == "__main__":
    unittest.main()
