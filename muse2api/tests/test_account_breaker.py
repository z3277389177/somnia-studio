"""Account-level consecutive-failure breaker and Somnia compatibility checks (no network, no browser)."""
from __future__ import annotations

import os
import sys
import tempfile
import time
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT))

_HOME = tempfile.mkdtemp(prefix="m2a-breaker-test-")
os.environ.update(
    MUSE2API_HOME=_HOME,
    MUSE2API_PROFILE_ROOT=_HOME,
    MUSE2API_KEY="breaker-test-only",
    MUSE2API_TRANSPORT="noise",
    MUSE2API_AUTO_UPDATE="0",
)

from muse2api.config import Config  # noqa: E402
from muse2api.store import Store  # noqa: E402
from muse2api import app  # noqa: E402


def make_store(tmp, breaker=True):
    cfg = Config(base_dir=tmp, db_path=os.path.join(tmp, "muse2api.db"), account_breaker=breaker)
    cfg.ensure_dirs()
    return Store(cfg)


def test_breaker_ladder_lru_and_account_fields():
    with tempfile.TemporaryDirectory() as tmp:
        st = make_store(tmp)
        a = st.add_account({"hatch_sess": "a"}, "a")
        b = st.add_account({"hatch_sess": "b"}, "b")
        st.mark(a["id"], True, "")
        st.mark(b["id"], True, "")
        a_ref = st.get_account(a["id"])
        a_ref["last_used"] = 1.0
        st.record_failure(a["id"], "Workspace not assigned yet")
        acc = st.get_account(a["id"])
        assert acc["consecutive_failures"] == 1
        assert not acc.get("cooldown_until")
        assert acc["last_used"] > time.time() - 5, "failure must refresh last_used to avoid LRU inversion"

        now = time.time()
        st.record_failure(a["id"], "Workspace not assigned yet")
        acc = st.get_account(a["id"])
        assert 250 <= acc["cooldown_until"] - now <= 310, acc
        assert st.is_breaker_cooling(acc)
        assert st.pick_account(record_use=False)["id"] == b["id"]
        assert st.pick_account(exclude_ids={b["id"]}, record_use=False) is None

        st.record_failure(a["id"], "Workspace not assigned yet")
        acc = st.get_account(a["id"])
        assert 1750 <= acc["cooldown_until"] - now <= 1810, acc
        st.record_failure(a["id"], "Workspace not assigned yet")
        acc = st.get_account(a["id"])
        assert 5 * 3600 <= acc["cooldown_until"] - now <= 6 * 3600 + 10, acc

        st.record_success(a["id"])
        acc = st.get_account(a["id"])
        assert acc["consecutive_failures"] == 0 and not acc.get("cooldown_until")
        assert st.pick_account(record_use=False)["id"] in (a["id"], b["id"])

        st.record_failure(a["id"], "Session expired (HTTP 401)", immediate=True)
        acc = st.get_account(a["id"])
        assert acc["consecutive_failures"] == 1
        assert acc["cooldown_until"] > now + 250
        listed = next(x for x in st.list_accounts() if x["id"] == a["id"])
        assert listed["consecutive_failures"] == 1
        assert listed["cooldown_until"] and listed["cooldown_left"] > 250
        assert listed["cooldown_reason"] == "Session expired (HTTP 401)"
        print("PASS: breaker ladder, immediate cooldown, LRU refresh, success reset and account fields")


def test_breaker_cooldown_expires_and_restores_selection():
    with tempfile.TemporaryDirectory() as tmp:
        st = make_store(tmp)
        a = st.add_account({"hatch_sess": "a"}, "a")
        a2 = st.add_account({"hatch_sess": "b"}, "b")
        st.mark(a["id"], True, "")
        st.mark(a2["id"], True, "")
        now = time.time()
        st.record_failure(a["id"], "Session expired", immediate=True)
        assert st.pick_account(exclude_ids={a2["id"]}, record_use=False) is None
        later = int(time.time()) + 301
        with patch("muse2api.store.time.time", return_value=float(later)):
            picked = st.pick_account(exclude_ids={a2["id"]}, record_use=False)
        assert picked and picked["id"] == a["id"], picked
        print("PASS: expired breaker cooldown re-indexes the account back into selection")


def test_breaker_switch_off_restores_old_behavior():
    with tempfile.TemporaryDirectory() as tmp:
        st = make_store(tmp, breaker=False)
        a = st.add_account({"hatch_sess": "a"}, "a")
        st.mark(a["id"], True, "")
        st.record_failure(a["id"], "Session expired", immediate=True)
        st.record_failure(a["id"], "Session expired", immediate=True)
        assert st.pick_account(record_use=False)["id"] == a["id"]
        print("PASS: MUSE2API_ACCOUNT_BREAKER=0 restores old selection behavior")


def test_failure_classification_and_clear_cooldown_endpoint():
    with tempfile.TemporaryDirectory() as tmp:
        fresh = make_store(tmp)
        acc = fresh.add_account({"hatch_sess": "one"}, "one")
        fresh.mark(acc["id"], True, "")
        patches = [
            patch.object(app, "store", fresh),
            patch.object(app.engine, "close_current_page"),
            patch.object(app.engine, "reset_thread"),
        ]
        for p in patches:
            p.start()
        try:
            app._record_generation_failure(acc, app.MuseGenerationError("Workspace not assigned yet (status=invalid)"))
            app._record_generation_failure(acc, app.MuseGenerationError("Failed to reconnect to Muse VM session"))
            row = fresh.get_account(acc["id"])
            assert row["consecutive_failures"] == 2 and row["cooldown_until"] > time.time()

            app._record_generation_failure(acc, app.MuseModelRefusalError("Model returned text only"))
            app._record_generation_failure(acc, app.MuseQuotaExhaustedError("Video quota exhausted"))
            app._record_generation_failure(acc, app.MuseGenerationError("Generation timed out with no output media"))
            assert fresh.get_account(acc["id"])["consecutive_failures"] == 2
        finally:
            for p in reversed(patches):
                p.stop()

        assert app._is_account_level_failure(app.MuseAuthError("Session expired (HTTP 401)"), chatting=True)
        assert app._is_account_level_failure(app.MuseGenerationError("Timed out waiting for Muse reply"), chatting=True)
        assert not app._is_account_level_failure(app.MuseGenerationError("Generation timed out with no output media"), chatting=False)
        assert not app._is_account_level_failure(app.MuseQuotaExhaustedError("Video quota exhausted"), chatting=True)

        with patch.object(app, "store", fresh):
            import asyncio
            asyncio.run(app.clear_account_cooldown(acc["id"], True))
        row = fresh.get_account(acc["id"])
        assert row["consecutive_failures"] == 0 and not row.get("cooldown_until")
        print("PASS: account-level failure classification and clear-cooldown clears breaker state")


def test_noise_test_endpoint_uses_http_probe_and_explicit_browser_flag():
    with tempfile.TemporaryDirectory() as tmp:
        fresh = make_store(tmp)
        acc = fresh.add_account({"hatch_sess": "one"}, "one")
        pool = app.AccountPoolManager(fresh)
        import asyncio

        calls = []
        fake_quota = {"found": True, "weekly_used_pct": 12, "checked_at": int(time.time())}

        def fake_renew(*args, **kwargs):
            calls.append("http-renew")
            return {"ok": True, "status": "assigned", "vm_id": "vm1", "vm_state": "RUNNING",
                    "cookies": {"hatch_sess": "one"}, "cookies_exp": {}}

        patches = [
            patch.object(app, "store", fresh),
            patch.object(app, "ACCOUNT_POOL", pool),
            patch.object(app.engine, "renew_session_http", side_effect=fake_renew),
            patch.object(app, "_fetch_account_quota_http", return_value=fake_quota),
            patch.object(app, "_sync_cookies", return_value={"synced": 0}),
            patch.object(app.engine, "start", side_effect=AssertionError("Chrome must not start for /test in noise transport")),
        ]
        for p in patches:
            p.start()
        try:
            res = asyncio.run(app.test_account(acc["id"], False, True))
        finally:
            for p in reversed(patches):
                p.stop()
        assert res["ok"] is True and res["quota"] == fake_quota, res
        assert calls == ["http-renew"] and not pool.busy_accounts
        row = fresh.get_account(acc["id"])
        assert row["ok"] is True and row["consecutive_failures"] == 0
        print("PASS: /admin/accounts/{id}/test uses pure HTTP probe in noise transport without Chrome")


def test_video_request_seconds_alias():
    req = app.VideoRequest(prompt="sunset", seconds=5)
    assert req.duration == 5, req
    req2 = app.VideoRequest(prompt="sunset", duration=8, seconds=5)
    assert req2.duration == 8, req2
    print("PASS: VideoRequest seconds maps to duration and explicit duration wins")


def main():
    test_breaker_ladder_lru_and_account_fields()
    test_breaker_cooldown_expires_and_restores_selection()
    test_breaker_switch_off_restores_old_behavior()
    test_failure_classification_and_clear_cooldown_endpoint()
    test_noise_test_endpoint_uses_http_probe_and_explicit_browser_flag()
    test_video_request_seconds_alias()
    print("ALL PASS: account breaker & Somnia compatibility")


if __name__ == "__main__":
    main()
