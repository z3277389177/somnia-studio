"""MUSE2API_ADMIN_KEY 双 Key 隔离与 /admin/apikey 契约单测（离线，无需真实账号/网络）。

覆盖：生成 Key 调 /admin/* 返回 401、管理 Key 调 /v1 返回 401、管理 Key 调 /admin 200、
同值误配 fail-closed、未配置管理 Key 的旧行为回退、托管部署 rotate 409 与非托管 rotate 落盘。

直接运行：`python tests/test_admin_key.py`
pytest：通过子进程隔离执行（避免模块级 MUSE2API_* 环境变量污染同进程其他用例）。
"""
from __future__ import annotations

import json
import logging
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "src" / "muse2api" / "app.py"
API_KEY = "test-m2a-generation-key"
ADMIN_KEY = "test-adm-management-key"

app = None
HOME = None


def _load_app():
    global app, HOME
    HOME = tempfile.TemporaryDirectory(prefix="muse-admin-key-test-")
    os.environ.update(
        MUSE2API_HOME=HOME.name,
        MUSE2API_PROFILE_ROOT=HOME.name,
        MUSE2API_KEY=API_KEY,
        MUSE2API_ADMIN_KEY=ADMIN_KEY,
        MUSE2API_PUBLIC_BASE="",
        MUSE2API_MANAGED_DEPLOYMENT="0",
    )
    os.environ.pop("MUSE2API_ADMIN_PASSWORD", None)
    os.environ.pop("MUSE2API_DOCKER", None)
    if str(ROOT / "src") not in sys.path:
        sys.path.insert(0, str(ROOT / "src"))
    for mod_name in ("muse2api.config", "muse2api.store", "muse2api.engine",
                     "muse2api.cdp", "muse2api.app"):
        sys.modules.pop(mod_name, None)
    from muse2api import app as loaded  # noqa: E402
    app = loaded


class Response:
    def __init__(self, status_code, headers, body):
        self.status_code = status_code
        self.headers = headers
        self.body = body

    def json(self):
        return json.loads(self.body.decode("utf-8", "replace"))

    def set_cookie(self, name: str) -> str:
        for k, v in self.headers:
            key = k.decode("latin-1") if isinstance(k, bytes) else str(k)
            val = v.decode("latin-1") if isinstance(v, bytes) else str(v)
            if key.lower() == "set-cookie" and val.startswith(name + "="):
                return val
        return ""


class ASGIClient:
    def __init__(self, application):
        self.application = application

    async def request(self, method, path, headers=None, body=b""):
        raw_headers = {"host": "testserver", **(headers or {})}
        if body:
            raw_headers.setdefault("content-type", "application/json")
            raw_headers["content-length"] = str(len(body))
        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": method.upper(),
            "scheme": "http",
            "path": path.split("?", 1)[0],
            "raw_path": path.split("?", 1)[0].encode("utf-8"),
            "query_string": path.split("?", 1)[1].encode("utf-8") if "?" in path else b"",
            "root_path": "",
            "headers": [(k.lower().encode("latin-1"), str(v).encode("latin-1"))
                        for k, v in raw_headers.items()],
            "server": ("testserver", 80),
            "client": ("127.0.0.1", 12345),
        }
        messages = []
        sent = False

        async def receive():
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": body, "more_body": False}
            await __import__("asyncio").Event().wait()

        async def send(message):
            messages.append(message)

        await self.application(scope, receive, send)
        start = next(m for m in messages if m["type"] == "http.response.start")
        payload = b"".join(m.get("body", b"") for m in messages
                           if m["type"] == "http.response.body")
        return Response(start["status"], start.get("headers", []), payload)


class _WarningHandler(logging.Handler):
    def __init__(self):
        super().__init__()
        self.messages: list[str] = []

    def emit(self, record):
        if record.levelno >= logging.WARNING:
            self.messages.append(record.getMessage())


class AdminKeyTests(unittest.IsolatedAsyncioTestCase):
    __test__ = False  # 仅由 _run_in_process / pytest 子进程入口执行

    async def asyncSetUp(self):
        self.client = ASGIClient(app.app)
        self._saved = {
            "api_key": app.CFG.api_key,
            "admin_key": getattr(app.CFG, "admin_key", ""),
            "admin_password": getattr(app.CFG, "admin_password", ""),
            "base_dir": app.CFG.base_dir,
            "public_base": app.CFG.public_base,
        }
        self._saved_managed = app.MANAGED_DEPLOYMENT
        app.CFG.api_key = API_KEY
        app.CFG.admin_key = ADMIN_KEY
        app.CFG.admin_password = ""
        app.CFG.public_base = ""
        app.CFG.base_dir = HOME.name
        app.MANAGED_DEPLOYMENT = False
        app._ADMIN_KEY_WARNED.clear()
        self.warnings = _WarningHandler()
        logging.getLogger("muse2api").addHandler(self.warnings)

    async def asyncTearDown(self):
        logging.getLogger("muse2api").removeHandler(self.warnings)
        for key, value in self._saved.items():
            setattr(app.CFG, key, value)
        app.MANAGED_DEPLOYMENT = self._saved_managed
        app._ADMIN_KEY_WARNED.clear()

    async def test_dual_key_isolation_matrix(self):
        r = await self.client.request("GET", "/v1/models", headers={"X-API-Key": API_KEY})
        self.assertEqual(r.status_code, 200)
        r = await self.client.request("GET", "/v1/models", headers={"X-API-Key": ADMIN_KEY})
        self.assertEqual(r.status_code, 401)
        r = await self.client.request("GET", "/v1/models",
                                      headers={"Authorization": f"Bearer {ADMIN_KEY}"})
        self.assertEqual(r.status_code, 401)
        r = await self.client.request("GET", "/v1/models", headers={"Authorization": f"Bearer {API_KEY}"})
        self.assertEqual(r.status_code, 200)

        for path in ("/admin/status", "/admin/accounts", "/admin/apikey", "/admin/tasks"):
            r = await self.client.request("GET", path, headers={"X-API-Key": ADMIN_KEY})
            self.assertEqual(r.status_code, 200, path)
            r = await self.client.request("GET", path, headers={"Authorization": f"Bearer {ADMIN_KEY}"})
            self.assertEqual(r.status_code, 200, path)
            r = await self.client.request("GET", path, headers={"X-API-Key": API_KEY})
            self.assertEqual(r.status_code, 401, path)
            r = await self.client.request("GET", path, headers={"Authorization": f"Bearer {API_KEY}"})
            self.assertEqual(r.status_code, 401, path)
            r = await self.client.request("GET", path)
            self.assertEqual(r.status_code, 401, path)

        r = await self.client.request("GET", "/admin/auth/status", headers={"X-API-Key": API_KEY})
        self.assertEqual(r.status_code, 401)
        r = await self.client.request("GET", "/admin/auth/status", headers={"X-API-Key": ADMIN_KEY})
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertTrue(body["authenticated"])
        self.assertTrue(body["admin_key_required"])
        r = await self.client.request("GET", "/admin/auth/status")
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertFalse(body["authenticated"])
        self.assertTrue(body["admin_key_required"])
        self.assertTrue(body["auth_required"])

        r = await self.client.request("GET", "/healthz")
        self.assertEqual(r.status_code, 200)

    async def test_dual_key_web_session_login_logout(self):
        r = await self.client.request("GET", "/admin/auth/status")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.json()["authenticated"])

        # 生成 Key 不能用于网页登录，也不能换出会话 cookie
        r = await self.client.request(
            "POST", "/admin/auth/login", body=json.dumps({"secret": API_KEY}).encode()
        )
        self.assertEqual(r.status_code, 401)
        self.assertEqual(r.set_cookie("m2a_admin_session"), "")

        # 管理 Key 登录成功，签发 HttpOnly 会话 cookie
        r = await self.client.request(
            "POST", "/admin/auth/login",
            headers={"origin": "http://testserver"},
            body=json.dumps({"secret": ADMIN_KEY}).encode(),
        )
        self.assertEqual(r.status_code, 200)
        set_cookie = r.set_cookie("m2a_admin_session")
        self.assertIn("httponly", set_cookie.lower())
        cookie = set_cookie.split(";", 1)[0]

        r = await self.client.request("GET", "/admin/status", headers={"cookie": cookie})
        self.assertEqual(r.status_code, 200)
        r = await self.client.request("GET", "/admin/auth/status", headers={"cookie": cookie})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["authenticated"])

        # 显式携带失败的 Key 头时直接 401，绝不回退 cookie
        r = await self.client.request(
            "GET", "/admin/status", headers={"cookie": cookie, "X-API-Key": API_KEY}
        )
        self.assertEqual(r.status_code, 401)
        r = await self.client.request(
            "GET", "/admin/status",
            headers={"cookie": cookie, "Authorization": f"Bearer {API_KEY}"},
        )
        self.assertEqual(r.status_code, 401)
        r = await self.client.request(
            "GET", "/admin/auth/status",
            headers={"cookie": cookie, "X-API-Key": API_KEY},
        )
        self.assertEqual(r.status_code, 401)
        r = await self.client.request(
            "GET", "/admin/status", headers={"cookie": cookie, "X-API-Key": ADMIN_KEY}
        )
        self.assertEqual(r.status_code, 200)

        # 跨站 cookie 变更被拦截
        r = await self.client.request(
            "POST", "/admin/tasks/clear",
            headers={"cookie": cookie, "origin": "https://evil.example"},
            body=b"{}",
        )
        self.assertEqual(r.status_code, 401)

        # 登出清理 cookie，此后无 cookie 访问管理面 401
        r = await self.client.request(
            "POST", "/admin/auth/logout",
            headers={"cookie": cookie, "origin": "http://testserver"},
            body=b"{}",
        )
        self.assertEqual(r.status_code, 200)
        self.assertIn("m2a_admin_session=", r.set_cookie("m2a_admin_session"))
        r = await self.client.request("GET", "/admin/status")
        self.assertEqual(r.status_code, 401)

        # 配置了 MUSE2API_ADMIN_PASSWORD 时也能用密码登录
        app.CFG.admin_password = "test-admin-password"
        r = await self.client.request(
            "POST", "/admin/auth/login",
            body=json.dumps({"secret": "test-admin-password"}).encode(),
        )
        self.assertEqual(r.status_code, 200)
        pw_cookie = r.set_cookie("m2a_admin_session").split(";", 1)[0]
        self.assertTrue(pw_cookie)
        r = await self.client.request("GET", "/admin/status", headers={"cookie": pw_cookie})
        self.assertEqual(r.status_code, 200)
        r = await self.client.request(
            "POST", "/admin/auth/login", body=json.dumps({"secret": API_KEY}).encode()
        )
        self.assertEqual(r.status_code, 401)

    async def test_same_value_admin_key_fails_closed(self):
        app.CFG.admin_key = API_KEY
        app._ADMIN_KEY_WARNED.clear()
        r = await self.client.request("GET", "/admin/status", headers={"X-API-Key": API_KEY})
        self.assertEqual(r.status_code, 401)
        r = await self.client.request("GET", "/admin/auth/status")
        self.assertEqual(r.status_code, 401)
        for secret in (API_KEY, ADMIN_KEY, "anything"):
            r = await self.client.request(
                "POST", "/admin/auth/login", body=json.dumps({"secret": secret}).encode()
            )
            self.assertEqual(r.status_code, 401, secret)
            self.assertEqual(r.set_cookie("m2a_admin_session"), "")
        r = await self.client.request(
            "POST", "/admin/auth/logout", body=b"{}"
        )
        self.assertEqual(r.status_code, 401)
        r = await self.client.request("GET", "/v1/models", headers={"X-API-Key": API_KEY})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(any("相同" in m for m in self.warnings.messages))

    async def test_fallback_when_admin_key_absent(self):
        app.CFG.admin_key = ""
        app._ADMIN_KEY_WARNED.clear()
        r = await self.client.request("GET", "/admin/status", headers={"X-API-Key": API_KEY})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(any("MUSE2API_ADMIN_KEY 未配置" in m for m in self.warnings.messages))
        r = await self.client.request("GET", "/admin/status", headers={"X-API-Key": "wrong"})
        self.assertEqual(r.status_code, 401)
        r = await self.client.request("GET", "/v1/models",
                                      headers={"Authorization": f"Bearer {API_KEY}"})
        self.assertEqual(r.status_code, 200)

    async def test_apikey_contract_and_managed_rotate_409(self):
        r = await self.client.request("GET", "/admin/apikey", headers={"X-API-Key": ADMIN_KEY})
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual(body["api_key"], API_KEY)
        for field in ("base_url", "models_url", "media_url"):
            self.assertIn(field, body)

        app.MANAGED_DEPLOYMENT = True
        r = await self.client.request("POST", "/admin/apikey/rotate", headers={"X-API-Key": ADMIN_KEY})
        self.assertEqual(r.status_code, 409)
        self.assertIn(".env", r.body.decode("utf-8", "replace"))
        self.assertEqual(app.CFG.api_key, API_KEY)

    async def test_rotate_success_persists_and_invalidates_old_key(self):
        r = await self.client.request("POST", "/admin/apikey/rotate", headers={"X-API-Key": ADMIN_KEY})
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertTrue(body["ok"])
        new_key = body["api_key"]
        self.assertTrue(new_key.startswith("m2a_"))
        self.assertNotEqual(new_key, API_KEY)
        self.assertEqual(body["previous"], API_KEY)
        self.assertIn("message", body)
        self.assertEqual(app.CFG.api_key, new_key)
        env_text = (Path(HOME.name) / ".env").read_text(encoding="utf-8")
        self.assertIn(f"MUSE2API_KEY={new_key}", env_text)

        r = await self.client.request("GET", "/v1/models", headers={"X-API-Key": API_KEY})
        self.assertEqual(r.status_code, 401)
        r = await self.client.request("GET", "/v1/models", headers={"X-API-Key": new_key})
        self.assertEqual(r.status_code, 200)
        r = await self.client.request("GET", "/admin/apikey", headers={"X-API-Key": ADMIN_KEY})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["api_key"], new_key)


def _run_in_process() -> int:
    _load_app()
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(AdminKeyTests)
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    return 0 if result.wasSuccessful() else 1


def test_admin_key_suite_isolated():
    """pytest 入口：在干净子进程内运行双 Key 套件。"""
    env = dict(os.environ)
    for key in [k for k in env if k.startswith("MUSE2API_")]:
        env.pop(key, None)
    proc = subprocess.run(
        [sys.executable, str(Path(__file__).resolve())],
        env=env, capture_output=True, text=True, timeout=60,
    )
    assert proc.returncode == 0, f"stdout:\n{proc.stdout}\nstderr:\n{proc.stderr}"


if __name__ == "__main__":
    raise SystemExit(_run_in_process())
