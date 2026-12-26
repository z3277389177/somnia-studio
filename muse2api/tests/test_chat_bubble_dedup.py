"""S2-3: assistant bubble identity, duplicate suppression and leaf-only DOM selection."""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
spec = importlib.util.spec_from_file_location("bubble_engine", ROOT / "engine.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def run_turn(polls, timeout=30):
    eng = mod.MuseEngine(SimpleNamespace(profile_dir=tempfile.gettempdir(), chat_timeout=timeout))
    it = iter(polls)
    last = polls[-1]
    eng._poll_chat = lambda: next(it, last)
    eng._send = lambda prompt: None
    with patch.object(mod.time, "sleep", lambda _: None):
        return "".join(eng._chat_stream_turn("hi", timeout, None))


def bubble(bid, text):
    return {"id": bid, "text": text}


def test_bubble_switch_same_content_is_not_duplicated():
    text = "这是完整回复内容，确认不会重复输出。"
    polls = [
        (0, "", False, []),
        (1, text, False, [bubble("b1", text)]),
        (1, text, False, [bubble("b1", text)]),
        (2, text, False, [bubble("b1", text), bubble("b2", text)]),
        (2, text, False, [bubble("b1", text), bubble("b2", text)]),
    ]
    out = run_turn(polls)
    assert out == text, out
    print("PASS: switching to an identical new bubble does not re-emit the reply")


def test_bubble_switch_new_content_emits_once():
    first, second = "第一段回复内容。", "第二段回复内容。"
    polls = [
        (0, "", False, []),
        (1, first, False, [bubble("b1", first)]),
        (1, first, False, [bubble("b1", first)]),
        (2, second, False, [bubble("b1", first), bubble("b2", second)]),
        (2, second, False, [bubble("b1", first), bubble("b2", second)]),
    ]
    out = run_turn(polls)
    assert out == first + second, out
    print("PASS: a genuinely new bubble is emitted once")


def test_bubble_text_fallback_does_not_reemit():
    full = "完整的回复内容在这里"
    fallback = "完整的回复"
    polls = [
        (0, "", False, []),
        (1, full, False, [bubble("b1", full)]),
        (1, full, False, [bubble("b1", full)]),
        (1, fallback, False, [bubble("b1", fallback)]),
        (1, fallback, False, [bubble("b1", fallback)]),
    ]
    out = run_turn(polls)
    assert out == full, out
    print("PASS: same-bubble text fallback aligns state without re-emitting")


def test_group_container_returns_leaf_bubbles():
    expr = mod.MuseEngine._POLL_CHAT_JS
    script = """
const expr = %s;
function El(cls, text, children) {
  this.className = cls || '';
  this.innerText = text || '';
  this.children = children || [];
  this._attrs = {};
  this.children.forEach(c => c.parentElement = this);
}
El.prototype.getAttribute = function(k) { return this._attrs[k] || null; };
El.prototype.setAttribute = function(k, v) { this._attrs[k] = String(v); };
El.prototype.querySelectorAll = function(sel) {
  const out = [];
  const walk = (el) => {
    for (const c of el.children) {
      if ((c.className || '').indexOf('hatch-chat-groupable-bubble') !== -1) out.push(c);
      walk(c);
    }
  };
  walk(this);
  return out;
};
const a = new El('hatch-chat-groupable-bubble', '第一段');
const b = new El('hatch-chat-groupable-bubble', '第二段');
const container = new El('hatch-chat-groupable-bubble hatch-agent-bubble-bg', '第一段\\n第二段', [a, b]);
const scope = { querySelectorAll: () => [container, a, b] };
const document = {
  body: scope,
  querySelector: (sel) => sel.indexOf('main') === 0 ? scope : null,
  querySelectorAll: () => [],
};
const window = {};
const poll = () => eval(expr);
const first = JSON.parse(poll());
const second = JSON.parse(poll());
console.log(JSON.stringify({first, second}));
""" % json.dumps(expr)
    data = json.loads(subprocess.check_output(["node", "-e", script], text=True))
    first, second = data["first"], data["second"]
    assert [x["text"] for x in first["bubbles"]] == ["第一段", "第二段"], first
    assert first["txt"] == "第二段"
    assert [x["id"] for x in first["bubbles"]] == [x["id"] for x in second["bubbles"]], data
    print("PASS: group container yields leaf bubbles with stable data-m2a-id")


if __name__ == "__main__":
    test_bubble_switch_same_content_is_not_duplicated()
    test_bubble_switch_new_content_emits_once()
    test_bubble_text_fallback_does_not_reemit()
    test_group_container_returns_leaf_bubbles()
