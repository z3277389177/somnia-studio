"""MUSE2API_ADMIN_KEY management-key separation tests (EXP-66 阶段 1).

Run: python tests/test_admin_key.py
Covers the design §四.2 behaviour matrix (strict two-key mode, /v1 reverse
401, admin 401 with the generation key, fallback mode) plus the config
resolution paths (explicit env / persisted data/admin.key / .env value,
never silently generated — see admin_auth._ensure_admin_key_locked), all
in-process against a temporary MUSE2API_HOME; no live accounts, network or
browser are required.
"""
from __future__ import annotations

import json
import logging
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

HOME = tempfile.TemporaryDirectory(prefix="muse-admin-key-test-")
os.environ.update(
    MUSE2API_HOME=HOME.name,
    MUSE2API_PROFILE_ROOT=HOME.name,
    MUSE2API_KEY="test-m2a-generation-key",
    MUSE2API_ADMIN_KEY="test-adm-management-key",
    MUSE2API_ADMIN_PASSWORD="test-admin-pass",
    MUSE2API_PUBLIC_BASE="",
    MUSE2API_SESSION_TTL_SECONDS="",
    MUSE2API_LOGIN_MAX_FAILURES="",
    MUSE2API_LOGIN_COOLDOWN="",
    MUSE2API_COOKIE_SECURE="",
    MUSE2API_TRUST_PROXY="",
)
os.environ.pop("MUSE2API_DOCKER", None)

import app  # noqa: E402
import admin_auth  # noqa: E402
import config as app_config  # noqa: E402
from admin_auth import ADMIN_AUTH  # noqa: E402

API_KEY = "test-m2a-generation-key"
ADMIN_KEY = "test-adm-management-key"


class Response:
    def __init__(self, status_code, headers, body):
        self.status_code = status_code
        self.headers = headers
        self.body = body

    def json(self):
        return json.loads(self.body.decode("utf-8", "replace"))

    @property
    def text(self):
        return self.body.decode("utf-8", "replace")


class ASGIClient:
    """Minimal async ASGI client (no httpx dependency)."""

    def __init__(self, application):
        self.application = application

    async def request(self, method, path, headers=None):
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
                        for k, v in {"host": "testserver", **(headers or {})}.items()],
            "server": ("testserver", 80),
            "client": ("testclient", 12345),
        }
        messages = []
        sent = False

        async def receive():
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": b"", "more_body": False}
            await __import__("asyncio").Event().wait()

        async def send(message):
            messages.append(message)

        await self.application(scope, receive, send)
        start = next(m for m in messages if m["type"] == "http.response.start")
        payload = b"".join(m.get("body", b"") for m in messages
                           if m["type"] == "http.response.body")
        return Response(start["status"], start.get("headers", []), payload)


class _ListHandler(logging.Handler):
    def __init__(self):
        super().__init__()
        self.records: list[logging.LogRecord] = []

    def emit(self, record):
        self.records.append(record)


class AdminKeyTestBase(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        ADMIN_AUTH.reset_for_tests()
        self._orig_cfg = {
            "api_key": app.CFG.api_key,
            "admin_key": getattr(app.CFG, "admin_key", ""),
            "admin_password": app.CFG.admin_password,
            "public_base": app.CFG.public_base,
            "base_dir": app.CFG.base_dir,
        }
        self._orig_admin_key_from_env = app_config.ADMIN_KEY_FROM_ENV
        self.client = ASGIClient(app.app)
        self.log_handler = _ListHandler()
        logging.getLogger("muse2api").addHandler(self.log_handler)

    async def asyncTearDown(self):
        logging.getLogger("muse2api").removeHandler(self.log_handler)
        for key, value in self._orig_cfg.items():
            setattr(app.CFG, key, value)
        app_config.ADMIN_KEY_FROM_ENV = self._orig_admin_key_from_env
        ADMIN_AUTH.reset_for_tests()

    def fallback_mode(self):
        """Simulate a deployment without MUSE2API_ADMIN_KEY configured.

        未配置时（容器忘配 / RISK-8 回滚 / 旧裸进程）管理 Key 保持为空，
        header 通道回退校验生成 Key。
        """
        app_config.ADMIN_KEY_FROM_ENV = False
        app.CFG.admin_key = ""
        ADMIN_AUTH.reset_for_tests()

    def warning_messages(self):
        return [record.getMessage() for record in self.log_handler.records
                if record.levelno >= logging.WARNING]


class BehaviourMatrixTests(AdminKeyTestBase):
    """design.md §四.2 改造后行为矩阵（严格双 Key 模式）。"""

    async def test_v1_accepts_generation_key(self):
        res = await self.client.request("GET", "/v1/models",
                                        headers={"X-API-Key": API_KEY})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["object"], "list")

    async def test_v1_rejects_management_key(self):
        res = await self.client.request("GET", "/v1/models",
                                        headers={"X-API-Key": ADMIN_KEY})
        self.assertEqual(res.status_code, 401)

    async def test_v1_rejects_management_key_bearer_form(self):
        res = await self.client.request("GET", "/v1/models",
                                        headers={"Authorization": f"Bearer {ADMIN_KEY}"})
        self.assertEqual(res.status_code, 401)

    async def test_admin_rejects_generation_key(self):
        res = await self.client.request("GET", "/admin/status",
                                        headers={"X-API-Key": API_KEY})
        self.assertEqual(res.status_code, 401)

    async def test_admin_rejects_generation_key_bearer_form(self):
        res = await self.client.request("GET", "/admin/status",
                                        headers={"Authorization": f"Bearer {API_KEY}"})
        self.assertEqual(res.status_code, 401)

    async def test_admin_accepts_management_key(self):
        res = await self.client.request("GET", "/admin/status",
                                        headers={"X-API-Key": ADMIN_KEY})
        self.assertEqual(res.status_code, 200)
        self.assertIn("accounts", res.json())

    async def test_admin_accepts_management_key_bearer_form(self):
        res = await self.client.request("GET", "/admin/status",
                                        headers={"Authorization": f"Bearer {ADMIN_KEY}"})
        self.assertEqual(res.status_code, 200)

    async def test_admin_requires_credentials(self):
        res = await self.client.request("GET", "/admin/status")
        self.assertEqual(res.status_code, 401)

    async def test_healthz_stays_unauthenticated(self):
        res = await self.client.request("GET", "/healthz")
        self.assertEqual(res.status_code, 200)

    async def test_readyz_stays_unauthenticated(self):
        res = await self.client.request("GET", "/readyz")
        self.assertEqual(res.status_code, 200)

    async def test_management_key_is_not_the_login_password(self):
        self.assertFalse(admin_auth.verify_password(ADMIN_KEY))
        self.assertTrue(admin_auth.verify_password("test-admin-pass"))

    async def test_same_value_admin_key_warns_once_per_config(self):
        app_config.ADMIN_KEY_FROM_ENV = False
        ADMIN_AUTH.reset_for_tests()
        app.CFG.admin_key = API_KEY  # 模拟误配：管理 Key 与生成 Key 同值
        res = await self.client.request("GET", "/admin/status",
                                        headers={"X-API-Key": API_KEY})
        self.assertEqual(res.status_code, 200)
        messages = self.warning_messages()
        self.assertTrue(any("MUSE2API_ADMIN_KEY 与 MUSE2API_KEY 相同" in m for m in messages))
        before = len(self.log_handler.records)
        res = await self.client.request("GET", "/admin/status",
                                        headers={"X-API-Key": API_KEY})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(self.log_handler.records), before)


class FallbackModeTests(AdminKeyTestBase):
    """未配置管理 Key 时回退生成 Key + 一次性 WARNING（向后兼容）。"""

    async def test_generation_key_still_opens_admin_with_one_warning(self):
        self.fallback_mode()
        res = await self.client.request("GET", "/admin/status",
                                        headers={"X-API-Key": API_KEY})
        self.assertEqual(res.status_code, 200)
        messages = self.warning_messages()
        self.assertTrue(any("MUSE2API_ADMIN_KEY 未配置" in m for m in messages), messages)

    async def test_fallback_warning_fires_once_only(self):
        self.fallback_mode()
        await self.client.request("GET", "/admin/status", headers={"X-API-Key": API_KEY})
        before = len(self.log_handler.records)
        res = await self.client.request("GET", "/admin/status",
                                        headers={"X-API-Key": API_KEY})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(self.log_handler.records), before)

    async def test_wrong_key_still_rejected_in_fallback_mode(self):
        self.fallback_mode()
        res = await self.client.request("GET", "/admin/status",
                                        headers={"X-API-Key": "not-the-key"})
        self.assertEqual(res.status_code, 401)


class BootstrapTests(AdminKeyTestBase):
    """_ensure_admin_key_locked 三条解析路径（对齐 _init_api_key 模式）。"""

    async def test_explicit_env_wins(self):
        app_config.ADMIN_KEY_FROM_ENV = True
        os.environ["MUSE2API_ADMIN_KEY"] = "env-explicit-adm-key"
        try:
            ADMIN_AUTH.reset_for_tests()
            ADMIN_AUTH._ensure_admin_key_locked()
            self.assertEqual(app.CFG.admin_key, "env-explicit-adm-key")
        finally:
            os.environ["MUSE2API_ADMIN_KEY"] = ADMIN_KEY

    async def test_docker_form_reads_persisted_admin_key_file(self):
        base = tempfile.mkdtemp(prefix="muse-admin-key-docker-")
        try:
            key_file = Path(base, "data", "admin.key")
            key_file.parent.mkdir(parents=True, exist_ok=True)
            key_file.write_text("saved-adm-key-from-volume\n", encoding="utf-8")
            app_config.ADMIN_KEY_FROM_ENV = False
            ADMIN_AUTH.reset_for_tests()
            with patch.dict(os.environ, {"MUSE2API_DOCKER": "1"}):
                with patch.object(app.CFG, "admin_key", ""), \
                        patch.object(app.CFG, "base_dir", base):
                    ADMIN_AUTH._ensure_admin_key_locked()
                    self.assertEqual(app.CFG.admin_key, "saved-adm-key-from-volume")
                    # 二次解析读取同一持久化文件，值保持稳定。
                    ADMIN_AUTH._admin_key_ready = False
                    ADMIN_AUTH._ensure_admin_key_locked()
                    self.assertEqual(app.CFG.admin_key, "saved-adm-key-from-volume")
        finally:
            os.environ.pop("MUSE2API_DOCKER", None)
            shutil.rmtree(base, ignore_errors=True)

    async def test_docker_without_env_or_file_keeps_fallback(self):
        """RISK-8 回滚路径：Docker 形态忘配/删除 env 时不静默生成，保持回退语义。"""
        base = tempfile.mkdtemp(prefix="muse-admin-key-docker-empty-")
        try:
            app_config.ADMIN_KEY_FROM_ENV = False
            ADMIN_AUTH.reset_for_tests()
            with patch.dict(os.environ, {"MUSE2API_DOCKER": "1"}):
                with patch.object(app.CFG, "admin_key", ""), \
                        patch.object(app.CFG, "base_dir", base):
                    ADMIN_AUTH._ensure_admin_key_locked()
                    self.assertEqual(app.CFG.admin_key, "")
                    self.assertFalse(Path(base, "data", "admin.key").exists())
                    # 回退在请求期生效：生成 Key 仍可访问管理面。
                    res = await self.client.request("GET", "/admin/status",
                                                    headers={"X-API-Key": API_KEY})
                    self.assertEqual(res.status_code, 200)
        finally:
            os.environ.pop("MUSE2API_DOCKER", None)
            shutil.rmtree(base, ignore_errors=True)

    async def test_bare_process_without_config_falls_back(self):
        """裸进程开发场景未配置管理 Key → 保持空，回退生成 Key（向后兼容契约）。"""
        app_config.ADMIN_KEY_FROM_ENV = False
        ADMIN_AUTH.reset_for_tests()
        os.environ.pop("MUSE2API_DOCKER", None)
        with patch.object(app.CFG, "admin_key", ""):
            ADMIN_AUTH._ensure_admin_key_locked()
            self.assertEqual(app.CFG.admin_key, "")
            self.assertFalse(Path(app.CFG.base_dir, ".env").exists())

    async def test_existing_value_is_kept_without_env(self):
        app_config.ADMIN_KEY_FROM_ENV = False
        ADMIN_AUTH.reset_for_tests()
        ADMIN_AUTH._ensure_admin_key_locked()
        self.assertEqual(app.CFG.admin_key, ADMIN_KEY)

    async def test_invalid_docker_key_file_raises(self):
        base = tempfile.mkdtemp(prefix="muse-admin-key-bad-")
        try:
            key_file = Path(base, "data", "admin.key")
            key_file.parent.mkdir(parents=True, exist_ok=True)
            key_file.write_text("line1\nline2\n", encoding="utf-8")
            app_config.ADMIN_KEY_FROM_ENV = False
            ADMIN_AUTH.reset_for_tests()
            with patch.dict(os.environ, {"MUSE2API_DOCKER": "1"}):
                with patch.object(app.CFG, "admin_key", ""), \
                        patch.object(app.CFG, "base_dir", base):
                    with self.assertRaises(RuntimeError):
                        ADMIN_AUTH._ensure_admin_key_locked()
        finally:
            os.environ.pop("MUSE2API_DOCKER", None)
            shutil.rmtree(base, ignore_errors=True)


class RotateApiKeyTests(AdminKeyTestBase):
    """POST /admin/apikey/rotate 行为（EXP-67 契约：env 管理模式 409 / key-file 模式成功）。

    hono 转发层负责掩码；本文件验证的是 muse2api 自身契约（上游直连形态，
    响应含原始 Key——掩码断言在 tapcanvas hono 侧测试）。
    """

    def setUp(self):
        super().setUp()
        self._orig_api_key_from_env = app.API_KEY_FROM_ENV

    def tearDown(self):
        app.API_KEY_FROM_ENV = self._orig_api_key_from_env
        os.environ.pop("MUSE2API_DOCKER", None)
        super().tearDown()

    async def test_rotate_requires_admin_credentials(self):
        res = await self.client.request("POST", "/admin/apikey/rotate",
                                        headers={"X-API-Key": API_KEY})
        self.assertEqual(res.status_code, 401)
        old = app.CFG.api_key
        self.assertEqual(app.CFG.api_key, old)

    async def test_rotate_returns_409_with_docker_env_guidance(self):
        # 生产形态：env 注入 + MUSE2API_DOCKER=1（改造版 app.py 的 409 条件）。
        app.API_KEY_FROM_ENV = True
        old = app.CFG.api_key
        with patch.dict(os.environ, {"MUSE2API_DOCKER": "1"}):
            res = await self.client.request("POST", "/admin/apikey/rotate",
                                            headers={"X-API-Key": ADMIN_KEY})
        self.assertEqual(res.status_code, 409)
        detail = res.json().get("detail", "")
        self.assertIn(".env", detail)
        # 六容器口径（EXP-67 契约 §5.3）：生成 Key 消费面 = muse2api/api/3 worker/agents-bridge。
        self.assertIn("六容器", detail)
        self.assertIn("agents-bridge", detail)
        self.assertEqual(app.CFG.api_key, old)  # 运行时 Key 不变

    async def test_rotate_succeeds_and_persists_outside_docker(self):
        # 非 Docker 形态（裸进程 env 模式）：rotate 可用，写回 <home>/.env 并立即生效。
        app.API_KEY_FROM_ENV = True
        old = app.CFG.api_key
        res = await self.client.request("POST", "/admin/apikey/rotate",
                                        headers={"X-API-Key": ADMIN_KEY})
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body.get("ok"))
        new_key = body.get("api_key", "")
        self.assertTrue(new_key.startswith("m2a_"))
        self.assertNotEqual(new_key, old)
        self.assertEqual(body.get("previous"), old)
        self.assertEqual(app.CFG.api_key, new_key)
        # 非容器形态持久化目标 = <base_dir>/.env（旋转后重启仍生效的依据）。
        with open(os.path.join(app.CFG.base_dir, ".env"), encoding="utf-8") as f:
            self.assertIn(f"MUSE2API_KEY={new_key}", f.read())

    async def test_get_apikey_returns_raw_key_for_masking_upstream(self):
        # 上游直连返回原始 Key（接入信息端点）；hono 转发层负责掩码（api_key_masked）。
        res = await self.client.request("GET", "/admin/apikey",
                                        headers={"X-API-Key": ADMIN_KEY})
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body.get("api_key"), app.CFG.api_key)
        self.assertIn("models_url", body)


if __name__ == "__main__":
    unittest.main(verbosity=2)
