"""EXP-84 P0-3.1：请求级 ID 承载（纯 ASGI 中间件 + contextvars + Formatter + 线程助手）。

设计依据：EXP-84 design.md v4 §3.1（G1 PASS，修正性升版待人类追认）与 api-contract.md C-4 / H-02（R-4）。

四件事，单文件承载、不碰既有模块结构：

1. ``request_id_var`` contextvar——常规路径与日志 Formatter 取用；
2. ``RequestIdMiddleware`` 纯 ASGI 中间件——
   - 仅处理 ``http`` scope（lifespan / websocket 直接透传）；
   - 入站 ID 防污（R-4）：trim → 剔除白名单外字符（``A-Za-z0-9._-``）→ 截断 128
     → 空则自生成 ``uuid4().hex``；
   - set contextvar 的同时写请求态 ``scope["state"]["request_id"]``（请求域双载体：
     contextvar 供 Formatter 与常规路径；请求态供最外层兜底 handler——未捕获异常
     冒泡穿过本中间件时 ``finally`` 先 reset contextvar，请求态生命周期不受影响，
     见 design §3.2.3 / B-3）；
   - ``send_wrapper`` 只拦 ``http.response.start``，向响应头 append ``X-Request-ID``
     （append 前查重、已存在不重复追加），其余消息（含 SSE 全部分片）原样透传；
     不包裹 receive、不缓冲/不改写响应体、不迭代下游——对 SSE 零干扰；
   - 注册位次（B-2，design v4 / ``app.py`` 实跑纪律口径）：本仓现行 starlette 1.x
     ``add_middleware`` 为 ``insert(0)``——**后添加者居外层**，故注册行置于
     ``app.add_middleware(CORSMiddleware, ...)`` **之后**（实现自证：preflight
     OPTIONS 实跑带头，tests/test_request_context.py 用例 6 即位次证据）；与
     design v3 原文「先添加者居外层、注册于 CORS 之前」的版本前提相反，按
     「机制类断言以实跑为准」纪律执行并已回写 design v4。若回滚旧版 Starlette
     （append 语义）须同步把注册行调回 CORS 之前。CORS 层自身响应（preflight
     OPTIONS、CORS 拒绝）流经同一 send_wrapper 同样带头。
3. ``MuseRequestIdFormatter``——logging.Formatter 子类，``format()`` 内注入
   ``record.request_id``（无请求上下文落 ``-``）后交 ``super().format()``。
4. ``spawn_with_request_id(fn)``——裸 ``threading.Thread`` 派生助手：contextvars
   不跨裸线程传播（``asyncio.to_thread`` 自动拷贝上下文、无需处理），包装线程
   入口函数在线程内显式 set 后执行原函数。
"""

from __future__ import annotations

import contextvars
import logging
import re
import uuid

__all__ = [
    "RequestIdMiddleware",
    "MuseRequestIdFormatter",
    "request_id_var",
    "sanitize_request_id",
    "spawn_with_request_id",
]

request_id_var: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="")

_REQUEST_ID_HEADER = b"x-request-id"
_RESPONSE_HEADER = b"x-request-id"
# R-4 白名单：A-Za-z0-9._-（覆盖 uuid4、fe_/req_/task_/chatcmpl- 等既有前缀形态）
_REQUEST_ID_ALLOWED = re.compile(r"[^A-Za-z0-9._-]")
_REQUEST_ID_MAX_LENGTH = 128


def sanitize_request_id(raw: object) -> str:
    """入站 ID 防污（契约精化 R-4 五步，组合顺序固定）：trim → 剔除白名单外
    字符 → 截断 128 → 空则自生成。任何非法入参不透传原样。"""

    if isinstance(raw, (bytes, bytearray)):
        text = bytes(raw).decode("utf-8", "ignore")
    else:
        text = str(raw or "")
    text = text.strip()
    cleaned = _REQUEST_ID_ALLOWED.sub("", text)
    if len(cleaned) > _REQUEST_ID_MAX_LENGTH:
        cleaned = cleaned[:_REQUEST_ID_MAX_LENGTH]
    return cleaned if cleaned else uuid.uuid4().hex


def _read_inbound_request_id(scope: dict) -> str:
    headers = scope.get("headers") or []
    for name, value in headers:
        try:
            if bytes(name).lower() == _REQUEST_ID_HEADER:
                return sanitize_request_id(value)
        except (AttributeError, TypeError, ValueError):
            continue
    return sanitize_request_id("")


class RequestIdMiddleware:
    """纯 ASGI 中间件：解析/生成请求级 ID，响应头回写，SSE 透明。"""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        rid = _read_inbound_request_id(scope)
        token = request_id_var.set(rid)
        # 请求域双载体之请求态：兜底 handler（最外层 ServerErrorMiddleware）
        # 执行时 contextvar 已被下方 finally reset，从请求态取 rid（B-3）。
        state = scope.setdefault("state", {})
        state["request_id"] = rid

        async def send_wrapper(message):
            if message.get("type") == "http.response.start":
                headers = message.setdefault("headers", [])
                # append 前查重（纯防御：基线无此头，防未来叠加中间件重复注入）
                duplicated = False
                for name, _value in headers:
                    try:
                        if bytes(name).lower() == _RESPONSE_HEADER:
                            duplicated = True
                            break
                    except (AttributeError, TypeError, ValueError):
                        continue
                if not duplicated:
                    headers.append((_RESPONSE_HEADER, rid.encode("ascii")))
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            request_id_var.reset(token)


class MuseRequestIdFormatter(logging.Formatter):
    """在既定格式串基础上注入 ``%(request_id)s``：无请求上下文落 ``-``。"""

    def format(self, record: logging.LogRecord) -> str:
        record.request_id = request_id_var.get() or "-"
        return super().format(record)


def spawn_with_request_id(fn):
    """裸线程派生助手：线程入口在线程内显式 set 当前 rid 后执行原函数。

    供 ``threading.Thread(target=spawn_with_request_id(worker), ...)`` 使用；
    ``asyncio.to_thread`` 自动拷贝上下文、全部现有调用点无需处理。
    """

    rid = request_id_var.get()

    def _wrapped(*args, **kwargs):
        token = request_id_var.set(rid)
        try:
            return fn(*args, **kwargs)
        finally:
            request_id_var.reset(token)

    # 保留原函数元信息，便于调试与既有 name/fmt 引用不受影响
    _wrapped.__name__ = getattr(fn, "__name__", "_wrapped")
    _wrapped.__doc__ = getattr(fn, "__doc__", None)
    return _wrapped
