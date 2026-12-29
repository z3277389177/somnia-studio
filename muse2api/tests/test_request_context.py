"""EXP-84 P0-3.1/3.2 请求级 ID 与异常可见性测试。

Run: python tests/test_request_context.py
设计依据：EXP-84 design.md v3 §8.1 用例清单 1~6（G1 PASS）+ api-contract.md
v1 C-4 / H-02（R-4）。覆盖：
1. ID 生成与复用（入站回显 / 缺席自生成，响应头 + 日志双面）；
2. 入参防污（R-4 五步：trim / 剔除白名单外 / 截断 128 / 全非法自生成 / 组合顺序）；
3. SSE 透明性（分片逐字节透传、start 恰一次带头、流中途异常 finally reset 无泄漏）；
4. 线程助手（裸 Thread 内日志行携带请求 rid）；
5. 异常 handler 双路径（内层 Formatter 携带 / Server 层请求态显式 rid + 500 带头）；
6. 中间件位次 B-2（CORS preflight OPTIONS 带头——RequestIdMiddleware 居外层的直接证据）。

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
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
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

import app as muse_app  # noqa: E402
from request_context import (  # noqa: E402
    MuseRequestIdFormatter,
    RequestIdMiddleware,
    request_id_var,
    sanitize_request_id,
    spawn_with_request_id,
)

RID_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
API_KEY = "test-m2a-generation-key"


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

    def body_chunks(self, messages):
        return [m.get("body", b"") for m in messages
                if m.get("type") == "http.response.body"]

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
        # 日志行携带 [abc-test-1]（Formatter 注入）——用真实落日志的路径验证：
        # 错误 API-Key → auth 抛 fastapi.HTTPException(401) → _http_exc 落 warning。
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
        self.assertRegex(values[0], RID_RE)  # 缺席入站头 → 自生成且回显
        self.assertTrue(self.lines_with(values[0]),
                        f"日志行携带自生成 rid，实际: {self.cap.lines[-3:]}")

    def test_contextvar_reset_after_request(self):
        self.raw.run("GET", "/v1/models",
                     headers={"X-Request-ID": "reset-check", "X-API-Key": API_KEY})
        self.assertEqual(request_id_var.get(), "", "finally reset 后 contextvar 不残留")


class SanitizeRequestIdTests(unittest.TestCase):
    """§8.1 用例 2：入参防污（契约精化 R-4 五步）。"""

    def test_trim(self):
        self.assertEqual(sanitize_request_id("  abc-123  "), "abc-123")

    def test_illegal_chars_removed(self):
        self.assertEqual(sanitize_request_id("ab<script>cd"), "abscriptcd")
        # 既有前缀形态全覆盖
        self.assertEqual(sanitize_request_id("fe_0d3f.9z-Q"), "fe_0d3f.9z-Q")
        self.assertEqual(sanitize_request_id("chatcmpl-XYZ_1"), "chatcmpl-XYZ_1")

    def test_truncate_128(self):
        out = sanitize_request_id("c" * 200)
        self.assertEqual(out, "c" * 128)
        self.assertLessEqual(len(out), 128)

    def test_all_illegal_self_generated(self):
        out = sanitize_request_id("<<<>>>###")
        self.assertRegex(out, r"^[0-9a-f]{32}$")  # uuid4().hex

    def test_empty_self_generated(self):
        out = sanitize_request_id("")
        self.assertRegex(out, r"^[0-9a-f]{32}$")

    def test_combined_order_strip_before_truncate(self):
        # IC-035 口径：先剔除后截断——"ab<>"+c*130 → 剔除得 138 字符 → 截 128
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

        # 与 app.py 同位次：现行 Starlette user_middleware.insert(0)——后添加者居
        # 外层，故 RequestIdMiddleware 在 CORS 之后注册（居外层），与 app.py 一致。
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
        # ① 分片逐字节透传：顺序与内容不变、无缓冲合并（过滤 Starlette 收尾空 body 消息）
        bodies = [m.get("body", b"") for m in messages
                  if m.get("type") == "http.response.body"]
        self.assertEqual([b for b in bodies if b], chunks)
        # ② http.response.start 恰一次且带 X-Request-ID
        starts = [m for m in messages if m.get("type") == "http.response.start"]
        self.assertEqual(len(starts), 1)
        self.assertEqual(header_values(starts[0].get("headers", []), "x-request-id"),
                         ["sse-rid-1"])
        # ③ start 先于全部 body 分片
        types = [m.get("type") for m in messages]
        self.assertLess(types.index("http.response.start"),
                        min(i for i, t in enumerate(types) if t == "http.response.body"))

    def test_mid_stream_error_does_not_affect_sent_chunks_and_no_var_leak(self):
        chunks = [b"chunk-1\n", b"chunk-2\n"]
        raw = RawASGI(self.build_stack_app(chunks, fail_after=2))
        messages, error = raw.run("GET", "/sse", headers={"X-Request-ID": "sse-mid-1"})
        # 现行 Starlette 的 StreamingResponse 在任务组内收束生成器异常，
        # 是否穿透 app 边界属版本行为；设计目标为本断言的两条：
        if error is not None:
            self.assertIsInstance(error, RuntimeError)
        # 前序已发分片原样在场（过滤收尾空 body 消息）
        bodies = [m.get("body", b"") for m in messages
                  if m.get("type") == "http.response.body"]
        self.assertEqual([b for b in bodies if b], chunks)
        # finally reset 无泄漏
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
        self.assertRegex(values[0], RID_RE)  # 缺席入站头 → 自生成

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
        self.assertTrue(any("[[-]] muse2api: thread no-context probe".replace("[[-]]", "[-]")
                            in ln for ln in lines),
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
    """§8.1 用例 5（内层路径）：HTTPException / RequestValidationError——
    内层 ExceptionMiddleware 调用，contextvar 未 reset：rid 由 Formatter 自动携带、
    响应头由中间件回写、响应体形态不变。"""

    def test_http_exception_4xx_shape_and_log(self):
        # fastapi.HTTPException（auth 401）由 _http_exc 处理：内层 ExceptionMiddleware
        # 路径——contextvar 未 reset，rid 由 Formatter 自动携带、响应头由 send_wrapper 回写。
        messages, _ = self.raw.run("GET", "/v1/models",
                                   headers={"X-Request-ID": "inner-401", "X-API-Key": "nope"})
        self.assertEqual(self.status(messages), 401)
        self.assertEqual(header_values(self.resp_headers(messages), "x-request-id"),
                         ["inner-401"])
        body = json.loads(self.resp_body(messages))
        self.assertIn("error", body)  # /v1/ 信封形态不变
        lines = self.lines_with("inner-401")
        self.assertTrue(any("/v1 exc" in ln for ln in lines),
                        f"HTTPException 日志行存在且 rid 由 Formatter 携带，实际: {self.cap.lines[-3:]}")
        # 非 /v1/ 路径的 starlette.HTTPException（未知路径 404）走 FastAPI 默认 handler
        messages2, _ = self.raw.run("GET", "/__no_such__", headers={"X-Request-ID": "inner-401"})
        body2 = json.loads(self.resp_body(messages2))
        self.assertIn("detail", body2)  # detail 形态不变
        self.assertEqual(header_values(self.resp_headers(messages2), "x-request-id"),
                         ["inner-401"])  # 响应头由中间件回写，与 handler 无关

    def test_validation_error_422_shape_and_log(self):
        messages, _ = self.raw.run("POST", "/v1/chat/completions",
                                   headers={"X-Request-ID": "inner-422",
                                            "X-API-Key": API_KEY,
                                            "Content-Type": "application/json"},
                                   body=b'{"model": 123}')
        self.assertEqual(self.status(messages), 422)
        body = json.loads(self.resp_body(messages))
        self.assertIn("error", body)  # /v1/ 信封形态不变
        self.assertEqual(body["error"]["type"], "invalid_request_error")
        self.assertEqual(header_values(self.resp_headers(messages), "x-request-id"),
                         ["inner-422"])
        lines = self.lines_containing("validation failed")
        self.assertTrue(any(f"[inner-422]" in ln for ln in lines),
                        "校验日志行 rid 由 Formatter 自动携带")
        # 脱敏：错误摘要不回显 input/ctx
        self.assertTrue(any("input" not in ln.split("validation failed", 1)[1]
                            for ln in lines), "校验日志不回显 input")

    def test_http_exception_5xx_logs_traceback(self):
        # 触发一条 5xx HTTPException：管理面未带管理 Key → AdminAuthError？
        # AdminAuthError 未必是 HTTPException——直接用路由 404 + 恒真路径不易造 5xx。
        # 改用最小 FastAPI 副本验证「5xx 升级 log.error + exc_info」分支逻辑。
        from fastapi import FastAPI, HTTPException

        probe = FastAPI()
        probe.add_middleware(RequestIdMiddleware)

        @probe.get("/v1/boom-http")
        async def boom():
            raise HTTPException(status_code=502, detail="upstream down")

        handler = muse_app._http_exc
        probe.add_exception_handler(HTTPException, handler)
        raw = RawASGI(probe)
        messages, _ = raw.run("GET", "/v1/boom-http", headers={"X-Request-ID": "inner-502"})
        self.assertEqual(self.status(messages), 502)
        body = json.loads(self.resp_body(messages))
        self.assertEqual(body["error"]["type"], "server_error")  # _err_type 信封不变
        lines = self.lines_with("inner-502")
        self.assertTrue(any("/v1 exc" in ln and "Traceback" in ln for ln in lines),
                        "5xx HTTPException 日志升 error 且含 traceback")


class FallbackHandlerTests(RequestContextTestBase):
    """§8.1 用例 5（Server 层路径 / B-3）：未捕获异常——contextvar 已 reset，
    rid 由请求态显式携带；500 响应显式带头（不流经 send_wrapper）。"""

    def setUp(self):
        super().setUp()
        from fastapi import FastAPI

        self.probe = FastAPI()
        self.probe.add_middleware(RequestIdMiddleware)
        # 复用真实 app 的兜底 handler（注册于最外层 ServerErrorMiddleware）
        self.probe.add_exception_handler(Exception, muse_app._unhandled_exc)

        async def boom():
            raise RuntimeError("unhandled-for-test")

        self.probe.add_api_route("/v1/boom", boom, methods=["GET"])

    def test_unhandled_exception_500_with_header_and_explicit_rid(self):
        raw = RawASGI(self.probe)
        messages, _ = raw.run("GET", "/v1/boom", headers={"X-Request-ID": "fallback-1"})
        self.assertEqual(self.status(messages), 500)
        # ① 500 响应带头：ServerError 层响应不流经 send_wrapper，此头来自
        #    兜底 handler 显式 append（三来源之③的直接证据）
        self.assertEqual(header_values(self.resp_headers(messages), "x-request-id"),
                         ["fallback-1"])
        # ② 响应体为 _err_type 信封
        body = json.loads(self.resp_body(messages))
        self.assertIn("error", body)
        self.assertEqual(body["error"]["type"], "server_error")
        self.assertEqual(body["error"]["code"], 500)
        # ③ 日志行存在且消息文本含显式 rid（此场景 Formatter 已落 -，rid 来自请求态）
        lines = self.lines_containing("unhandled exc rid=fallback-1")
        self.assertTrue(lines, f"兜底日志应含显式 rid，实际: {self.cap.lines[-3:]}")
        # B-3 语义直接证据：该行 rid 段落 [-]（contextvar 已 reset），显式 rid 仅在消息文本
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
        """真实 app 的位次证据：preflight OPTIONS 带头（B-2 自洽性，真实 CORS 配置）。"""
        messages, error = self.raw.run("OPTIONS", "/v1/models", headers={
            "Origin": "http://example.com",
            "Access-Control-Request-Method": "GET",
        })
        self.assertIsNone(error)
        start, _ = self.start_message(messages)
        self.assertIsNotNone(start)
        values = header_values(start.get("headers", []), "x-request-id")
        self.assertEqual(len(values), 1, "真实 app preflight 必须带 X-Request-ID")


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
