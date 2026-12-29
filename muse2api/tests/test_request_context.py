"""请求级 ID 与异常可见性测试（适配纯协议版 muse2api）。

Run: python tests/test_request_context.py
覆盖：
1. ID 生成与复用（入站回显 / 缺席自生成，响应头 + 日志双面）；
2. 入参防污（R-4 五步：trim / 剔除白名单外 / 截断 128 / 全非法自生成 / 组合顺序）；
3. SSE 透明性（分片逐字节透传、start 恰一次带头、流中途异常 finally reset 无泄漏）；
4. 线程助手（裸 Thread 内日志行携带请求 rid）；
5. 异常 handler 双路径（内层 Formatter 携带 / Server 层请求态显式 rid + 500 带头）；
6. 中间件位次 B-2（CORS preflight OPTIONS 带头——RequestIdMiddleware 居外层的直接证据）；
7. 纯协议路径：healthz/readyz/admin 响应头、异步图片/视频任务对象 request_id、
   rust_bridge 请求头 + JSON 字段透传、engine 出站日志脱敏且携带 rid。

全部进程内 ASGI 驱动：无账号、无网络、无浏览器依赖。
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import sys
import tempfile
import threading
import unittest
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest import mock
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT))

HOME = tempfile.TemporaryDirectory(prefix="muse-request-context-test-")
os.environ.update(
    MUSE2API_HOME=HOME.name,
    MUSE2API_PROFILE_ROOT=HOME.name,
    MUSE2API_KEY="test-m2a-generation-key",
    MUSE2API_ADMIN_KEY="test-adm-management-key",
    MUSE2API_PUBLIC_BASE="",
    MUSE2API_SESSION_TTL_SECONDS="",
    MUSE2API_LOGIN_MAX_FAILURES="",
    MUSE2API_LOGIN_COOLDOWN="",
    MUSE2API_COOKIE_SECURE="",
    MUSE2API_TRUST_PROXY="",
)
os.environ.pop("MUSE2API_DOCKER", None)

from muse2api import app as muse_app  # noqa: E402
from muse2api import rust_bridge  # noqa: E402
from muse2api import engine as engine_mod  # noqa: E402
from muse2api.request_context import (  # noqa: E402
    MuseRequestIdFormatter,
    RequestIdMiddleware,
    request_id_var,
    sanitize_request_id,
    spawn_with_request_id,
)

RID_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
API_KEY = muse_app.CFG.api_key or "test-m2a-generation-key"
ADMIN_KEY = muse_app.CFG.admin_key or API_KEY


def header_values(headers_list, name: str):
    return [v.decode("latin-1") for k, v in headers_list
            if k.decode("latin-1").lower() == name]


class RawASGI:
    """消息级 ASGI 驱动：捕获全部 start/body 消息与穿透异常（SSE / 兜底用）。"""

    def __init__(self, application):
        self.application = application

    async def __call__(self, method, path, headers=None, body=b""):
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
                return {"type": "http.request", "body": body, "more_body": False}
            await asyncio.Event().wait()

        async def send(message):
            messages.append(message)

        error = None
        try:
            await self.application(scope, receive, send)
        except Exception as exc:  # noqa: BLE001 —— 捕获穿透异常供断言
            error = exc
        return messages, error

    def run(self, method, path, headers=None, body=b""):
        messages, error = asyncio.run(self.__call__(method, path, headers, body))
        return messages, error


class CaptureLogHandler(logging.Handler):
    """捕获 muse2api logger 的格式化行（挂同一 MuseRequestIdFormatter）。"""

    def __init__(self):
        super().__init__()
        self.lines: list[str] = []

    def emit(self, record):
        try:
            self.lines.append(self.format(record))
        except Exception:  # noqa: BLE001
            pass


class RequestContextTestBase(unittest.TestCase):
    def setUp(self):
        self.raw = RawASGI(muse_app.app)
        self.cap = CaptureLogHandler()
        self.cap.setFormatter(MuseRequestIdFormatter(
            "%(asctime)s [%(levelname)s] [%(request_id)s] %(name)s: %(message)s"))
        muse_app.log.addHandler(self.cap)
        self.addCleanup(muse_app.log.removeHandler, self.cap)

    # —— 断言辅助 ——
    def start_message(self, messages):
        starts = [m for m in messages if m.get("type") == "http.response.start"]
        return starts[0] if starts else None, starts

    def status(self, messages):
        start, _ = self.start_message(messages)
        return start["status"] if start else None

    def resp_headers(self, messages):
        start, _ = self.start_message(messages)
        return start.get("headers", []) if start else []

    def resp_body(self, messages):
        return b"".join(m.get("body", b"") for m in messages
                        if m.get("type") == "http.response.body")

    def lines_with(self, rid: str):
        return [ln for ln in self.cap.lines if f"[{rid}]" in ln]

    def lines_containing(self, text: str):
        return [ln for ln in self.cap.lines if text in ln]


class IdGenerationAndEchoTests(RequestContextTestBase):
    """§8.1 用例 1：ID 生成与复用。"""

    def test_inbound_id_echoed_in_header_and_log(self):
        messages, _ = self.raw.run(
            "GET", "/v1/models",
            headers={"X-Request-ID": "abc-test-1", "X-API-Key": API_KEY})
        self.assertEqual(self.status(messages), 200)
        values = header_values(self.resp_headers(messages), "x-request-id")
        self.assertEqual(values, ["abc-test-1"])  # 原样回显，不重复追加
        bad_msgs, _ = self.raw.run(
            "GET", "/v1/models",
            headers={"X-Request-ID": "abc-test-1", "X-API-Key": "wrong-key"})
        self.assertEqual(self.status(bad_msgs), 401)
        log_lines = self.lines_with("abc-test-1")
        self.assertTrue(log_lines, f"日志行应携带 [abc-test-1] 段（Formatter 注入），实际: {self.cap.lines[-3:]}")
        self.assertTrue(any("/v1 exc" in ln for ln in log_lines))

    def test_missing_id_self_generated_and_echoed(self):
        messages, _ = self.raw.run(
            "GET", "/v1/models", headers={"X-API-Key": "wrong-key-2"})
        self.assertEqual(self.status(messages), 401)
        values = header_values(self.resp_headers(messages), "x-request-id")
        self.assertEqual(len(values), 1)
        self.assertRegex(values[0], RID_RE)
        self.assertTrue(self.lines_with(values[0]),
                        f"日志行携带自生成 rid，实际: {self.cap.lines[-3:]}")

    def test_contextvar_reset_after_request(self):
        self.raw.run("GET", "/v1/models",
                     headers={"X-Request-ID": "reset-check", "X-API-Key": API_KEY})
        self.assertEqual(request_id_var.get(), "", "finally reset 后 contextvar 不残留")

    def test_request_in_out_logs_carry_rid(self):
        self.raw.run("GET", "/healthz", headers={"X-Request-ID": "io-log-1"})
        lines = self.lines_with("io-log-1")
        self.assertTrue(any("request start GET /healthz" in ln for ln in lines), lines)
        self.assertTrue(any("request done GET /healthz -> 200" in ln for ln in lines), lines)


class SanitizeRequestIdTests(unittest.TestCase):
    """§8.1 用例 2：入参防污（契约精化 R-4 五步）。"""

    def test_trim(self):
        self.assertEqual(sanitize_request_id("  abc-123  "), "abc-123")

    def test_illegal_chars_removed(self):
        self.assertEqual(sanitize_request_id("ab<script>cd"), "abscriptcd")
        self.assertEqual(sanitize_request_id("fe_0d3f.9z-Q"), "fe_0d3f.9z-Q")
        self.assertEqual(sanitize_request_id("chatcmpl-XYZ_1"), "chatcmpl-XYZ_1")

    def test_truncate_128(self):
        out = sanitize_request_id("c" * 200)
        self.assertEqual(out, "c" * 128)
        self.assertLessEqual(len(out), 128)

    def test_all_illegal_self_generated(self):
        out = sanitize_request_id("<<<>>>###")
        self.assertRegex(out, r"^[0-9a-f]{32}$")

    def test_empty_self_generated(self):
        out = sanitize_request_id("")
        self.assertRegex(out, r"^[0-9a-f]{32}$")

    def test_combined_order_strip_before_truncate(self):
        out = sanitize_request_id("ab<>" + "c" * 130)
        self.assertEqual(out, "ab" + "c" * 126)
        self.assertEqual(len(out), 128)
        self.assertNotIn("<", out)

    def test_bytes_input(self):
        self.assertEqual(sanitize_request_id(b"  b2n  "), "b2n")


class SSETransparencyTests(unittest.TestCase):
    """§8.1 用例 3：SSE 透明性（AC-5 核心）——合成流式路由直测中间件形态。"""

    def build_stack_app(self, stream_chunks, fail_after=None):
        from fastapi import FastAPI
        from fastapi.middleware.cors import CORSMiddleware
        from fastapi.responses import StreamingResponse

        test_app = FastAPI()
        test_app.add_middleware(
            CORSMiddleware,
            allow_origins=["*"],
            allow_methods=["GET", "POST", "OPTIONS"],
            allow_headers=["*"],
            expose_headers=["*"],
            max_age=600,
        )
        test_app.add_middleware(RequestIdMiddleware)

        async def sse_route():
            async def gen():
                for i, chunk in enumerate(stream_chunks):
                    if fail_after is not None and i == fail_after:
                        raise RuntimeError("mid-stream boom")
                    yield chunk

            return StreamingResponse(gen(), media_type="text/event-stream")

        test_app.add_api_route("/sse", sse_route, methods=["GET"])
        return test_app

    def test_sse_chunks_pass_through_byte_by_byte(self):
        chunks = [b'data: {"a": 1}\n\n', b'data: {"b": 2}\n\n', b"data: [DONE]\n\n"]
        raw = RawASGI(self.build_stack_app(chunks))
        messages, error = raw.run("GET", "/sse", headers={"X-Request-ID": "sse-rid-1"})
        self.assertIsNone(error)
        bodies = [m.get("body", b"") for m in messages
                  if m.get("type") == "http.response.body"]
        self.assertEqual([b for b in bodies if b], chunks)
        starts = [m for m in messages if m.get("type") == "http.response.start"]
        self.assertEqual(len(starts), 1)
        self.assertEqual(header_values(starts[0].get("headers", []), "x-request-id"),
                         ["sse-rid-1"])
        types = [m.get("type") for m in messages]
        self.assertLess(types.index("http.response.start"),
                        min(i for i, t in enumerate(types) if t == "http.response.body"))

    def test_mid_stream_error_does_not_affect_sent_chunks_and_no_var_leak(self):
        chunks = [b"chunk-1\n", b"chunk-2\n"]
        raw = RawASGI(self.build_stack_app(chunks, fail_after=2))
        messages, error = raw.run("GET", "/sse", headers={"X-Request-ID": "sse-mid-1"})
        if error is not None:
            self.assertIsInstance(error, RuntimeError)
        bodies = [m.get("body", b"") for m in messages
                  if m.get("type") == "http.response.body"]
        self.assertEqual([b for b in bodies if b], chunks)
        self.assertEqual(request_id_var.get(), "")

    def test_preflight_options_carries_request_id(self):
        """§8.1 用例 6 / B-2：CORS 层响应带头——中间件居外层的直接证据。"""
        raw = RawASGI(self.build_stack_app([b"unused"]))
        messages, error = raw.run("OPTIONS", "/sse", headers={
            "Origin": "http://example.com",
            "Access-Control-Request-Method": "GET",
        })
        self.assertIsNone(error)
        start = next(m for m in messages if m.get("type") == "http.response.start")
        self.assertEqual(start["status"], 200)
        values = header_values(start.get("headers", []), "x-request-id")
        self.assertEqual(len(values), 1, "preflight OPTIONS 响应必须携带 X-Request-ID")
        self.assertRegex(values[0], RID_RE)

    def test_inbound_header_survives_cors_short_circuit(self):
        raw = RawASGI(self.build_stack_app([b"unused"]))
        messages, error = raw.run("OPTIONS", "/sse", headers={
            "Origin": "http://example.com",
            "Access-Control-Request-Method": "GET",
            "X-Request-ID": "cors-echo-1",
        })
        self.assertIsNone(error)
        start = next(m for m in messages if m.get("type") == "http.response.start")
        self.assertEqual(header_values(start.get("headers", []), "x-request-id"),
                         ["cors-echo-1"])


class ThreadHelperTests(RequestContextTestBase):
    """§8.1 用例 4：线程助手（覆盖裸 Thread 四形态的共同机制）。"""

    def test_thread_log_carries_request_rid(self):
        rid = "thread-rid-1"
        token = request_id_var.set(rid)
        try:
            done = threading.Event()

            def worker():
                muse_app.log.info("thread helper probe")
                done.set()

            threading.Thread(target=spawn_with_request_id(worker), daemon=True).start()
            self.assertTrue(done.wait(timeout=5))
        finally:
            request_id_var.reset(token)

        lines = self.lines_with(rid)
        self.assertTrue(any("thread helper probe" in ln for ln in lines),
                        f"线程内日志行应携带 [{rid}]，实际: {self.cap.lines[-3:]}")

    def test_thread_without_request_context_falls_back_to_dash(self):
        done = threading.Event()

        def worker():
            muse_app.log.info("thread no-context probe")
            done.set()

        threading.Thread(target=spawn_with_request_id(worker), daemon=True).start()
        self.assertTrue(done.wait(timeout=5))
        lines = self.lines_containing("thread no-context probe")
        self.assertTrue(lines, "探针行存在")
        self.assertTrue(any("[-] muse2api: thread no-context probe" in ln for ln in lines),
                        f"无请求域线程落 [-]，实际: {lines}")

    def test_return_value_and_exception_passthrough(self):
        def fn(a, b=0):
            return a + b

        wrapped = spawn_with_request_id(fn)
        self.assertEqual(wrapped(1, b=2), 3)
        self.assertEqual(wrapped.__name__, "fn")

        def boom():
            raise ValueError("x")

        with self.assertRaises(ValueError):
            spawn_with_request_id(boom)()


class InnerHandlerTests(RequestContextTestBase):
    """§8.1 用例 5（内层路径）：HTTPException / RequestValidationError。"""

    def test_http_exception_4xx_shape_and_log(self):
        messages, _ = self.raw.run("GET", "/v1/models",
                                   headers={"X-Request-ID": "inner-401", "X-API-Key": "nope"})
        self.assertEqual(self.status(messages), 401)
        self.assertEqual(header_values(self.resp_headers(messages), "x-request-id"),
                         ["inner-401"])
        body = json.loads(self.resp_body(messages))
        self.assertIn("error", body)
        lines = self.lines_with("inner-401")
        self.assertTrue(any("/v1 exc" in ln for ln in lines),
                        f"HTTPException 日志行存在且 rid 由 Formatter 携带，实际: {self.cap.lines[-3:]}")
        messages2, _ = self.raw.run("GET", "/__no_such__", headers={"X-Request-ID": "inner-401"})
        body2 = json.loads(self.resp_body(messages2))
        self.assertIn("detail", body2)
        self.assertEqual(header_values(self.resp_headers(messages2), "x-request-id"),
                         ["inner-401"])

    def test_validation_error_422_shape_and_log(self):
        messages, _ = self.raw.run("POST", "/v1/chat/completions",
                                   headers={"X-Request-ID": "inner-422",
                                            "X-API-Key": API_KEY,
                                            "Content-Type": "application/json"},
                                   body=b'{"model": 123}')
        self.assertEqual(self.status(messages), 422)
        body = json.loads(self.resp_body(messages))
        self.assertIn("error", body)
        self.assertEqual(body["error"]["type"], "invalid_request_error")
        self.assertEqual(header_values(self.resp_headers(messages), "x-request-id"),
                         ["inner-422"])
        lines = self.lines_containing("validation failed")
        self.assertTrue(any("[inner-422]" in ln for ln in lines),
                        "校验日志行 rid 由 Formatter 自动携带")
        self.assertTrue(any("input" not in ln.split("validation failed", 1)[1]
                            for ln in lines), "校验日志不回显 input")

    def test_http_exception_5xx_logs_traceback(self):
        from fastapi import FastAPI, HTTPException

        probe = FastAPI()
        probe.add_middleware(RequestIdMiddleware)

        @probe.get("/v1/boom-http")
        async def boom():
            raise HTTPException(status_code=502, detail="upstream down")

        probe.add_exception_handler(HTTPException, muse_app._http_exc)
        raw = RawASGI(probe)
        messages, _ = raw.run("GET", "/v1/boom-http", headers={"X-Request-ID": "inner-502"})
        self.assertEqual(self.status(messages), 502)
        body = json.loads(self.resp_body(messages))
        self.assertEqual(body["error"]["type"], "server_error")
        lines = self.lines_with("inner-502")
        self.assertTrue(any("/v1 exc" in ln and "Traceback" in ln for ln in lines),
                        "5xx HTTPException 日志升 error 且含 traceback")


class FallbackHandlerTests(RequestContextTestBase):
    """§8.1 用例 5（Server 层路径 / B-3）：未捕获异常。"""

    def setUp(self):
        super().setUp()
        from fastapi import FastAPI

        self.probe = FastAPI()
        self.probe.add_middleware(RequestIdMiddleware)
        self.probe.add_exception_handler(Exception, muse_app._unhandled_exc)

        async def boom():
            raise RuntimeError("unhandled-for-test")

        self.probe.add_api_route("/v1/boom", boom, methods=["GET"])

    def test_unhandled_exception_500_with_header_and_explicit_rid(self):
        raw = RawASGI(self.probe)
        messages, _ = raw.run("GET", "/v1/boom", headers={"X-Request-ID": "fallback-1"})
        self.assertEqual(self.status(messages), 500)
        self.assertEqual(header_values(self.resp_headers(messages), "x-request-id"),
                         ["fallback-1"])
        body = json.loads(self.resp_body(messages))
        self.assertIn("error", body)
        self.assertEqual(body["error"]["type"], "server_error")
        self.assertEqual(body["error"]["code"], 500)
        lines = self.lines_containing("unhandled exc rid=fallback-1")
        self.assertTrue(lines, f"兜底日志应含显式 rid，实际: {self.cap.lines[-3:]}")
        self.assertTrue(any("[fallback-1]" not in ln and "rid=fallback-1" in ln
                            and "[-] muse2api: unhandled exc rid=fallback-1" in ln
                            for ln in lines), f"B-3 语义行形态不符，实际: {lines}")
        self.assertTrue(any("Traceback" in ln for ln in lines), "兜底日志含 traceback")

    def test_unhandled_exception_non_v1_detail_envelope(self):
        from fastapi import FastAPI

        probe = FastAPI()
        probe.add_middleware(RequestIdMiddleware)
        probe.add_exception_handler(Exception, muse_app._unhandled_exc)

        async def boom():
            raise RuntimeError("unhandled-non-v1")

        probe.add_api_route("/boom", boom, methods=["GET"])
        raw = RawASGI(probe)
        messages, _ = raw.run("GET", "/boom", headers={"X-Request-ID": "fallback-2"})
        self.assertEqual(self.status(messages), 500)
        body = json.loads(self.resp_body(messages))
        self.assertIn("detail", body)
        self.assertEqual(header_values(self.resp_headers(messages), "x-request-id"),
                         ["fallback-2"])

    def test_middleware_position_on_real_app_preflight(self):
        messages, error = self.raw.run("OPTIONS", "/v1/models", headers={
            "Origin": "http://example.com",
            "Access-Control-Request-Method": "GET",
        })
        self.assertIsNone(error)
        start, _ = self.start_message(messages)
        self.assertIsNotNone(start)
        values = header_values(start.get("headers", []), "x-request-id")
        self.assertEqual(len(values), 1, "真实 app preflight 必须带 X-Request-ID")


class PureProtocolIntegrationTests(RequestContextTestBase):
    """纯协议版专项：health/admin 响应头、异步任务对象与 rust_bridge/engine 透传。"""

    def test_healthz_readyz_admin_echo_request_id(self):
        messages, _ = self.raw.run("GET", "/healthz", headers={"X-Request-ID": "health-1"})
        self.assertEqual(self.status(messages), 200)
        self.assertEqual(header_values(self.resp_headers(messages), "x-request-id"), ["health-1"])

        messages, _ = self.raw.run("GET", "/readyz", headers={"X-Request-ID": "ready-1"})
        self.assertEqual(self.status(messages), 200)
        self.assertEqual(header_values(self.resp_headers(messages), "x-request-id"), ["ready-1"])

        messages, _ = self.raw.run(
            "GET", "/admin/status",
            headers={"X-Request-ID": "admin-1", "X-API-Key": ADMIN_KEY})
        self.assertEqual(self.status(messages), 200)
        self.assertEqual(header_values(self.resp_headers(messages), "x-request-id"), ["admin-1"])

    def test_async_image_and_video_task_carry_request_id(self):
        with mock.patch.object(muse_app, "_spawn_task_thread"):
            messages, _ = self.raw.run(
                "POST", "/v1/images/tasks",
                headers={"X-Request-ID": "img-task-1", "X-API-Key": API_KEY,
                         "Content-Type": "application/json"},
                body=b'{"prompt": "rid image task"}')
            self.assertEqual(self.status(messages), 202)
            body = json.loads(self.resp_body(messages))
            self.assertEqual(body.get("request_id"), "img-task-1")
            self.assertEqual(header_values(self.resp_headers(messages), "x-request-id"),
                             ["img-task-1"])
            task = muse_app.store.get_task(body["task_id"])
            self.assertIsNotNone(task)
            self.assertEqual(task.get("request_id"), "img-task-1")

            messages, _ = self.raw.run(
                "POST", "/v1/videos",
                headers={"X-Request-ID": "vid-task-1", "X-API-Key": API_KEY,
                         "Content-Type": "application/json"},
                body=b'{"prompt": "rid video task"}')
            self.assertEqual(self.status(messages), 200)
            body = json.loads(self.resp_body(messages))
            self.assertEqual(body.get("request_id"), "vid-task-1")
            self.assertEqual(header_values(self.resp_headers(messages), "x-request-id"),
                             ["vid-task-1"])
            task = muse_app.store.get_task(body["task_id"])
            self.assertIsNotNone(task)
            self.assertEqual(task.get("request_id"), "vid-task-1")

    def test_rust_bridge_propagates_request_id_header_and_payload(self):
        class FakeResp:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def raise_for_status(self):
                return None

            def iter_lines(self, decode_unicode=True):
                yield json.dumps({"type": "result", "result": {"filename": "x.png"}})

        class FakeSession:
            def __init__(self):
                self.calls = []

            def post(self, url, **kwargs):
                self.calls.append({"url": url, **kwargs})
                return FakeResp()

        fake = FakeSession()
        client = SimpleNamespace(
            engine=SimpleNamespace(cfg=SimpleNamespace(media_dir=HOME.name)),
            account_id="acc-1", proxy=None,
        )
        creds = {"vm_id": "vm-1", "token": "tok", "notary_token": ""}
        token = request_id_var.set("rust-rid-1")
        try:
            with mock.patch.object(rust_bridge, "_get_session", return_value=fake):
                res = rust_bridge.generate_via_rust(
                    client, creds, "hi", "image", 30, [])
        finally:
            request_id_var.reset(token)
        self.assertEqual(res, {"filename": "x.png"})
        self.assertEqual(len(fake.calls), 1)
        call = fake.calls[0]
        self.assertEqual(call["json"].get("request_id"), "rust-rid-1")
        self.assertEqual(call["headers"].get("X-Request-ID"), "rust-rid-1")

    def test_engine_outbound_log_carries_rid_and_drops_query(self):
        class DummyResp:
            status_code = 200

        dummy = DummyResp()

        def fake_get(url, **kwargs):
            return dummy

        token = request_id_var.set("outbound-rid-1")
        try:
            with mock.patch("requests.get", new=fake_get):
                resp = engine_mod._muse_http_request(
                    "GET", "https://muse.ai/api/session?secret=1",
                    headers={}, timeout=1)
        finally:
            request_id_var.reset(token)
        self.assertIs(resp, dummy)
        lines = self.lines_with("outbound-rid-1")
        self.assertTrue(any("outbound GET muse.ai/api/session -> HTTP 200" in ln for ln in lines),
                        f"出站日志应携带 rid 且只记 host+path，实际: {self.cap.lines[-3:]}")
        self.assertFalse(any("secret=1" in ln for ln in lines))


class FormatterTests(unittest.TestCase):
    def test_formatter_adds_dash_without_context(self):
        formatter = MuseRequestIdFormatter("%(levelname)s [%(request_id)s] %(message)s")
        record = logging.LogRecord("muse2api", logging.INFO, __file__, 1,
                                   "hello", None, None)
        self.assertIn("[-] hello", formatter.format(record))

    def test_formatter_uses_contextvar(self):
        token = request_id_var.set("fmt-rid")
        try:
            formatter = MuseRequestIdFormatter("%(levelname)s [%(request_id)s] %(message)s")
            record = logging.LogRecord("muse2api", logging.INFO, __file__, 1,
                                       "hello", None, None)
            self.assertIn("[fmt-rid] hello", formatter.format(record))
        finally:
            request_id_var.reset(token)


if __name__ == "__main__":
    unittest.main(verbosity=2)
