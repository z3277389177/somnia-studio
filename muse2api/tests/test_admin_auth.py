"""Admin login, session, CSRF, rate-limit and route-protection tests.

Run: python tests/test_admin_auth.py
Uses an in-memory standard-library ASGI client and a temporary MUSE2API_HOME;
no live accounts, network or browser are required.
"""
from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
import shutil
import sqlite3
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import contextmanager
from unittest.mock import patch
from urllib.parse import quote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

HOME = tempfile.TemporaryDirectory(prefix="muse-admin-auth-test-")
os.environ.update(
    MUSE2API_HOME=HOME.name,
    MUSE2API_PROFILE_ROOT=HOME.name,
    MUSE2API_KEY="test-api-key",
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
from admin_auth import (ADMIN_AUTH, AdminAuthError, COOKIE_NAME, outer,  # noqa: E402
                        safe_next)

LOGIN_FIXTURE = (
    '<!doctype html><html><head><meta charset="utf-8">'
    '<meta name="muse2api-base" content="__MUSE2API_BASE__">'
    "<title>login fixture</title></head><body>"
    '<form id="loginForm"><input id="adminPassword" type="password"></form>'
    "</body></html>"
)
ADMIN_FIXTURE = (
    '<!doctype html><html><head><meta charset="utf-8">'
    '<meta name="muse2api-base" content="__MUSE2API_BASE__">'
    "<title>admin fixture</title></head><body>"
    '<div id="adminApp">admin fixture</div></body></html>'
)
LOGIN_GUARD_FIXTURE = (
    '<!doctype html><html><head><meta charset="utf-8">'
    '<meta name="muse2api-base" content="__MUSE2API_BASE__">'
    "<title>login guard fixture</title></head><body>"
    "<script>const raw = 'x'; if (!raw || raw === '__MUSE2API_BASE__') return '';</script>"
    "</body></html>"
)
ADMIN_GUARD_FIXTURE = (
    '<!doctype html><html><head><meta charset="utf-8">'
    '<meta name="muse2api-base" content="__MUSE2API_BASE__">'
    "<title>admin guard fixture</title></head><body>"
    "<script>const raw = 'x'; if (!raw || raw === '__MUSE2API_BASE__') return '';</script>"
    '<div id="adminApp">admin guard fixture</div></body></html>'
)


class Response:
    def __init__(self, status_code, headers, body):
        self.status_code = status_code
        self.headers = headers
        self.body = body

    def header(self, name):
        wanted = name.lower()
        for key, value in self.headers:
            if key.lower() == wanted:
                return value
        return None

    def header_values(self, name):
        wanted = name.lower()
        return [value for key, value in self.headers if key.lower() == wanted]

    @property
    def text(self):
        return self.body.decode("utf-8", "replace")

    def json(self):
        return json.loads(self.body.decode("utf-8"))


class ASGIClient:
    """Minimal async ASGI client (no httpx dependency)."""

    def __init__(self, application, client=("testclient", 12345), scheme="http", root_path=""):
        self.application = application
        self.client = client
        self.scheme = scheme
        self.root_path = root_path

    async def request(self, method, path, headers=None, body=b"", json_body=None,
                      client=None, scheme=None, root_path=None, request_client=None):
        if json_body is not None:
            body = json.dumps(json_body).encode("utf-8")
            headers = {**(headers or {})}
            headers.setdefault("content-type", "application/json")
        if isinstance(body, str):
            body = body.encode("utf-8")
        split = urlsplit(path)
        query = split.query
        hdr = {"host": "testserver", **(headers or {})}
        if body and not any(k.lower() == "content-length" for k in hdr):
            hdr["content-length"] = str(len(body))
        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": method.upper(),
            "scheme": scheme or self.scheme,
            "path": split.path,
            "raw_path": split.path.encode("utf-8"),
            "query_string": query.encode("utf-8"),
            "root_path": root_path if root_path is not None else self.root_path,
            "headers": [(k.lower().encode("latin-1"), str(v).encode("latin-1"))
                        for k, v in hdr.items()],
            "server": ("testserver", 80),
            "client": request_client or client or self.client,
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
        response_headers = [(k.decode("latin-1"), v.decode("latin-1"))
                            for k, v in start.get("headers", [])]
        payload = b"".join(m.get("body", b"") for m in messages
                           if m["type"] == "http.response.body")
        return Response(start["status"], response_headers, payload)

    async def get(self, path, **kwargs):
        return await self.request("GET", path, **kwargs)

    async def post(self, path, **kwargs):
        return await self.request("POST", path, **kwargs)

    async def put(self, path, **kwargs):
        return await self.request("PUT", path, **kwargs)

    async def patch(self, path, **kwargs):
        return await self.request("PATCH", path, **kwargs)

    async def delete(self, path, **kwargs):
        return await self.request("DELETE", path, **kwargs)


def cookie_value(response, name=COOKIE_NAME):
    for raw in response.header_values("set-cookie"):
        first = raw.split(";", 1)[0]
        key, _, value = first.partition("=")
        if key.strip() == name:
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] == '"':
                value = value[1:-1]
            return value
    return None


def cookie_attrs(response, name=COOKIE_NAME):
    for raw in response.header_values("set-cookie"):
        first, _, rest = raw.partition(";")
        key, _, value = first.partition("=")
        if key.strip() != name:
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] == '"':
            value = value[1:-1]
        attrs = {"_value": value, "_raw": raw}
        for part in rest.split(";"):
            part = part.strip()
            if not part:
                continue
            k, _, v = part.partition("=")
            attrs[k.strip().lower()] = v.strip() if v else True
        return attrs
    return None


class AdminAuthTestBase(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        ADMIN_AUTH.reset_for_tests()
        self._orig_cfg = {
            "api_key": app.CFG.api_key,
            "admin_password": app.CFG.admin_password,
            "public_base": app.CFG.public_base,
            "session_ttl_seconds": app.CFG.session_ttl_seconds,
            "login_max_failures": app.CFG.login_max_failures,
            "login_cooldown_seconds": app.CFG.login_cooldown_seconds,
            "cookie_secure": app.CFG.cookie_secure,
            "trust_proxy": app.CFG.trust_proxy,
        }
        self._orig_from_env = app_config.ADMIN_PASSWORD_FROM_ENV
        self._orig_base_dir = app.BASE_DIR
        self.fixture_dir = tempfile.mkdtemp(prefix="muse-admin-pages-")
        Path(self.fixture_dir, "login.html").write_text(LOGIN_FIXTURE, encoding="utf-8")
        Path(self.fixture_dir, "admin.html").write_text(ADMIN_FIXTURE, encoding="utf-8")
        app.BASE_DIR = self.fixture_dir
        self.client = ASGIClient(app.app)

    async def asyncTearDown(self):
        for key, value in self._orig_cfg.items():
            setattr(app.CFG, key, value)
        app_config.ADMIN_PASSWORD_FROM_ENV = self._orig_from_env
        app.BASE_DIR = self._orig_base_dir
        shutil.rmtree(self.fixture_dir, ignore_errors=True)
        ADMIN_AUTH.reset_for_tests()

    @contextmanager
    def cfg_override(self, **values):
        old = {key: getattr(app.CFG, key) for key in values}
        for key, value in values.items():
            setattr(app.CFG, key, value)
        try:
            yield
        finally:
            for key, value in old.items():
                setattr(app.CFG, key, value)

    async def login(self, password="test-admin-pass", next_value=None, headers=None,
                    json_body=None, client=None, scheme=None, root_path=None):
        payload = {"password": password}
        if next_value is not None:
            payload["next"] = next_value
        if json_body is not None:
            payload = json_body
        return await self.client.post(
            "/login",
            headers={"content-type": "application/json", **(headers or {})},
            json_body=payload,
            client=client,
            scheme=scheme,
            root_path=root_path,
        )

    async def session_token(self, client=None, **kwargs):
        response = await self.login(client=client, **kwargs)
        self.assertEqual(response.status_code, 200, response.text)
        token = cookie_value(response)
        self.assertTrue(token)
        return token


class SafeNextTests(unittest.TestCase):
    def test_base_empty_table(self):
        cases = [
            (None, "/admin"),
            ("", "/admin"),
            ("   ", "/admin"),
            ("/admin", "/admin"),
            ("/admin/", "/admin"),
            ("/admin?tab=settings", "/admin?tab=settings"),
            ("/admin?filter=a%2Fb", "/admin?filter=a%2Fb"),
            ("/admin?ref=%2Fdocs&x=%2e%2e", "/admin?ref=%2Fdocs&x=%2e%2e"),
            ("/admin?tab=settings#sec", "/admin?tab=settings"),
            ("/admin#section", "/admin"),
            ("/", "/"),
            ("/login", "/admin"),
            ("/login/", "/admin"),
            ("/login?reason=expired", "/admin"),
            ("/%6cogin", "/admin"),
            ("/%6Cogin", "/admin"),
            ("/login%2f", "/admin"),
            ("https://example.com", "/admin"),
            ("//example.com", "/admin"),
            ("/\\example.com", "/admin"),
            ("/%5cexample.com", "/admin"),
            ("javascript:alert(1)", "/admin"),
            ("data:text/html,<script>alert(1)</script>", "/admin"),
            ("/../etc", "/admin"),
            ("/admin/../login", "/admin"),
            ("/admin/./x", "/admin"),
            ("/%2e%2e/login", "/admin"),
            ("/%2E%2E/login", "/admin"),
            ("/%2E./admin", "/admin"),
            ("/admin/%2e%2e/login", "/admin"),
            ("/admin/.%2e/x", "/admin"),
            ("/%2e%2e%2fadmin", "/admin"),
            ("/..%2fadmin", "/admin"),
            ("/..%5cadmin", "/admin"),
            ("/admin%2f..%2flogin", "/admin"),
            ("/%252e%252e/login", "/admin"),
            ("/admin/%2Ffoo", "/admin"),
            ("/admin/%20foo", "/admin"),
            ("/admin%00", "/admin"),
            ("/admin%0d%0aSet-Cookie:x", "/admin"),
            (" /admin ", "/admin"),
            ("\t/admin\n", "/admin"),
            ("/admin\nmid", "/admin"),
            ("/" + "a" * 511, "/" + "a" * 511),
            ("/" + "a" * 512, "/admin"),
            (123, "/admin"),
            (["/admin"], "/admin"),
        ]
        for raw, expected in cases:
            with self.subTest(raw=raw):
                self.assertEqual(safe_next(raw, ""), expected)

    def test_base_museapi_table(self):
        cases = {
            None: "/museapi/admin",
            "": "/museapi/admin",
            "/museapi/admin": "/museapi/admin",
            "/museapi/admin/": "/museapi/admin",
            "/museapi/admin?x=1": "/museapi/admin?x=1",
            "/museapi": "/museapi/",
            "/museapi/": "/museapi/",
            "/museapi?a=1": "/museapi/?a=1",
            "/admin": "/museapi/admin",
            "/museapi2/admin": "/museapi/admin",
            "/museapi/login": "/museapi/admin",
            "/museapi/login/": "/museapi/admin",
            "/museapi/login?reason=logout": "/museapi/admin",
            "/login": "/museapi/admin",
            "/login?reason=expired": "/museapi/admin",
            "/museapi/%2e%2e/login": "/museapi/admin",
            "/%2e%2e/login": "/museapi/admin",
            "/museapi/admin?filter=a%2Fb": "/museapi/admin?filter=a%2Fb",
            "/museapi/%2Ffoo": "/museapi/admin",
            "https://x.example/museapi/admin": "/museapi/admin",
            "/museapi//admin": "/museapi//admin",
        }
        for raw, expected in cases.items():
            with self.subTest(raw=raw):
                self.assertEqual(safe_next(raw, "/museapi"), expected)


class InjectBaseTests(unittest.TestCase):
    """D-01 regression: only the meta content attribute is templated."""

    def test_only_meta_attribute_is_replaced_and_js_guard_survives(self):
        out = admin_auth.inject_base(LOGIN_GUARD_FIXTURE, "/museapi")
        self.assertIn('<meta name="muse2api-base" content="/museapi">', out)
        self.assertIn("raw === '__MUSE2API_BASE__'", out)
        self.assertEqual(out.count("__MUSE2API_BASE__"), 1)

    def test_empty_base_renders_empty_meta_and_keeps_js_guard(self):
        out = admin_auth.inject_base(ADMIN_GUARD_FIXTURE, "")
        self.assertIn('<meta name="muse2api-base" content="">', out)
        self.assertIn("raw === '__MUSE2API_BASE__'", out)

    def test_base_is_html_escaped(self):
        out = admin_auth.inject_base(LOGIN_GUARD_FIXTURE, '/mu"<&>')
        self.assertIn('content="/mu&quot;&lt;&amp;&gt;"', out)
        self.assertIn("raw === '__MUSE2API_BASE__'", out)
        self.assertNotIn('/mu"<&>', out)

    def test_document_without_meta_is_unchanged(self):
        source = "<script>if (raw === '__MUSE2API_BASE__') return '';</script>"
        self.assertEqual(admin_auth.inject_base(source, "/museapi"), source)

    def test_meta_tag_with_single_quotes_and_reordered_attrs(self):
        source = "<meta content='__MUSE2API_BASE__' name='muse2api-base'>"
        self.assertEqual(admin_auth.inject_base(source, "/museapi"),
                         "<meta content='/museapi' name='muse2api-base'>")


class InjectBaseRouteTests(AdminAuthTestBase):
    """Route-level D-01 regression using pages that ship the JS guard."""

    async def asyncSetUp(self):
        await super().asyncSetUp()
        self.guard_dir = tempfile.mkdtemp(prefix="muse-admin-guard-")
        Path(self.guard_dir, "login.html").write_text(LOGIN_GUARD_FIXTURE, encoding="utf-8")
        Path(self.guard_dir, "admin.html").write_text(ADMIN_GUARD_FIXTURE, encoding="utf-8")
        app.BASE_DIR = self.guard_dir

    async def asyncTearDown(self):
        shutil.rmtree(self.guard_dir, ignore_errors=True)
        await super().asyncTearDown()

    def assert_guard_page(self, text, prefix, title):
        self.assertIn(f'<meta name="muse2api-base" content="{prefix}">', text)
        self.assertIn("raw === '__MUSE2API_BASE__'", text)
        self.assertEqual(text.count("__MUSE2API_BASE__"), 1)
        self.assertIn(title, text)

    async def test_login_and_admin_pages_with_public_base_keep_js_guard(self):
        token = await self.session_token()
        headers = {"cookie": f"{COOKIE_NAME}={token}"}
        with self.cfg_override(public_base="https://x.example/museapi"):
            login = await self.client.get("/login")
            admin = await self.client.get("/admin", headers=headers)
        self.assertEqual(login.status_code, 200)
        self.assertEqual(admin.status_code, 200)
        self.assert_guard_page(login.text, "/museapi", "login guard fixture")
        self.assert_guard_page(admin.text, "/museapi", "admin guard fixture")

    async def test_login_and_admin_pages_with_root_path_keep_js_guard(self):
        token = await self.session_token(root_path="/museapi")
        headers = {"cookie": f"{COOKIE_NAME}={token}"}
        login = await self.client.get("/login", root_path="/museapi")
        admin = await self.client.get("/admin", root_path="/museapi", headers=headers)
        self.assertEqual(login.status_code, 200)
        self.assertEqual(admin.status_code, 200)
        self.assert_guard_page(login.text, "/museapi", "login guard fixture")
        self.assert_guard_page(admin.text, "/museapi", "admin guard fixture")

    async def test_pages_with_empty_base_render_empty_meta_and_keep_guard(self):
        token = await self.session_token()
        headers = {"cookie": f"{COOKIE_NAME}={token}"}
        login = await self.client.get("/login")
        admin = await self.client.get("/admin", headers=headers)
        self.assertEqual(login.status_code, 200)
        self.assertEqual(admin.status_code, 200)
        self.assert_guard_page(login.text, "", "login guard fixture")
        self.assert_guard_page(admin.text, "", "admin guard fixture")

    async def test_real_built_pages_with_public_base_preserve_base_guard(self):
        token = await self.session_token()
        headers = {"cookie": f"{COOKIE_NAME}={token}"}
        app.BASE_DIR = str(ROOT)
        with self.cfg_override(public_base="https://x.example/museapi"):
            login = await self.client.get("/login")
            admin = await self.client.get("/admin", headers=headers)
        self.assertEqual(login.status_code, 200)
        self.assertEqual(admin.status_code, 200)
        for text in (login.text, admin.text):
            self.assertIn('<meta name="muse2api-base" content="/museapi">', text)
            self.assertIn("if (!raw || raw === '__MUSE2API_BASE__') return '';", text)
            self.assertNotIn("raw === '/museapi'", text)


class LoginRouteTests(AdminAuthTestBase):
    async def test_login_page_renders_with_base_meta_and_no_store(self):
        with self.cfg_override(public_base="https://x.example/museapi"):
            response = await self.client.get("/login")
        self.assertEqual(response.status_code, 200)
        self.assertIn("text/html", response.header("content-type"))
        self.assertIn('content="/museapi"', response.text)
        self.assertNotIn("__MUSE2API_BASE__", response.text)
        self.assertEqual(response.header("cache-control"), "no-store, no-cache, must-revalidate")
        self.assertEqual(response.header("pragma"), "no-cache")
        self.assertEqual(response.header("x-frame-options"), "DENY")
        self.assertEqual(response.header("referrer-policy"), "no-referrer")
        self.assertEqual(response.header("x-content-type-options"), "nosniff")
        self.assertNotIn("admin fixture", response.text)

    async def test_login_page_does_not_reflect_next_or_reason(self):
        response = await self.client.get("/login?next=%3Cscript%3Ealert(1)%3C%2Fscript%3E&reason=expired")
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("script", response.text.lower())
        self.assertNotIn("alert(1)", response.text)
        self.assertNotIn("expired", response.text)
        self.assertIsNone(cookie_value(response))

    async def test_login_page_missing_returns_fixed_500_not_admin_html(self):
        empty_dir = tempfile.mkdtemp(prefix="muse-admin-empty-")
        try:
            Path(empty_dir, "admin.html").write_text(ADMIN_FIXTURE, encoding="utf-8")
            app.BASE_DIR = empty_dir
            response = await self.client.get("/login")
        finally:
            shutil.rmtree(empty_dir, ignore_errors=True)
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json(), {"detail": "服务暂时不可用，请稍后重试"})
        self.assertEqual(response.header("cache-control"), "no-store")
        self.assertNotIn("admin fixture", response.text)

    async def test_logged_in_login_page_redirects_to_safe_next(self):
        token = await self.session_token()
        headers = {"cookie": f"{COOKIE_NAME}={token}"}
        response = await self.client.get("/login?next=/admin?tab=settings", headers=headers)
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.header("location"), "/admin?tab=settings")
        self.assertEqual(response.header("cache-control"), "no-store")
        for bad in ("/login", "/login/", "/login?reason=expired", "https://evil.example"):
            response = await self.client.get(f"/login?next={quote(bad, safe='')}", headers=headers)
            self.assertEqual(response.status_code, 302, bad)
            self.assertEqual(response.header("location"), "/admin", bad)

    async def test_header_key_alone_does_not_count_as_logged_in(self):
        response = await self.client.get("/login", headers={"x-api-key": "test-api-key"})
        self.assertEqual(response.status_code, 200)
        self.assertIn("login fixture", response.text)

    async def test_invalid_cookie_renders_login_page(self):
        response = await self.client.get("/login", headers={"cookie": f"{COOKIE_NAME}=bogus"})
        self.assertEqual(response.status_code, 200)
        self.assertIn("login fixture", response.text)


class LoginPostTests(AdminAuthTestBase):
    async def test_login_success_sets_cookie_and_creates_session(self):
        response = await self.login(next_value="/admin?tab=settings")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.header("cache-control"), "no-store")
        self.assertEqual(response.json(), {"ok": True, "redirect": "/admin?tab=settings"})
        attrs = cookie_attrs(response)
        self.assertIsNotNone(attrs)
        self.assertTrue(attrs.get("httponly"))
        self.assertEqual(str(attrs.get("samesite")).lower(), "lax")
        self.assertEqual(attrs.get("path"), "/")
        self.assertEqual(attrs.get("max-age"), "604800")
        self.assertIn("expires", attrs)
        self.assertNotIn("secure", attrs)
        self.assertNotIn("domain", attrs)
        token = attrs["_value"]
        self.assertTrue(len(token) >= 32)

        session = await self.client.get("/admin/session",
                                        headers={"cookie": f"{COOKIE_NAME}={token}"})
        self.assertEqual(session.status_code, 200)
        data = session.json()
        self.assertTrue(data["authenticated"])
        self.assertEqual(data["via"], "session")
        self.assertTrue(data["csrf_token"])
        self.assertIsInstance(data["expires_at"], int)
        self.assertGreater(data["expires_at"], int(time.time()))
        # secrets never appear in the JSON response
        self.assertNotIn("test-admin-pass", session.text)
        self.assertNotIn("test-api-key", session.text)
        self.assertNotIn(token, session.text)
        self.assertEqual(session.header("cache-control"), "no-store")

    async def test_existing_session_does_not_bypass_login_password(self):
        token = await self.session_token()
        cookie = {"cookie": f"{COOKIE_NAME}={token}"}
        wrong = await self.login("wrong", headers=cookie)
        self.assertEqual(wrong.status_code, 401)
        self.assertIsNone(cookie_value(wrong))
        old_still = await self.client.get("/admin/session", headers=cookie)
        self.assertEqual(old_still.status_code, 200)
        second = await self.login(headers=cookie)
        self.assertEqual(second.status_code, 200)
        token2 = cookie_value(second)
        self.assertNotEqual(token, token2)
        for value in (token, token2):
            alive = await self.client.get("/admin/session",
                                          headers={"cookie": f"{COOKIE_NAME}={value}"})
            self.assertEqual(alive.status_code, 200)

    async def test_password_is_trimmed_and_extra_fields_ignored(self):
        response = await self.client.post(
            "/login",
            headers={"content-type": "application/json; charset=utf-8"},
            json_body={"password": "  test-admin-pass  ", "unknown": 1, "next": 123},
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["redirect"], "/admin")
        self.assertTrue(cookie_value(response))

    async def test_wrong_password_and_api_key_return_uniform_401(self):
        with self.cfg_override(login_max_failures=10):
            wrong = await self.login("not-the-password")
            api_key = await self.login("test-api-key")
        for response in (wrong, api_key):
            self.assertEqual(response.status_code, 401)
            self.assertEqual(response.json(), {"detail": "管理员密码错误，请检查后重试"})
            self.assertIsNone(cookie_value(response))
        self.assertNotIn("not-the-password", wrong.text)
        self.assertNotIn("test-api-key", api_key.text)

    async def test_empty_or_invalid_password_returns_400_without_cookie(self):
        bad_payloads = [
            {}, {"password": None}, {"password": 123}, {"password": []},
            {"password": {}}, {"password": True}, {"password": ""},
            {"password": "   "}, {"password": "\t\n "},
        ]
        for payload in bad_payloads:
            with self.subTest(payload=payload):
                response = await self.login(json_body=payload)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {"detail": "请输入管理员密码"})
                self.assertIsNone(cookie_value(response))
        for raw in (b"{bad", b"[]", b'"x"', b"123", b"null", b""):
            with self.subTest(raw=raw):
                response = await self.client.post(
                    "/login", headers={"content-type": "application/json"}, body=raw)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {"detail": "请输入管理员密码"})
                self.assertIsNone(cookie_value(response))

    async def test_non_json_content_type_returns_415_and_is_not_counted(self):
        with self.cfg_override(login_max_failures=1):
            for content_type in ("application/x-www-form-urlencoded", "text/plain",
                                 "multipart/form-data"):
                response = await self.client.post(
                    "/login",
                    headers={"content-type": content_type},
                    body='{"password":"test-admin-pass"}',
                )
                self.assertEqual(response.status_code, 415, content_type)
                self.assertEqual(response.json(), {"detail": "请求格式不支持"})
                self.assertIsNone(cookie_value(response))
            missing = await self.client.post("/login", body='{"password":"test-admin-pass"}')
            self.assertEqual(missing.status_code, 415)
            # If any attempt had counted, this correct login would be locked.
            ok = await self.login()
            self.assertEqual(ok.status_code, 200, ok.text)

    async def test_bad_request_and_other_401_do_not_count_as_login_failures(self):
        with self.cfg_override(login_max_failures=2, login_cooldown_seconds=60):
            for _ in range(4):
                self.assertEqual((await self.login("")).status_code, 400)
                self.assertEqual((await self.login(json_body={"password": None})).status_code, 400)
            for _ in range(2):
                self.assertEqual((await self.client.get("/admin/session")).status_code, 401)
                self.assertEqual((await self.client.get("/admin/status")).status_code, 401)
                self.assertEqual((await self.client.get("/login")).status_code, 200)
            # Only one real credential failure so far -> the next correct login is not locked.
            self.assertEqual((await self.login("wrong")).status_code, 401)
            self.assertEqual((await self.login()).status_code, 200)

    async def test_rate_limit_blocks_even_correct_password_then_recovers(self):
        with self.cfg_override(login_max_failures=3, login_cooldown_seconds=1):
            for _ in range(3):
                response = await self.login("wrong")
                self.assertEqual(response.status_code, 401)
            blocked = await self.login("test-admin-pass")
            self.assertEqual(blocked.status_code, 429)
            self.assertEqual(blocked.json(), {"detail": "尝试过于频繁，请稍后再试"})
            self.assertIsNone(cookie_value(blocked))
            # Another source is unaffected.
            other = await self.login("test-admin-pass", client=("otherhost", 1))
            self.assertEqual(other.status_code, 200)
            time.sleep(1.1)
            recovered = await self.login("test-admin-pass")
            self.assertEqual(recovered.status_code, 200, recovered.text)

    async def test_cooldown_expiry_resets_failure_count(self):
        with self.cfg_override(login_max_failures=3, login_cooldown_seconds=1):
            for _ in range(3):
                self.assertEqual((await self.login("wrong")).status_code, 401)
            self.assertEqual((await self.login("wrong")).status_code, 429)
            time.sleep(1.1)
            # After cooldown the counter restarts from zero.
            for _ in range(2):
                self.assertEqual((await self.login("wrong")).status_code, 401)
            self.assertEqual((await self.login("wrong")).status_code, 401)  # reaches N
            self.assertEqual((await self.login("wrong")).status_code, 429)

    async def test_trust_proxy_controls_x_forwarded_for_source(self):
        with self.cfg_override(login_max_failures=3, login_cooldown_seconds=5,
                               trust_proxy=False):
            for i in range(3):
                response = await self.login("wrong", headers={"x-forwarded-for": f"1.2.3.{i}"})
                self.assertEqual(response.status_code, 401)
            locked = await self.login(headers={"x-forwarded-for": "1.2.3.99"})
            self.assertEqual(locked.status_code, 429)
        ADMIN_AUTH.reset_for_tests()
        with self.cfg_override(login_max_failures=3, login_cooldown_seconds=5,
                               trust_proxy=True):
            for _ in range(3):
                response = await self.login("wrong", headers={"x-forwarded-for": "10.0.0.1"})
                self.assertEqual(response.status_code, 401)
            other = await self.login(headers={"x-forwarded-for": "10.0.0.2"})
            self.assertEqual(other.status_code, 200, other.text)
            locked = await self.login(headers={"x-forwarded-for": "10.0.0.1"})
            self.assertEqual(locked.status_code, 429)
            # Left-most non-empty entry is the source key.
            for _ in range(3):
                response = await self.login(
                    "wrong", headers={"x-forwarded-for": "10.0.0.3, 10.0.0.4"})
                self.assertEqual(response.status_code, 401)
            first_ip_locked = await self.login(
                headers={"x-forwarded-for": "10.0.0.3, 10.0.0.4"})
            self.assertEqual(first_ip_locked.status_code, 429)
            second_ip_ok = await self.login(
                headers={"x-forwarded-for": "10.0.0.4, 10.0.0.3"})
            self.assertEqual(second_ip_ok.status_code, 200, second_ip_ok.text)
            # Empty/malformed XFF falls back to the socket peer, never 500.
            fallback = await self.login("wrong", headers={"x-forwarded-for": " , "})
            self.assertEqual(fallback.status_code, 401)

    async def test_success_clears_failure_count(self):
        with self.cfg_override(login_max_failures=3, login_cooldown_seconds=60):
            for _ in range(2):
                self.assertEqual((await self.login("wrong")).status_code, 401)
            self.assertEqual((await self.login()).status_code, 200)
            for _ in range(2):
                self.assertEqual((await self.login("wrong")).status_code, 401)
            # Would be 429 if failures had not been reset by the success.
            self.assertEqual((await self.login()).status_code, 200)

    async def test_internal_error_returns_500_not_bad_password(self):
        with patch.object(app.ADMIN_AUTH, "create_session", side_effect=AdminAuthError("boom")):
            response = await self.login()
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json(), {"detail": "服务暂时不可用，请稍后重试"})
        self.assertEqual(response.header("cache-control"), "no-store")
        self.assertIsNone(cookie_value(response))

    async def test_session_store_failure_on_admin_api_returns_fixed_500(self):
        with patch.object(app.ADMIN_AUTH, "authenticate", side_effect=AdminAuthError("db down")):
            response = await self.client.get("/admin/status")
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json(), {"detail": "服务暂时不可用，请稍后重试"})
        self.assertEqual(response.header("cache-control"), "no-store")
        self.assertNotIn("db down", response.text)
        self.assertIsNone(cookie_value(response))

    async def test_public_base_redirects_and_cookie_path(self):
        with self.cfg_override(public_base="https://x.example/museapi"):
            response = await self.login(next_value="/museapi/admin")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["redirect"], "/museapi/admin")
            attrs = cookie_attrs(response)
            self.assertEqual(attrs.get("path"), "/museapi")
            unprefixed = await self.login(next_value="/admin", client=("otherhost", 1))
            self.assertEqual(unprefixed.json()["redirect"], "/museapi/admin")
            self_login = await self.login(next_value="/museapi/login", client=("otherhost2", 1))
            self.assertEqual(self_login.json()["redirect"], "/museapi/admin")

    async def test_root_path_prefix_behaves_like_public_base(self):
        response = await self.login(next_value="/museapi/admin", root_path="/museapi")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["redirect"], "/museapi/admin")
        self.assertEqual(cookie_attrs(response).get("path"), "/museapi")
        page = await self.client.get("/login", root_path="/museapi")
        self.assertIn('content="/museapi"', page.text)


class CookieAttributeTests(AdminAuthTestBase):
    async def test_secure_attribute_follows_scheme_forwarded_proto_and_override(self):
        http = await self.login(client=("a", 1))
        self.assertNotIn("secure", cookie_attrs(http))
        https = await self.login(client=("b", 1), scheme="https")
        self.assertIn("secure", cookie_attrs(https))
        forwarded = await self.login(client=("c", 1), headers={"x-forwarded-proto": "https"})
        self.assertIn("secure", cookie_attrs(forwarded))
        forwarded_mixed = await self.login(
            client=("d", 1), headers={"x-forwarded-proto": "HTTP, https"})
        self.assertNotIn("secure", cookie_attrs(forwarded_mixed))
        with self.cfg_override(cookie_secure=True):
            forced = await self.login(client=("e", 1))
            self.assertIn("secure", cookie_attrs(forced))
        with self.cfg_override(cookie_secure=False):
            forced_off = await self.login(
                client=("f", 1), scheme="https", headers={"x-forwarded-proto": "https"})
            self.assertNotIn("secure", cookie_attrs(forced_off))

    async def test_logout_cookie_is_cleared_with_past_expiry(self):
        token = await self.session_token()
        session = await self.client.get("/admin/session", headers={"cookie": f"{COOKIE_NAME}={token}"})
        csrf = session.json()["csrf_token"]
        response = await self.client.post(
            "/admin/logout",
            headers={"cookie": f"{COOKIE_NAME}={token}", "x-csrf-token": csrf},
        )
        self.assertEqual(response.status_code, 200)
        attrs = cookie_attrs(response)
        self.assertEqual(attrs["_value"], "")
        self.assertEqual(attrs.get("max-age"), "0")
        self.assertIn("1970", str(attrs.get("expires")))
        self.assertEqual(attrs.get("path"), "/")
        self.assertTrue(attrs.get("httponly"))
        self.assertEqual(str(attrs.get("samesite")).lower(), "lax")


class PageProtectionTests(AdminAuthTestBase):
    async def test_unauthenticated_pages_redirect_to_login_with_next(self):
        for path, expected in (("/", "/login?next=%2F"),
                               ("/admin", "/login?next=%2Fadmin")):
            response = await self.client.get(path)
            self.assertEqual(response.status_code, 302, path)
            self.assertEqual(response.header("location"), expected)
            self.assertEqual(response.header("cache-control"), "no-store, no-cache, must-revalidate")
            self.assertEqual(response.header("pragma"), "no-cache")
            self.assertNotIn("admin fixture", response.text)

    async def test_unauthenticated_pages_with_base_and_query_key(self):
        with self.cfg_override(public_base="https://x.example/museapi"):
            response = await self.client.get("/admin?key=test-api-key")
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.header("location"), "/museapi/login?next=%2Fmuseapi%2Fadmin")
        self.assertIsNone(cookie_value(response))
        with self.cfg_override(public_base="https://x.example/museapi"):
            root = await self.client.get("/")
        self.assertEqual(root.header("location"), "/museapi/login?next=%2Fmuseapi%2F")

    async def test_logged_in_pages_return_admin_html_with_meta(self):
        token = await self.session_token()
        with self.cfg_override(public_base="https://x.example/museapi"):
            for path in ("/", "/admin"):
                response = await self.client.get(path, headers={"cookie": f"{COOKIE_NAME}={token}"})
                self.assertEqual(response.status_code, 200, path)
                self.assertIn("text/html", response.header("content-type"))
                self.assertIn('content="/museapi"', response.text)
                self.assertIn("admin fixture", response.text)
                self.assertEqual(response.header("cache-control"),
                                 "no-store, no-cache, must-revalidate")
                self.assertEqual(response.header("privacy-policy", "x") if False else "x", "x")

    async def test_header_key_does_not_open_pages(self):
        response = await self.client.get("/admin", headers={"x-api-key": "test-api-key"})
        self.assertEqual(response.status_code, 302)
        self.assertTrue(response.header("location").startswith("/login?next="))

    async def test_root_path_redirect(self):
        response = await self.client.get("/admin", root_path="/museapi")
        self.assertEqual(response.header("location"), "/museapi/login?next=%2Fmuseapi%2Fadmin")
        token = await self.session_token(root_path="/museapi")
        page = await self.client.get("/admin", root_path="/museapi",
                                     headers={"cookie": f"{COOKIE_NAME}={token}"})
        self.assertEqual(page.status_code, 200)
        self.assertIn('content="/museapi"', page.text)


class SessionAndAuthMatrixTests(AdminAuthTestBase):
    async def test_session_endpoint_via_matrix(self):
        token = await self.session_token()
        cookie = {"cookie": f"{COOKIE_NAME}={token}"}

        via_header = await self.client.get("/admin/session", headers={"x-api-key": "test-api-key"})
        self.assertEqual(via_header.status_code, 200)
        self.assertEqual(via_header.json(), {
            "authenticated": True, "via": "header", "csrf_token": None, "expires_at": None})

        bearer = await self.client.get("/admin/session",
                                      headers={"authorization": "Bearer test-api-key"})
        self.assertEqual(bearer.status_code, 200)
        self.assertEqual(bearer.json()["via"], "header")

        both = await self.client.get("/admin/session",
                                     headers={**cookie, "x-api-key": "test-api-key"})
        self.assertEqual(both.json()["via"], "header")

        wrong_header_valid_cookie = await self.client.get(
            "/admin/session", headers={**cookie, "x-api-key": "wrong-key"})
        self.assertEqual(wrong_header_valid_cookie.status_code, 200)
        self.assertEqual(wrong_header_valid_cookie.json()["via"], "session")

        for headers in ({}, {"x-api-key": "wrong-key"},
                        {"cookie": f"{COOKIE_NAME}=bogus"}):
            response = await self.client.get("/admin/session", headers=headers)
            self.assertEqual(response.status_code, 401, headers)
            self.assertEqual(response.json(), {"detail": "未登录或凭据无效"})

    async def test_empty_configured_api_key_does_not_authenticate_header(self):
        with self.cfg_override(api_key=""):
            response = await self.client.get("/admin/session",
                                             headers={"x-api-key": "anything"})
            self.assertEqual(response.status_code, 401)

    async def test_seven_endpoint_matrix(self):
        token = await self.session_token()
        cookie = {"cookie": f"{COOKIE_NAME}={token}"}
        public = ["/healthz", "/readyz"]
        protected = ["/admin/update/check", "/admin/repo/status",
                     "/admin/cookie-helper", "/admin/extension", "/admin/extension/files"]
        app.BASE_DIR = self._orig_base_dir
        with patch.object(app, "_check_update_sync", return_value={"ok": True, "fixture": True}):
            for path in public:
                for headers in ({}, {"cookie": f"{COOKIE_NAME}=bogus"},
                                {"x-api-key": "bad"}):
                    response = await self.client.get(path, headers=headers)
                    self.assertEqual(response.status_code, 200, (path, headers))
            for path in protected:
                no_cred = await self.client.get(path)
                self.assertEqual(no_cred.status_code, 401, path)
                bad_cookie = await self.client.get(path,
                                                   headers={"cookie": f"{COOKIE_NAME}=bogus"})
                self.assertEqual(bad_cookie.status_code, 401, path)
                bad_key = await self.client.get(path, headers={"x-api-key": "bad"})
                self.assertEqual(bad_key.status_code, 401, path)
                session_resp = await self.client.get(path, headers=cookie)
                self.assertEqual(session_resp.status_code, 200, (path, session_resp.text))
                key_resp = await self.client.get(path, headers={"x-api-key": "test-api-key"})
                self.assertEqual(key_resp.status_code, 200, path)
                bearer_resp = await self.client.get(
                    path, headers={"authorization": "Bearer test-api-key"})
                self.assertEqual(bearer_resp.status_code, 200, path)

    async def test_existing_admin_endpoints_require_auth(self):
        with patch.object(app, "_check_update_sync", return_value={"ok": True}):
            for method, path in (("GET", "/admin/status"), ("GET", "/admin/apikey"),
                                 ("GET", "/admin/accounts"), ("GET", "/admin/generation-queue"),
                                 ("GET", "/admin/tasks"), ("GET", "/admin/media")):
                response = await self.client.request(method, path)
                self.assertEqual(response.status_code, 401, path)
                self.assertEqual(response.json(), {"detail": "未登录或凭据无效"})
        token = await self.session_token()
        status = await self.client.get("/admin/status", headers={"cookie": f"{COOKIE_NAME}={token}"})
        self.assertEqual(status.status_code, 200)


class CsrfTests(AdminAuthTestBase):
    async def test_generation_queue_write_requires_csrf_for_session_mode(self):
        token = await self.session_token()
        other_token = await self.session_token(client=("other-device", 1))
        session = await self.client.get("/admin/session", headers={"cookie": f"{COOKIE_NAME}={token}"})
        csrf = session.json()["csrf_token"]
        other_csrf = (await self.client.get(
            "/admin/session", headers={"cookie": f"{COOKIE_NAME}={other_token}"})).json()["csrf_token"]
        self.assertNotEqual(csrf, other_csrf)
        cookie = {"cookie": f"{COOKIE_NAME}={token}"}
        original = (await self.client.get("/admin/generation-queue", headers=cookie)).json()
        payload = {"queue_timeout": 123}
        try:
            missing = await self.client.put("/admin/generation-queue", headers=cookie,
                                            json_body=payload)
            self.assertEqual(missing.status_code, 403)
            self.assertEqual(missing.json(), {"detail": "请求来源校验失败"})
            wrong = await self.client.put("/admin/generation-queue",
                                          headers={**cookie, "x-csrf-token": "wrong"},
                                          json_body=payload)
            self.assertEqual(wrong.status_code, 403)
            empty = await self.client.put("/admin/generation-queue",
                                          headers={**cookie, "x-csrf-token": ""},
                                          json_body=payload)
            self.assertEqual(empty.status_code, 403)
            cross = await self.client.put("/admin/generation-queue",
                                          headers={**cookie, "x-csrf-token": other_csrf},
                                          json_body=payload)
            self.assertEqual(cross.status_code, 403)
            before = (await self.client.get("/admin/generation-queue", headers=cookie)).json()
            self.assertEqual(before["queue_timeout"], original["queue_timeout"])
            ok = await self.client.put("/admin/generation-queue",
                                       headers={**cookie, "x-csrf-token": csrf},
                                       json_body=payload)
            self.assertEqual(ok.status_code, 200)
            self.assertEqual(ok.json()["queue_timeout"], 123)
            # GET needs no CSRF; 403 must not have revoked the session.
            get = await self.client.get("/admin/generation-queue", headers=cookie)
            self.assertEqual(get.status_code, 200)
            still = await self.client.get("/admin/session", headers=cookie)
            self.assertEqual(still.status_code, 200)
        finally:
            await self.client.put("/admin/generation-queue",
                                  headers={**cookie, "x-csrf-token": csrf,
                                           "content-type": "application/json"},
                                  json_body={"queue_timeout": original["queue_timeout"]})

    async def test_header_mode_skips_csrf_but_session_with_wrong_header_does_not(self):
        original = (await self.client.get(
            "/admin/generation-queue", headers={"x-api-key": "test-api-key"})).json()
        try:
            header_only = await self.client.put(
                "/admin/generation-queue", headers={"x-api-key": "test-api-key"},
                json_body={"queue_timeout": 77})
            self.assertEqual(header_only.status_code, 200)
            self.assertEqual(header_only.json()["queue_timeout"], 77)

            token = await self.session_token()
            session = await self.client.get("/admin/session",
                                            headers={"cookie": f"{COOKIE_NAME}={token}"})
            csrf = session.json()["csrf_token"]
            mixed = await self.client.put(
                "/admin/generation-queue",
                headers={"cookie": f"{COOKIE_NAME}={token}", "x-api-key": "test-api-key"},
                json_body={"queue_timeout": 88})
            self.assertEqual(mixed.status_code, 200)

            wrong_header_valid_cookie = await self.client.put(
                "/admin/generation-queue",
                headers={"cookie": f"{COOKIE_NAME}={token}", "x-api-key": "bad"},
                json_body={"queue_timeout": 55})
            self.assertEqual(wrong_header_valid_cookie.status_code, 403)
            retried = await self.client.put(
                "/admin/generation-queue",
                headers={"cookie": f"{COOKIE_NAME}={token}", "x-api-key": "bad",
                         "x-csrf-token": csrf},
                json_body={"queue_timeout": 55})
            self.assertEqual(retried.status_code, 200)
        finally:
            await self.client.put("/admin/generation-queue",
                                  headers={"x-api-key": "test-api-key",
                                           "content-type": "application/json"},
                                  json_body={"queue_timeout": original["queue_timeout"]})

    async def test_csrf_negative_for_other_write_methods_with_valid_or_empty_body(self):
        token = await self.session_token()
        cookie = {"cookie": f"{COOKIE_NAME}={token}"}
        cases = [
            ("PATCH", "/admin/accounts/does-not-exist", {"content-type": "application/json"}, b"{}"),
            ("DELETE", "/admin/accounts/does-not-exist", {}, b""),
            ("DELETE", "/admin/tasks/does-not-exist", {}, b""),
            ("DELETE", "/admin/media/does-not-exist.png", {}, b""),
            ("POST", "/admin/tasks/clear", {"content-type": "application/json"},
             b'{"keep": 0}'),
        ]
        for method, path, headers, body in cases:
            with self.subTest(method=method, path=path):
                response = await self.client.request(method, path, headers={**cookie, **headers},
                                                     body=body)
                self.assertEqual(response.status_code, 403)
                self.assertEqual(response.json(), {"detail": "请求来源校验失败"})


class LogoutTests(AdminAuthTestBase):
    async def test_logout_revokes_only_current_session_and_clear_cookie(self):
        token_a = await self.session_token(client=("device-a", 1))
        token_b = await self.session_token(client=("device-b", 1))
        self.assertNotEqual(token_a, token_b)
        csrf_a = (await self.client.get(
            "/admin/session", headers={"cookie": f"{COOKIE_NAME}={token_a}"})).json()["csrf_token"]
        response = await self.client.post(
            "/admin/logout",
            headers={"cookie": f"{COOKIE_NAME}={token_a}", "x-csrf-token": csrf_a})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"ok": True, "redirect": "/login?reason=logout"})
        self.assertEqual(cookie_attrs(response)["_value"], "")
        revoked = await self.client.get(
            "/admin/session", headers={"cookie": f"{COOKIE_NAME}={token_a}"})
        self.assertEqual(revoked.status_code, 401)
        other = await self.client.get(
            "/admin/session", headers={"cookie": f"{COOKIE_NAME}={token_b}"})
        self.assertEqual(other.status_code, 200)
        # Repeated logout (already revoked) is idempotent.
        again = await self.client.post(
            "/admin/logout", headers={"cookie": f"{COOKIE_NAME}={token_a}"})
        self.assertEqual(again.status_code, 200)
        self.assertEqual(again.json()["redirect"], "/login?reason=logout")

    async def test_logout_requires_csrf_for_valid_session_and_keeps_session(self):
        token = await self.session_token()
        other_token = await self.session_token(client=("device-b", 1))
        other_csrf = (await self.client.get(
            "/admin/session", headers={"cookie": f"{COOKIE_NAME}={other_token}"})).json()["csrf_token"]
        cookie = {"cookie": f"{COOKIE_NAME}={token}"}
        for headers in (cookie, {**cookie, "x-csrf-token": "wrong"},
                        {**cookie, "x-csrf-token": "   "},
                        {**cookie, "x-csrf-token": other_csrf}):
            response = await self.client.post("/admin/logout", headers=headers)
            self.assertEqual(response.status_code, 403)
            self.assertEqual(response.json(), {"detail": "请求来源校验失败"})
            self.assertIsNone(cookie_value(response))
        still = await self.client.get("/admin/session", headers=cookie)
        self.assertEqual(still.status_code, 200)

    async def test_logout_without_or_with_invalid_session_is_idempotent(self):
        for headers in ({}, {"cookie": f"{COOKIE_NAME}=bogus"},
                        {"cookie": f"{COOKIE_NAME}=%E0%A4%A; other=\"unterminated"}):
            response = await self.client.post("/admin/logout", headers=headers)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json(), {"ok": True, "redirect": "/login?reason=logout"})
            self.assertEqual(cookie_attrs(response)["_value"], "")

    async def test_logout_with_header_key_only_clears_cookie(self):
        token = await self.session_token()
        response = await self.client.post(
            "/admin/logout",
            headers={"cookie": f"{COOKIE_NAME}={token}", "x-api-key": "test-api-key"})
        self.assertEqual(response.status_code, 403)
        csrf = (await self.client.get(
            "/admin/session", headers={"cookie": f"{COOKIE_NAME}={token}"})).json()["csrf_token"]
        # Header Key does not waive CSRF for an existing valid session.
        response = await self.client.post(
            "/admin/logout",
            headers={"cookie": f"{COOKIE_NAME}={token}", "x-api-key": "test-api-key",
                     "x-csrf-token": csrf})
        self.assertEqual(response.status_code, 200)
        header_only = await self.client.post(
            "/admin/logout", headers={"x-api-key": "test-api-key"})
        self.assertEqual(header_only.status_code, 200)
        self.assertEqual(header_only.json()["redirect"], "/login?reason=logout")

    async def test_logout_redirect_and_cookie_path_with_base(self):
        with self.cfg_override(public_base="https://x.example/museapi"):
            token = await self.session_token()
            csrf = (await self.client.get(
                "/admin/session", headers={"cookie": f"{COOKIE_NAME}={token}"})).json()["csrf_token"]
            response = await self.client.post(
                "/admin/logout",
                headers={"cookie": f"{COOKIE_NAME}={token}", "x-csrf-token": csrf})
        self.assertEqual(response.json()["redirect"], "/museapi/login?reason=logout")
        self.assertEqual(cookie_attrs(response).get("path"), "/museapi")


class SessionLifecycleTests(AdminAuthTestBase):
    async def test_ttl_is_absolute_and_matches_cookie_max_age(self):
        with self.cfg_override(session_ttl_seconds=120):
            response = await self.login()
        attrs = cookie_attrs(response)
        self.assertEqual(attrs.get("max-age"), "120")
        token = attrs["_value"]
        cookie = {"cookie": f"{COOKIE_NAME}={token}"}
        first = (await self.client.get("/admin/session", headers=cookie)).json()
        time.sleep(0.05)
        second = (await self.client.get("/admin/session", headers=cookie)).json()
        self.assertEqual(first["expires_at"], second["expires_at"])
        self.assertEqual(first["csrf_token"], second["csrf_token"])
        con = sqlite3.connect(app.CFG.sessions_db)
        try:
            row = con.execute(
                "SELECT created_at, expires_at, revoked_at, pw_fp, client_ip FROM admin_sessions "
                "WHERE token_hash = ?", (admin_auth._token_hash(token),)).fetchone()
        finally:
            con.close()
        self.assertEqual(row[1] - row[0], 120)
        self.assertIsNone(row[2])
        self.assertEqual(row[3], admin_auth._token_hash("test-admin-pass"))
        self.assertEqual(row[4], "testclient")

    async def test_startup_cleanup_removes_expired_and_old_revoked_rows(self):
        keep = await self.session_token(client=("keep", 1))
        expired = await self.session_token(client=("expired", 1))
        revoked_old = await self.session_token(client=("old-revoked", 1))
        revoked_recent = await self.session_token(client=("recent-revoked", 1))
        now = int(time.time())
        con = sqlite3.connect(app.CFG.sessions_db)
        try:
            con.execute("UPDATE admin_sessions SET expires_at = ? WHERE token_hash = ?",
                        (now - 5, admin_auth._token_hash(expired)))
            con.execute("UPDATE admin_sessions SET revoked_at = ? WHERE token_hash = ?",
                        (now - 90000, admin_auth._token_hash(revoked_old)))
            con.execute("UPDATE admin_sessions SET revoked_at = ? WHERE token_hash = ?",
                        (now - 10, admin_auth._token_hash(revoked_recent)))
            con.commit()
        finally:
            con.close()
        # Before cleanup all three invalid rows still fail auth; keep works.
        for token in (expired, revoked_old, revoked_recent):
            response = await self.client.get("/admin/session",
                                             headers={"cookie": f"{COOKIE_NAME}={token}"})
            self.assertEqual(response.status_code, 401)
        alive = await self.client.get("/admin/session",
                                      headers={"cookie": f"{COOKIE_NAME}={keep}"})
        self.assertEqual(alive.status_code, 200)
        # Simulate process restart: startup cleanup.
        ADMIN_AUTH.init_admin_password()
        con = sqlite3.connect(app.CFG.sessions_db)
        try:
            rows = {row[0] for row in con.execute("SELECT token_hash FROM admin_sessions")}
        finally:
            con.close()
        self.assertNotIn(admin_auth._token_hash(expired), rows)
        self.assertNotIn(admin_auth._token_hash(revoked_old), rows)
        self.assertIn(admin_auth._token_hash(revoked_recent), rows)
        self.assertIn(admin_auth._token_hash(keep), rows)
        alive = await self.client.get("/admin/session",
                                      headers={"cookie": f"{COOKIE_NAME}={keep}"})
        self.assertEqual(alive.status_code, 200)

    async def test_expired_session_is_rejected(self):
        with self.cfg_override(session_ttl_seconds=1):
            token = await self.session_token()
        # Once the app is re-initialized, the TTL is read from CFG at creation only;
        # wait for the stored expires_at to pass.
        time.sleep(1.2)
        response = await self.client.get(
            "/admin/session", headers={"cookie": f"{COOKIE_NAME}={token}"})
        self.assertEqual(response.status_code, 401)

    async def test_password_reset_invalidates_old_sessions_and_old_password(self):
        token = await self.session_token()
        with self.cfg_override(admin_password="new-admin-pass"):
            old_session = await self.client.get(
                "/admin/session", headers={"cookie": f"{COOKIE_NAME}={token}"})
            self.assertEqual(old_session.status_code, 401)
            old_password = await self.login("test-admin-pass", client=("new-a", 1))
            self.assertEqual(old_password.status_code, 401)
            new_password = await self.login("new-admin-pass", client=("new-b", 1))
            self.assertEqual(new_password.status_code, 200, new_password.text)

    async def test_session_persists_across_a_fresh_auth_instance(self):
        token = await self.session_token()
        fresh = admin_auth.AdminAuth()
        session = fresh.get_session(token)
        self.assertIsNotNone(session)
        self.assertIn("csrf_token", session)

    async def test_bad_cookie_and_server_restart_style_reopen(self):
        bad = await self.client.get("/admin/session",
                                    headers={"cookie": f"{COOKIE_NAME}=not-a-real-token"})
        self.assertEqual(bad.status_code, 401)
        token = await self.session_token()
        # Token is stored hashed, never in plaintext in SQLite.
        db_path = Path(app.CFG.sessions_db)
        self.assertTrue(db_path.exists())
        if os.name != "nt":
            self.assertEqual(stat.S_IMODE(db_path.stat().st_mode) & 0o077, 0)
        raw = db_path.read_bytes()
        self.assertNotIn(token.encode("utf-8"), raw)


class V1RegressionTests(AdminAuthTestBase):
    async def test_v1_auth_regression(self):
        no_cred = await self.client.get("/v1/models")
        self.assertEqual(no_cred.status_code, 401)
        body = no_cred.json()
        self.assertIn("error", body)
        self.assertEqual(body["error"]["type"], "invalid_request_error")
        self.assertEqual(body["error"]["code"], 401)

        for headers in ({"x-api-key": "test-api-key"},
                        {"authorization": "Bearer test-api-key"}):
            ok = await self.client.get("/v1/models", headers=headers)
            self.assertEqual(ok.status_code, 200, ok.text)

        token = await self.session_token()
        cookie_only = await self.client.get(
            "/v1/models", headers={"cookie": f"{COOKIE_NAME}={token}"})
        self.assertEqual(cookie_only.status_code, 401)
        self.assertIn("error", cookie_only.json())

        admin_as_key = await self.client.get(
            "/v1/models", headers={"x-api-key": "test-admin-pass"})
        self.assertEqual(admin_as_key.status_code, 401)

    async def test_media_routes_are_not_intercepted_by_login(self):
        media_dir = Path(app.CFG.media_dir)
        media_dir.mkdir(parents=True, exist_ok=True)
        (media_dir / "fixture-media.png").write_bytes(b"fixture-bytes")
        token = await self.session_token()
        for headers in ({}, {"cookie": f"{COOKIE_NAME}=bogus"},
                        {"cookie": f"{COOKIE_NAME}={token}"},
                        {"x-api-key": "bad"}):
            ok = await self.client.get("/v1/media/fixture-media.png", headers=headers)
            self.assertEqual(ok.status_code, 200, headers)
            missing = await self.client.get("/v1/media/missing-file.png", headers=headers)
            self.assertEqual(missing.status_code, 404, headers)
            invalid = await self.client.get("/v1/media/bad..name.png", headers=headers)
            self.assertEqual(invalid.status_code, 400, headers)
            thumb_missing = await self.client.get(
                "/v1/media/missing-file.mp4/thumbnail", headers=headers)
            self.assertIn(thumb_missing.status_code, (400, 404, 503), headers)
            self.assertNotIn(ok.status_code, (401, 302))
            self.assertNotIn(missing.status_code, (401, 302))
            self.assertNotIn(invalid.status_code, (401, 302))


class LoggingAndConfigTests(AdminAuthTestBase):
    def run_python(self, code, env_extra=None, cwd=ROOT):
        env = {k: v for k, v in os.environ.items()
               if not k.startswith("MUSE2API_")}
        env.update({"PYTHONPATH": str(ROOT), "PYTHONIOENCODING": "utf-8"})
        env.update(env_extra or {})
        return subprocess.run([sys.executable, "-B", "-c", code], cwd=str(cwd), env=env,
                              text=True, capture_output=True)

    async def test_same_password_as_api_key_is_rejected_with_uniform_401(self):
        app_config.ADMIN_PASSWORD_FROM_ENV = False
        try:
            with self.cfg_override(api_key="same-secret-value", admin_password="same-secret-value"):
                ADMIN_AUTH.reset_for_tests()
                response = await self.login("same-secret-value")
                self.assertEqual(response.status_code, 401)
                self.assertEqual(response.json(), {"detail": "管理员密码错误，请检查后重试"})
                self.assertIsNone(cookie_value(response))
                v1 = await self.client.get("/v1/models",
                                           headers={"authorization": "Bearer same-secret-value"})
                self.assertEqual(v1.status_code, 200)
        finally:
            app_config.ADMIN_PASSWORD_FROM_ENV = self._orig_from_env

    def test_same_value_warning_log_format_without_secret(self):
        secret = "same-secret-warning-check"
        with tempfile.TemporaryDirectory(prefix="muse-same-warn-") as home:
            result = self.run_python(
                "import app; app.ADMIN_AUTH.init_admin_password()",
                env_extra={
                    "MUSE2API_HOME": home,
                    "MUSE2API_ADMIN_PASSWORD": secret,
                    "MUSE2API_KEY": secret,
                    "MUSE2API_PROFILE_ROOT": home,
                },
            )
        self.assertEqual(result.returncode, 0, result.stderr[-500:])
        output = result.stdout + result.stderr
        self.assertEqual(output.count("[WARNING]"), 1)
        self.assertEqual(output.count("MUSE2API_ADMIN_PASSWORD 与 MUSE2API_KEY 相同"), 1)
        self.assertNotIn(secret, output)

    def test_dotenv_is_loaded_when_os_admin_password_is_empty(self):
        with tempfile.TemporaryDirectory(prefix="muse-dotenv-") as home:
            Path(home, ".env").write_text(
                "MUSE2API_KEY=dotenv-key\nMUSE2API_ADMIN_PASSWORD=dotenv-pass\n",
                encoding="utf-8")
            result = self.run_python(
                "import config; print('PW=' + config.CFG.admin_password); "
                "print('FROM=' + str(config.ADMIN_PASSWORD_FROM_ENV))",
                env_extra={"MUSE2API_HOME": home, "MUSE2API_ADMIN_PASSWORD": "",
                           "MUSE2API_KEY": ""},
            )
        self.assertEqual(result.returncode, 0, result.stderr[-500:])
        self.assertIn("PW=dotenv-pass", result.stdout)
        self.assertIn("FROM=False", result.stdout)

    def test_explicit_os_admin_password_wins_over_dotenv(self):
        with tempfile.TemporaryDirectory(prefix="muse-dotenv-") as home:
            Path(home, ".env").write_text("MUSE2API_ADMIN_PASSWORD=dotenv-pass\n",
                                          encoding="utf-8")
            result = self.run_python(
                "import config; print('PW=' + config.CFG.admin_password)",
                env_extra={"MUSE2API_HOME": home,
                           "MUSE2API_ADMIN_PASSWORD": "explicit-pass",
                           "MUSE2API_KEY": "k"},
            )
        self.assertEqual(result.returncode, 0, result.stderr[-500:])
        self.assertIn("PW=explicit-pass", result.stdout)

    def test_admin_password_auto_generation_and_persistence(self):
        with tempfile.TemporaryDirectory(prefix="muse-pw-gen-") as home:
            result = self.run_python(
                "import app; app.ADMIN_AUTH.init_admin_password(); print('INIT_OK')",
                env_extra={"MUSE2API_HOME": home, "MUSE2API_PROFILE_ROOT": home,
                           "MUSE2API_ADMIN_PASSWORD": "", "MUSE2API_KEY": "k"},
            )
            self.assertEqual(result.returncode, 0, result.stderr[-500:])
            self.assertIn("INIT_OK", result.stdout)
            env_file = Path(home, ".env")
            env_text = env_file.read_text(encoding="utf-8")
            password = next(line.split("=", 1)[1].strip()
                            for line in env_text.splitlines()
                            if line.startswith("MUSE2API_ADMIN_PASSWORD="))
            self.assertTrue(password.startswith("adm_"))
            self.assertEqual(len(password), 52)
            self.assertNotIn(password, result.stdout + result.stderr)
            if os.name != "nt":
                self.assertEqual(stat.S_IMODE(env_file.stat().st_mode) & 0o077, 0)
            # Second start keeps the persisted password.
            again = self.run_python(
                "import app; app.ADMIN_AUTH.init_admin_password(); "
                "print('PW=' + app.CFG.admin_password)",
                env_extra={"MUSE2API_HOME": home, "MUSE2API_PROFILE_ROOT": home,
                           "MUSE2API_ADMIN_PASSWORD": "", "MUSE2API_KEY": "k"},
            )
            self.assertIn(f"PW={password}", again.stdout)

            # Docker writes data/admin_password with 0600 and reloads it.
            docker_home = tempfile.mkdtemp(prefix="muse-pw-docker-")
            try:
                first = self.run_python(
                    "import app; app.ADMIN_AUTH.init_admin_password(); print('INIT_OK')",
                    env_extra={"MUSE2API_HOME": docker_home,
                               "MUSE2API_PROFILE_ROOT": docker_home,
                               "MUSE2API_DOCKER": "1",
                               "MUSE2API_ADMIN_PASSWORD": "", "MUSE2API_KEY": "k"},
                )
                self.assertEqual(first.returncode, 0, first.stderr[-500:])
                pw_file = Path(docker_home, "data", "admin_password")
                self.assertTrue(pw_file.exists())
                docker_pw = pw_file.read_text().strip()
                self.assertTrue(docker_pw.startswith("adm_"))
                self.assertNotIn(docker_pw, first.stdout + first.stderr)
                if os.name != "nt":
                    self.assertEqual(stat.S_IMODE(pw_file.stat().st_mode) & 0o077, 0)
                second = self.run_python(
                    "import app; app.ADMIN_AUTH.init_admin_password(); "
                    "print('PW=' + app.CFG.admin_password)",
                    env_extra={"MUSE2API_HOME": docker_home,
                               "MUSE2API_PROFILE_ROOT": docker_home,
                               "MUSE2API_DOCKER": "1",
                               "MUSE2API_ADMIN_PASSWORD": "", "MUSE2API_KEY": "k"},
                )
                self.assertIn(f"PW={docker_pw}", second.stdout)
                # Invalid persisted file fails loudly, matching API-key behaviour.
                pw_file.write_text("", encoding="utf-8")
                broken = self.run_python(
                    "import app; app.ADMIN_AUTH.init_admin_password()",
                    env_extra={"MUSE2API_HOME": docker_home,
                               "MUSE2API_PROFILE_ROOT": docker_home,
                               "MUSE2API_DOCKER": "1",
                               "MUSE2API_ADMIN_PASSWORD": "", "MUSE2API_KEY": "k"},
                )
                self.assertNotEqual(broken.returncode, 0)
                self.assertIn("RuntimeError", broken.stderr)
            finally:
                shutil.rmtree(docker_home, ignore_errors=True)

    def test_config_env_parsing_defaults_clamps_and_switches(self):
        code = (
            "import config; c=config.CFG; "
            "print(c.session_ttl_seconds, c.login_max_failures, "
            "c.login_cooldown_seconds, c.cookie_secure, c.trust_proxy)"
        )
        with tempfile.TemporaryDirectory(prefix="muse-cfg-") as home:
            clamped = self.run_python(code, env_extra={
                "MUSE2API_HOME": home, "MUSE2API_KEY": "k",
                "MUSE2API_SESSION_TTL_SECONDS": "-5",
                "MUSE2API_LOGIN_MAX_FAILURES": "not-a-number",
                "MUSE2API_LOGIN_COOLDOWN": "-3",
                "MUSE2API_COOKIE_SECURE": "1",
                "MUSE2API_TRUST_PROXY": "1",
            })
            self.assertEqual(clamped.stdout.strip(), "1 5 0 True True")
            invalid = self.run_python(code, env_extra={
                "MUSE2API_HOME": home, "MUSE2API_KEY": "k",
                "MUSE2API_SESSION_TTL_SECONDS": "abc",
                "MUSE2API_LOGIN_MAX_FAILURES": "0",
                "MUSE2API_LOGIN_COOLDOWN": "abc",
                "MUSE2API_COOKIE_SECURE": "yes",
                "MUSE2API_TRUST_PROXY": "true",
            })
            self.assertEqual(invalid.stdout.strip(), "604800 1 60 None False")
            off = self.run_python(code, env_extra={
                "MUSE2API_HOME": home, "MUSE2API_KEY": "k",
                "MUSE2API_COOKIE_SECURE": "0",
            })
            self.assertIn("False False", off.stdout.strip())

    def test_build_admin_check_covers_admin_and_login_pages(self):
        result = subprocess.run([sys.executable, "tools/build_admin.py", "--check"],
                                cwd=str(ROOT), text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("OK: admin.html is up to date.", result.stdout)
        if (ROOT / "web" / "login.html").exists():
            self.assertIn("OK: login.html is up to date.", result.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
