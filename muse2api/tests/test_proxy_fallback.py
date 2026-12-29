"""Proxy resolution fallback, worker error logging and pre-first-token stream errors."""
from __future__ import annotations

import asyncio
import json
import logging
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT))

if "muse2api.app" not in sys.modules:
    HOME = tempfile.TemporaryDirectory(prefix="muse-proxy-fallback-")
    os.environ.update(
        MUSE2API_HOME=HOME.name,
        MUSE2API_PROFILE_ROOT=HOME.name,
        MUSE2API_KEY="fallback-test-key",
        MUSE2API_AUTO_UPDATE="0",
    )

import pytest

from muse2api import app, proxy, rust_bridge  # noqa: E402
from muse2api.config import Config  # noqa: E402
from muse2api.store import Store  # noqa: E402


def _clear_proxy_env(monkeypatch):
    for key in proxy._PROXY_ENV_KEYS:
        monkeypatch.delenv(key, raising=False)


def _no_system_proxy(monkeypatch):
    monkeypatch.setattr(proxy, "_system_proxy_value", lambda: "")


def test_account_proxy_wins_strictly(monkeypatch):
    _clear_proxy_env(monkeypatch)
    monkeypatch.setenv("MUSE2API_PROXY", "http://env-proxy.example:8888")
    _no_system_proxy(monkeypatch)
    resolved, source = proxy.resolve_effective_proxy(
        {"server": "http://account.example:8080", "username": "u", "password": "p@ss"}
    )
    assert source == "account"
    assert resolved == {"server": "http://account.example:8080", "username": "u", "password": "p@ss"}


def test_env_precedence_and_credentials_are_parsed(monkeypatch):
    _clear_proxy_env(monkeypatch)
    _no_system_proxy(monkeypatch)
    monkeypatch.setenv("ALL_PROXY", "socks5://all.example:1080")
    monkeypatch.setenv("HTTP_PROXY", "http://user:secret@http.example:3128")
    monkeypatch.setenv("HTTPS_PROXY", "http://https.example:443")
    monkeypatch.setenv("MUSE2API_PROXY", "http://muse-proxy.example:7890")
    resolved, source = proxy.resolve_effective_proxy(None)
    assert source == "env"
    assert resolved == {"server": "http://muse-proxy.example:7890"}
    monkeypatch.delenv("MUSE2API_PROXY")
    resolved, _ = proxy.resolve_effective_proxy(None)
    assert resolved == {"server": "http://https.example:443"}
    monkeypatch.delenv("HTTPS_PROXY")
    resolved, _ = proxy.resolve_effective_proxy(None)
    assert resolved == {"server": "http://http.example:3128", "username": "user", "password": "secret"}
    monkeypatch.delenv("HTTP_PROXY")
    resolved, _ = proxy.resolve_effective_proxy(None)
    assert resolved == {"server": "socks5://all.example:1080"}


def test_system_proxy_fallback_and_direct(monkeypatch):
    _clear_proxy_env(monkeypatch)
    monkeypatch.setattr(proxy, "_system_proxy_value", lambda: "http://127.0.0.1:7890")
    resolved, source = proxy.resolve_effective_proxy(None)
    assert source == "system"
    assert resolved == {"server": "http://127.0.0.1:7890"}
    monkeypatch.setattr(proxy, "_system_proxy_value", lambda: "")
    resolved, source = proxy.resolve_effective_proxy(None)
    assert source == "direct" and resolved is None


def test_proxy_log_label_and_sanitizer_hide_credentials():
    label = proxy.proxy_log_label(
        {"server": "http://proxy.example:8080", "username": "fixture", "password": "secret-marker"},
        "account",
    )
    assert label == "proxy=account:http://proxy.example:8080"
    assert "fixture" not in label and "secret-marker" not in label
    cleaned = proxy.sanitize_proxy_text(
        "connect failed http://user:secret@proxy.example:8080 Bearer abc.def"
    )
    assert "secret" not in cleaned and "abc.def" not in cleaned
    assert "http://***@proxy.example:8080" in cleaned


def test_bind_account_proxy_uses_env_fallback_and_pins_snapshot(monkeypatch):
    _clear_proxy_env(monkeypatch)
    _no_system_proxy(monkeypatch)
    monkeypatch.setenv("HTTPS_PROXY", "http://127.0.0.1:7890")
    local_state = SimpleNamespace()
    monkeypatch.setattr(app.engine, "_ensure_local", lambda: local_state)
    app._bind_account_proxy({"id": "acc-1"})
    assert local_state.proxy_snapshot == {"server": "http://127.0.0.1:7890"}
    assert app._account_proxy({"id": "acc-1"}) == {"server": "http://127.0.0.1:7890"}
    assert app.engine._resolve_proxy("acc-1") == {"server": "http://127.0.0.1:7890"}
    app._clear_account_proxy()
    # engine without a snapshot also resolves the env fallback via proxy_resolver=None
    assert app.engine._resolve_proxy("acc-1") == {"server": "http://127.0.0.1:7890"}


def test_no_account_messages_distinguish_empty_pool_from_cooling(monkeypatch):
    tmp = tempfile.mkdtemp(prefix="muse-pool-msg-")
    cfg = Config(base_dir=tmp, db_path=os.path.join(tmp, "muse2api.db"), account_breaker=True)
    cfg.ensure_dirs()
    fresh = Store(cfg)
    monkeypatch.setattr(app, "store", fresh)
    assert app._pool_unavailable_message() == "No enabled accounts, import cookies first"

    a = fresh.add_account({"hatch_sess": "a"}, "a")
    b = fresh.add_account({"hatch_sess": "b"}, "b")
    fresh.mark(a["id"], True, "")
    fresh.mark(b["id"], True, "")
    fresh.record_failure(a["id"], "proxy down")
    fresh.record_failure(a["id"], "proxy down")
    fresh.record_failure(b["id"], "proxy down")
    fresh.record_failure(b["id"], "proxy down")
    assert fresh.pick_account(record_use=False) is None
    assert app._pool_unavailable_message() == "All accounts are temporarily busy or cooling down, retry later"


def _fake_worker_session(events: list[dict]):
    captured: dict = {}

    class _Resp:
        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def raise_for_status(self):
            return None

        def iter_lines(self, decode_unicode=True):
            for ev in events:
                yield json.dumps(ev)

    class _Session:
        def post(self, url, **kwargs):
            captured["json"] = kwargs.get("json")
            return _Resp()

    return _Session(), captured


def test_rust_bridge_passes_resolved_proxy_and_logs_worker_error(monkeypatch, caplog):
    _clear_proxy_env(monkeypatch)
    _no_system_proxy(monkeypatch)
    monkeypatch.setenv("MUSE2API_PROXY", "http://127.0.0.1:7890")
    session, captured = _fake_worker_session([
        {"type": "error", "error_kind": "proxy", "message": "proxy_err: HTTP CONNECT failed http://u:secret@host"},
    ])
    monkeypatch.setattr(rust_bridge, "_get_session", lambda: session)
    client = SimpleNamespace(
        engine=SimpleNamespace(cfg=SimpleNamespace(media_dir="/tmp"), _normalize_image=None),
        account_id="acc-1",
        proxy=None,
    )
    creds = {"vm_id": "vm", "token": "tok", "notary_token": ""}
    caplog.set_level(logging.WARNING, logger="muse2api.rust_worker")
    with pytest.raises(app.MuseProxyError):
        list(rust_bridge.chat_stream_via_rust(client, creds, "hello", 10.0, []))
    assert captured["json"]["proxy"] == {"server": "http://127.0.0.1:7890"}
    joined = "\n".join(record.getMessage() for record in caplog.records)
    assert "kind=proxy" in joined
    assert "HTTP CONNECT failed" in joined
    assert "secret" not in joined


async def _asgi_post(path: str, payload: dict, headers: dict[str, str] | None = None):
    body = json.dumps(payload).encode("utf-8")
    req_headers = [
        (b"content-type", b"application/json"),
        (b"content-length", str(len(body)).encode("ascii")),
    ]
    for k, v in (headers or {}).items():
        req_headers.append((k.lower().encode("ascii"), v.encode("utf-8")))
    scope = {
        "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1",
        "method": "POST", "scheme": "http", "path": path, "raw_path": path.encode("ascii"),
        "query_string": b"", "root_path": "", "client": ("127.0.0.1", 1),
        "server": ("127.0.0.1", 18610), "headers": req_headers,
    }
    sent, out = [False], {"status": 0, "body": b""}
    done = asyncio.Event()

    async def receive():
        if sent[0]:
            await done.wait()
            return {"type": "http.disconnect"}
        sent[0] = True
        return {"type": "http.request", "body": body, "more_body": False}

    async def send(msg):
        if msg["type"] == "http.response.start":
            out["status"] = msg["status"]
        elif msg["type"] == "http.response.body":
            out["body"] += msg.get("body", b"")
            if not msg.get("more_body", False):
                done.set()

    await app.app(scope, receive, send)
    return out


def _chat_payload(stream=True):
    return {
        "model": "muse-spark",
        "messages": [{"role": "user", "content": "hello"}],
        "stream": stream,
    }


def test_stream_pre_first_token_failure_returns_http_error(monkeypatch):
    monkeypatch.setattr(app.CFG, "api_key", "fallback-test-key")
    monkeypatch.setattr(app.CFG, "thread_cache_enabled", False)
    monkeypatch.setattr(app, "_pick_chat_account", lambda preferred_id=None: {"id": "a1", "cookies": {"hatch_sess": "x"}})

    def failing_stream(*args, **kwargs):
        raise app.MuseGenerationError("upstream connect refused")
        yield  # pragma: no cover

    monkeypatch.setattr(app, "safe_chat_stream", failing_stream)
    res = asyncio.run(_asgi_post(
        "/v1/chat/completions", _chat_payload(),
        {"authorization": "Bearer fallback-test-key"},
    ))
    assert res["status"] == 502
    assert "upstream connect refused" in res["body"].decode("utf-8")


def test_stream_success_after_prefetch(monkeypatch):
    monkeypatch.setattr(app.CFG, "api_key", "fallback-test-key")
    monkeypatch.setattr(app.CFG, "thread_cache_enabled", False)
    monkeypatch.setattr(app, "_pick_chat_account", lambda preferred_id=None: {"id": "a1", "cookies": {"hatch_sess": "x"}})

    def good_stream(*args, **kwargs):
        yield "你好"
        yield "世界"

    monkeypatch.setattr(app, "safe_chat_stream", good_stream)
    res = asyncio.run(_asgi_post(
        "/v1/chat/completions", _chat_payload(),
        {"authorization": "Bearer fallback-test-key"},
    ))
    text = res["body"].decode("utf-8")
    assert res["status"] == 200
    assert '"role": "assistant"' in text
    assert "你好" in text and "世界" in text and "data: [DONE]" in text


def test_stream_mid_stream_failure_keeps_sse_error_frame(monkeypatch):
    monkeypatch.setattr(app.CFG, "api_key", "fallback-test-key")
    monkeypatch.setattr(app.CFG, "thread_cache_enabled", False)
    monkeypatch.setattr(app, "_pick_chat_account", lambda preferred_id=None: {"id": "a1", "cookies": {"hatch_sess": "x"}})

    def partial_then_fail(*args, **kwargs):
        yield "部分内容"
        raise app.MuseGenerationError("mid-stream failure")

    monkeypatch.setattr(app, "safe_chat_stream", partial_then_fail)
    res = asyncio.run(_asgi_post(
        "/v1/chat/completions", _chat_payload(),
        {"authorization": "Bearer fallback-test-key"},
    ))
    text = res["body"].decode("utf-8")
    assert res["status"] == 200
    assert "部分" in text and "内容" in text
    assert "mid-stream failure" in text
    assert '"error"' in text
