"""S2-1: unlinked fast-fail, consecutive-failure breaker, actual-account marking, page probe."""
import asyncio
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import time
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from store import Store  # noqa: E402


def make_store(tmp, breaker=True):
    cfg = SimpleNamespace(accounts_file=os.path.join(tmp, "accounts.json"),
                          tasks_file=os.path.join(tmp, "tasks.json"),
                          account_breaker=breaker)
    return Store(cfg)


def test_breaker_ladder_and_lru():
    with tempfile.TemporaryDirectory() as tmp:
        store = make_store(tmp)
        a = store.add_account({"hatch_sess": "a"}, "a")
        b = store.add_account({"hatch_sess": "b"}, "b")
        a["last_used"] = 1.0
        store.record_failure(a["id"], "页面不可用")
        acc = store.get_account(a["id"])
        assert acc["consecutive_failures"] == 1
        assert not acc.get("cooldown_until")
        assert acc["last_used"] > time.time() - 5, "失败也要刷新 last_used 修复 LRU 倒挂"

        now = time.time()
        store.record_failure(a["id"], "页面不可用")
        acc = store.get_account(a["id"])
        assert 250 <= acc["cooldown_until"] - now <= 310, acc
        assert store.is_breaker_cooling(acc)
        assert store.pick_account(record_use=False)["id"] == b["id"]
        assert store.pick_account(exclude_ids={b["id"]}, record_use=False) is None

        store.record_failure(a["id"], "页面不可用")
        acc = store.get_account(a["id"])
        assert 1750 <= acc["cooldown_until"] - now <= 1810, acc
        store.record_failure(a["id"], "页面不可用")
        acc = store.get_account(a["id"])
        assert 5 * 3600 <= acc["cooldown_until"] - now <= 6 * 3600 + 10, acc

        store.record_success(a["id"])
        acc = store.get_account(a["id"])
        assert acc["consecutive_failures"] == 0
        assert not acc.get("cooldown_until")
        assert store.pick_account(record_use=False)["id"] in (a["id"], b["id"])

        # immediate=True：解绑/登录失效这类确定结论首次失败就冷却
        store.record_failure(a["id"], "Muse 已解除关联", immediate=True)
        acc = store.get_account(a["id"])
        assert acc["consecutive_failures"] == 1
        assert acc["cooldown_until"] > now + 250
        listed = next(x for x in store.list_accounts() if x["id"] == a["id"])
        assert listed["consecutive_failures"] == 1
        assert listed["cooldown_until"] and listed["cooldown_reason"] == "Muse 已解除关联"
        assert listed["last_probe_at"] is None and listed["probe_result"] == ""
    print("PASS: breaker ladder, immediate cooldown, LRU refresh, success reset and account output")


def test_breaker_switch_off_restores_old_behavior():
    with tempfile.TemporaryDirectory() as tmp:
        store = make_store(tmp, breaker=False)
        a = store.add_account({"hatch_sess": "a"}, "a")
        store.record_failure(a["id"], "页面不可用")
        store.record_failure(a["id"], "页面不可用")
        assert store.pick_account(record_use=False)["id"] == a["id"]
    print("PASS: MUSE2API_ACCOUNT_BREAKER=0 restores old selection behavior")


with tempfile.TemporaryDirectory() as home:
    os.environ.update(MUSE2API_HOME=home, MUSE2API_PROFILE_ROOT=home,
                      MUSE2API_KEY="breaker-test-only", MUSE2API_AUTO_UPDATE="0")
    spec = importlib.util.spec_from_file_location("breaker_app", ROOT / "app.py")
    app = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = app
    spec.loader.exec_module(app)
    import engine as engine_module  # noqa: E402

    # ---- engine: fatal page text is classified immediately ----
    assert engine_module._fatal_account_state("Muse已解除关联，请重新登录") == "unlinked"
    assert engine_module._fatal_account_state("Your account has been suspended") == "unlinked"
    assert engine_module._fatal_account_state("Please Sign in to Muse") == "login_required"
    assert engine_module._fatal_account_state("Muse 正常聊天页面") is None

    eng = engine_module.MuseEngine(SimpleNamespace(profile_dir=home, login_wait=40))
    fake_page = SimpleNamespace(js=lambda script: "unlinked")
    assert eng._wait_ws_ready(fake_page, timeout=1.0) == "unlinked"

    nav_calls = []
    page = SimpleNamespace(
        send=lambda method, params=None: nav_calls.append((method, params)) or {},
        js=lambda script: "Muse已解除关联",
        close=lambda: None,
    )
    with patch.object(eng, "renew_session_http", return_value={"ok": True, "cookies": {"hatch_sess": "s"}, "cookies_exp": {}}), \
            patch.object(eng, "_open_page", return_value=page), \
            patch.object(eng, "_apply_cookies"), \
            patch.object(eng, "_wait_ws_ready", return_value="unlinked"):
        try:
            eng.ensure_page({"hatch_sess": "s"}, {}, account_id="acc-unlinked")
        except engine_module.MuseAuthError as exc:
            assert "解除" in str(exc)
        else:
            raise AssertionError("unlinked page must raise MuseAuthError immediately")
    assert sum(1 for m, _ in nav_calls if m == "Page.navigate") == 1, nav_calls
    assert not eng._active_contexts

    send_eng = engine_module.MuseEngine(SimpleNamespace(profile_dir=home))
    send_eng.page = SimpleNamespace(js=lambda script: (
        "" if "getBoundingClientRect" in script else "Muse已解除关联"))
    try:
        send_eng._send("hello")
    except engine_module.MuseAuthError:
        pass
    else:
        raise AssertionError("missing textarea on unlinked page must raise MuseAuthError")
    print("PASS: engine fast-fails unlinked/login page with MuseAuthError without re-navigation")

    # ---- chat path: actual account is marked after rotation, first failure cools ----
    with tempfile.TemporaryDirectory() as tmp:
        fresh = make_store(tmp)
        a1 = fresh.add_account({"hatch_sess": "one"}, "one")
        a2 = fresh.add_account({"hatch_sess": "two"}, "two")
        fresh.mark(a1["id"], True, "")
        fresh.mark(a2["id"], True, "")
        pool = app.AccountPoolManager(fresh)
        lock = app.ConcurrencyLock(2)
        calls = []

        def chat_stream(cookies, prompt, expires=None, timeout=None, **kwargs):
            calls.append(cookies["hatch_sess"])
            if len(calls) == 1:
                raise app.MuseAuthError("Muse 已解除关联")
            yield "ok"

        patches = [
            patch.object(app, "store", fresh),
            patch.object(app, "ACCOUNT_POOL", pool),
            patch.object(app, "GEN_LOCK", lock),
            patch.object(app, "_renew_and_persist", side_effect=lambda aid, **kw: fresh.get_account(aid)),
            patch.object(app, "_sync_cookies"),
            patch.object(app.engine, "start"),
            patch.object(app.engine, "chat_stream", side_effect=chat_stream),
            patch.object(app.engine, "close_current_page"),
            patch.object(app.engine, "reset_thread"),
        ]
        for p in patches:
            p.start()
        try:
            result = {}
            out = list(app.safe_chat_stream(a1["cookies"], "hi", None, 5,
                                            a1["id"], result=result))
        finally:
            for p in reversed(patches):
                p.stop()
        assert out == ["ok"] and result["account_id"] == a2["id"], (out, result)
        assert fresh.get_account(a1["id"])["ok"] is False
        assert fresh.get_account(a1["id"])["consecutive_failures"] == 1
        assert fresh.get_account(a1["id"])["cooldown_until"] > time.time()
        assert fresh.get_account(a2["id"])["ok"] is True
        assert fresh.get_account(a2["id"])["consecutive_failures"] == 0
        assert not pool.busy_accounts and not lock.locked()
    print("PASS: chat marks the actually used account and cools the unlinked one")

    # ---- generation failure classification ----
    with tempfile.TemporaryDirectory() as tmp:
        fresh = make_store(tmp)
        acc = fresh.add_account({"hatch_sess": "one"}, "one")
        patches = [patch.object(app, "store", fresh),
                   patch.object(app.engine, "close_current_page"),
                   patch.object(app.engine, "reset_thread")]
        for p in patches:
            p.start()
        try:
            app._record_generation_failure(acc, app.MuseGenerationError("找不到聊天输入框；请检查页面加载"))
            app._record_generation_failure(acc, app.MuseGenerationError("muse.ai 页面加载超时（未出现聊天输入框）"))
            row = fresh.get_account(acc["id"])
            assert row["consecutive_failures"] == 2 and row["cooldown_until"] > time.time()
            app._record_generation_failure(acc, app.MuseModelRefusalError("模型未生成媒体"))
            app._record_generation_failure(acc, app.MuseQuotaExhaustedError("账号视频额度已耗尽"))
            app._record_generation_failure(acc, app.MuseDeliveryError("未确认送达"))
            assert fresh.get_account(acc["id"])["consecutive_failures"] == 2
        finally:
            for p in reversed(patches):
                p.stop()
    print("PASS: only account/page-level generation failures count toward the breaker")

    # ---- clear-cooldown clears breaker and admin fields are exposed ----
    with tempfile.TemporaryDirectory() as tmp:
        fresh = make_store(tmp)
        acc = fresh.add_account({"hatch_sess": "one"}, "one")
        fresh.record_failure(acc["id"], "页面不可用", immediate=True)
        with patch.object(app, "store", fresh):
            asyncio.run(app.clear_account_cooldown(acc["id"], True))
        row = fresh.get_account(acc["id"])
        assert row["consecutive_failures"] == 0 and not row.get("cooldown_until")
    print("PASS: clear-cooldown clears breaker state")

    # ---- page health probe contract ----
    with tempfile.TemporaryDirectory() as tmp:
        fresh = make_store(tmp)
        acc = fresh.add_account({"hatch_sess": "one"}, "one")
        pool = app.AccountPoolManager(fresh)
        patches = [patch.object(app, "store", fresh), patch.object(app, "ACCOUNT_POOL", pool),
                   patch.object(app.engine, "start"), patch.object(app.engine, "ensure_page"),
                   patch.object(app.engine, "close_current_page"),
                   patch.object(app.engine, "probe_page_health", return_value="unlinked")]
        for p in patches:
            p.start()
        try:
            res = app._probe_account_page_sync(acc["id"])
        finally:
            for p in reversed(patches):
                p.stop()
        assert res["probe_result"] == "unlinked" and res["ok"] is False
        row = fresh.get_account(acc["id"])
        assert row["ok"] is False and row["probe_result"] == "unlinked" and row["last_probe_at"]
        assert not pool.busy_accounts
    print("PASS: page probe marks unlinked account false and stores probe fields")

print("ALL PASS: S2-1 account breaker")
