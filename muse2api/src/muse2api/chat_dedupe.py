"""Drop duplicated assistant messages produced by the shared Muse account.

Muse sometimes emits two separate `message.assistant` events (different
message_id values, same reply_to_message_id) for one user turn.  We keep the
first response of the turn and ignore later near-duplicate messages so clients
receive a single clean reply.
"""
from __future__ import annotations

import re


def normalize_for_similarity(text: str) -> str:
    return re.sub(r"[^\w\u4e00-\u9fff]+", "", (text or "").lower())


def _bigrams(value: str) -> set[str]:
    return {value[i : i + 2] for i in range(len(value) - 1)}


def _common_prefix_len(a: str, b: str) -> int:
    limit = min(len(a), len(b))
    index = 0
    while index < limit and a[index] == b[index]:
        index += 1
    return index


def is_near_duplicate_message(candidate: str, previous: str) -> bool:
    a = normalize_for_similarity(candidate)
    b = normalize_for_similarity(previous)
    if not a or not b:
        return False
    if a == b:
        return True
    shorter, longer = (a, b) if len(a) <= len(b) else (b, a)
    if len(shorter) < 8:
        return False
    if shorter in longer:
        return True
    if len(longer) / len(shorter) > 2.5:
        return False
    ba, bb = _bigrams(a), _bigrams(b)
    if not ba or not bb:
        return False
    intersection = len(ba & bb)
    containment = intersection / min(len(ba), len(bb))
    prefix = _common_prefix_len(a, b)
    return (prefix >= 6 and containment >= 0.4) or containment >= 0.75


def is_duplicate_message(candidate: str, previous_messages: list[str]) -> bool:
    text = (candidate or "").strip()
    if not text:
        return True
    return any(is_near_duplicate_message(text, previous) for previous in previous_messages)
