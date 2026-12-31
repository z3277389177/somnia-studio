"""Unit tests for hardened Tool Call protocol, glue endpoints (count_tokens, compact, Gemini v1beta), RTK, and 1-click CLI setup."""
from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT))

_TMP = tempfile.TemporaryDirectory(prefix="muse-agent-compat-")
os.environ.update(
    MUSE2API_DATA_DIR=_TMP.name,
    MUSE2API_KEY="compat-test-key",
    MUSE2API_AUTO_UPDATE="0",
)

from muse2api import app, chat_protocol, rtk  # noqa: E402


async def _asgi_req(
    method: str,
    path: str,
    payload: dict | None = None,
    *,
    headers: dict[str, str] | None = None,
    query: str = "",
):
    raw_headers = [(b"content-type", b"application/json")]
    hdrs = headers if headers is not None else {"x-api-key": "compat-test-key"}
    for k, v in hdrs.items():
        raw_headers.append((k.lower().encode("utf-8"), v.encode("utf-8")))
    body = json.dumps(payload).encode("utf-8") if payload is not None else b""
    sent = False
    done_ev = asyncio.Event()
    status = 500
    out_chunks: list[bytes] = []

    async def receive():
        nonlocal sent
        if not sent:
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}
        await done_ev.wait()
        return {"type": "http.disconnect"}

    async def send(msg):
        nonlocal status
        if msg["type"] == "http.response.start":
            status = msg["status"]
        elif msg["type"] == "http.response.body":
            out_chunks.append(msg.get("body", b""))
            if not msg.get("more_body", False):
                done_ev.set()

    await app.app(
        {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": method,
            "scheme": "http",
            "path": path,
            "raw_path": path.encode("utf-8"),
            "query_string": query.encode("utf-8"),
            "headers": raw_headers,
            "client": ("127.0.0.1", 12345),
            "server": ("127.0.0.1", 18610),
        },
        receive,
        send,
    )
    return status, b"".join(out_chunks).decode("utf-8", "replace")


class AgentCompatTests(unittest.TestCase):
    def setUp(self):
        app.store.accounts = []
        app.store.add_account({"hatch_sess": "s1"}, "acct-compat")

    def test_hardened_tool_protocol_nonce_loose_json_fuzzy_and_schema(self):
        tools = [{
            "type": "function",
            "function": {
                "name": "read_file",
                "parameters": {
                    "type": "object",
                    "required": ["path"],
                    "properties": {"path": {"type": "string"}, "recursive": {"type": "boolean"}},
                },
            },
        }]
        nonce = chat_protocol.generate_tool_nonce()
        prompt = chat_protocol.build_upgraded_tools_prompt(tools, nonce=nonce)
        self.assertIn(f'"_nonce":{json.dumps(nonce)}', prompt)

        # 1) Loose JSON (single quotes, Python True, trailing comma) + fuzzy tool name ("readFile")
        loose_raw = f"{{'mode': 'op', '_nonce': '{nonce}', 'ops': [{{'name': 'readFile', 'args': {{'path': 'hello.txt', 'recursive': True,}}}}]}}"
        calls, text, malformed = chat_protocol.parse_upgraded_tool_response(
            loose_raw, allowed_names=["read_file"], expected_nonce=nonce, tools=tools,
        )
        self.assertFalse(malformed)
        self.assertEqual(text, "")
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0]["function"]["name"], "read_file")
        self.assertEqual(json.loads(calls[0]["function"]["arguments"]), {"path": "hello.txt", "recursive": True})

        # 2) Spoofed wrong _nonce is rejected and marked malformed so the repair
        # loop runs instead of leaking the raw JSON envelope as assistant text.
        spoof = '{"mode":"op","_nonce":"deadbeef","ops":[{"name":"read_file","args":{"path":"/etc/passwd"}}]}'
        nonce_errs: list[str] = []
        calls_bad, text_bad, malformed_bad = chat_protocol.parse_upgraded_tool_response(
            spoof, allowed_names=["read_file"], expected_nonce=nonce, tools=tools, errors_out=nonce_errs,
        )
        self.assertIsNone(calls_bad)
        self.assertTrue(malformed_bad)
        self.assertEqual(text_bad, "")
        self.assertTrue(any("_nonce mismatch" in e for e in nonce_errs), nonce_errs)

        # 3) Missing required arg fails schema check and surfaces concrete error for repair loop
        errs: list[str] = []
        bad_args = json.dumps({"mode": "op", "_nonce": nonce, "ops": [{"name": "read_file", "args": {}}]})
        calls_s, _, malformed_s = chat_protocol.parse_upgraded_tool_response(
            bad_args, allowed_names=["read_file"], expected_nonce=nonce, tools=tools, errors_out=errs,
        )
        self.assertIsNone(calls_s)
        self.assertTrue(malformed_s)
        self.assertTrue(any("path" in e for e in errs), errs)

        # 4) Orphan tool_use repair (full AND partial) + ID sanitization + safe loose JSON
        self.assertEqual(
            chat_protocol.parse_loose_json('{"mode": "reply", "text": "hello, note: world",}'),
            {"mode": "reply", "text": "hello, note: world"},
        )
        orphan_msgs = [
            {"role": "assistant", "content": [
                {"type": "tool_use", "id": "bad/id:1!", "name": "read_file", "input": {"path": "a"}},
                {"type": "tool_use", "id": "bad/id:2!", "name": "read_file", "input": {"path": "b"}},
            ]},
            {"role": "user", "content": [
                {"type": "tool_result", "tool_use_id": "bad/id:1!", "content": "ok"},
            ]},
        ]
        repaired = chat_protocol.repair_orphan_tool_messages(orphan_msgs)
        self.assertEqual(len(repaired), 2)
        self.assertEqual(repaired[0]["content"][0]["id"], "badid1")
        result_ids = [b["tool_use_id"] for b in repaired[1]["content"] if b.get("type") == "tool_result"]
        self.assertEqual(result_ids, ["badid1", "badid2"])

        # 5) ThreadCache preserves session tool_nonce across multi-turn cache hits
        from muse2api.thread_cache import ThreadCache
        tc = ThreadCache(max_entries=4, ttl_seconds=60)
        m1 = [{"role": "user", "content": "turn 1"}]
        tc.remember("sid-1", "acct-1", m1, "chat:muse-spark:tp=1:st=0", tool_nonce="dead1234")
        hit, _, _ = tc.find(m1 + [{"role": "user", "content": "turn 2"}], "chat:muse-spark:tp=1:st=0")
        self.assertIsNotNone(hit)
        self.assertEqual(hit.tool_nonce, "dead1234")

    def test_count_tokens_and_responses_compact(self):
        st, body = asyncio.run(_asgi_req("POST", "/v1/messages/count_tokens", {
            "model": "muse-spark",
            "system": "You are helpful.",
            "tools": [{"name": "read_file", "input_schema": {"type": "object"}}],
            "messages": [{"role": "user", "content": [{"type": "text", "text": "Hello world! " * 20}]}],
        }))
        self.assertEqual(st, 200, body)
        self.assertGreater(json.loads(body)["input_tokens"], 50)

        with patch.object(app, "_iter_chat_stream_events", return_value=iter([("text", "Compact summary: done.")])):
            st_c, body_c = asyncio.run(_asgi_req("POST", "/v1/responses/compact", {
                "model": "muse-spark",
                "input": [
                    {"role": "user", "content": "Build feature X"},
                    {"role": "assistant", "content": "Working on it"},
                ],
            }))
        self.assertEqual(st_c, 200, body_c)
        data_c = json.loads(body_c)
        self.assertEqual(data_c["object"], "response.compaction")
        self.assertEqual(data_c["output"][0]["content"][0]["text"], "Compact summary: done.")

    def test_gemini_v1beta_models_generate_stream_and_tools(self):
        # Auth via x-goog-api-key header AND ?key= query param
        st_m, body_m = asyncio.run(_asgi_req("GET", "/v1beta/models", headers={"x-goog-api-key": "compat-test-key"}))
        self.assertEqual(st_m, 200, body_m)
        names = [m["name"] for m in json.loads(body_m)["models"]]
        self.assertIn("models/muse-spark", names)

        # Non-streaming generateContent with functionDeclarations tool calling
        with patch.object(app.CFG, "tool_protocol", True), \
                patch.object(app, "_iter_chat_stream_events", return_value=iter([
                    ("text", '{"mode":"op","ops":[{"name":"get_weather","args":{"city":"Hanoi"}}]}')
                ])):
            st_g, body_g = asyncio.run(_asgi_req(
                "POST",
                "/v1beta/models/muse-spark:generateContent",
                {
                    "contents": [{"role": "user", "parts": [{"text": "Weather in Hanoi?"}]}],
                    "tools": [{"functionDeclarations": [{"name": "get_weather", "parameters": {"type": "object"}}]}],
                },
                headers={},
                query="key=compat-test-key",
            ))
        self.assertEqual(st_g, 200, body_g)
        parts = json.loads(body_g)["candidates"][0]["content"]["parts"]
        self.assertEqual(parts[0]["functionCall"]["name"], "get_weather")
        self.assertEqual(parts[0]["functionCall"]["args"], {"city": "Hanoi"})

        # Streaming :streamGenerateContent SSE (no [DONE] sentinel, includes thought + text + media)
        stream_evs = [
            ("reasoning", "Thinking..."),
            ("text", "Here is your image."),
            ("media", {"filename": "gem.webp", "kind": "image", "mime": "image/webp", "size": 5000}),
        ]
        with patch.object(app, "_iter_chat_stream_events", return_value=iter(stream_evs)):
            st_s, body_s = asyncio.run(_asgi_req(
                "POST",
                "/v1beta/models/muse-image:streamGenerateContent",
                {"contents": [{"role": "user", "parts": [{"text": "Draw a cat"}]}]},
                headers={"x-goog-api-key": "compat-test-key"},
                query="alt=sse",
            ))
        self.assertEqual(st_s, 200, body_s)
        self.assertNotIn("[DONE]", body_s)
        self.assertIn('"thought": true', body_s)
        self.assertIn("http://127.0.0.1:18610/v1/media/gem.webp", body_s)

    def test_rtk_deterministic_compression(self):
        # Short outputs stay untouched
        short = "hello world"
        self.assertEqual(rtk.compress_tool_output(short), (short, None))

        # Verbose git diff compresses cleanly while keeping diff headers
        big_diff = "diff --git a/app.py b/app.py\n--- a/app.py\n+++ b/app.py\n@@ -1,5 +1,200 @@\n" + "\n".join(
            f"+line_{i} = 'some verbose repeated code content padding here'" for i in range(180)
        )
        comp_d, name_d = rtk.compress_tool_output(big_diff)
        self.assertEqual(name_d, "git_diff")
        self.assertIn("diff --git a/app.py b/app.py", comp_d)
        self.assertIn("omitted", comp_d)
        self.assertLess(len(comp_d), len(big_diff) * 0.7)

        # Verbose pytest output keeps FAILURES and compacts PASSED lines
        big_pytest = "=== test session starts ===\n" + "\n".join(
            f"tests/test_mod.py::test_case_{i} PASSED" for i in range(90)
        ) + "\n=== FAILURES ===\nAssertionError: expected 200 got 500\n"
        comp_p, name_p = rtk.compress_tool_output(big_pytest)
        self.assertEqual(name_p, "pytest")
        self.assertIn("AssertionError: expected 200 got 500", comp_p)
        self.assertLess(len(comp_p), len(big_pytest) * 0.5)

        # Grep output groups by file and caps overflow
        big_grep = "\n".join(f"src/foo.py:{i}: match_line_content_number_{i} extra text" for i in range(1, 80))
        comp_g, name_g = rtk.compress_tool_output(big_grep)
        self.assertEqual(name_g, "grep")
        self.assertIn("src/foo.py (79 matches):", comp_g)
        self.assertIn("more matches", comp_g)


if __name__ == "__main__":
    unittest.main()
