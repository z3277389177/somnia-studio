"""S2-2: hot page reuse across worker threads, renew force fix and chat slot independence."""
from concurrent.futures import ThreadPoolExecutor
import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
spec = importlib.util.spec_from_file_location("reuse_engine", ROOT / "engine.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class FakeBrowser:
    def __init__(self):
        self.lock = threading.Lock()
        self.next_id = 0
        self.disposed = []

    def send(self, method, params=None):
        if method == "Target.createBrowserContext":
            with self.lock:
                self.next_id += 1
                return {"result": {"browserContextId": f"ctx-{self.next_id}"}}
        if method == "Target.createTarget":
            return {"result": {"targetId": f"page-{self.next_id}"}}
        if method == "Target.disposeBrowserContext":
            self.disposed.append(params["browserContextId"])
            return {"result": {}}
        return {"result": {}}


class FakePage:
    def __init__(self, url, timeout):
        self.url = url
        self.closed = False
        self.directory = None
        self.cookies_cleared = 0
        self.bubble_count = "0"

    def send(self, method, params=None):
        if method == "Browser.setDownloadBehavior":
            self.directory = Path(params["downloadPath"])
        elif method == "Network.clearBrowserCookies":
            self.cookies_cleared += 1
        return {}

    def js(self, script, **kwargs):
        if "document.readyState" in script:
            return "ready"
        if "hatch-chat-groupable-bubble" in script and "length" in script and "bubbles" not in script:
            return self.bubble_count
        if "document.querySelector('textarea')" in script:
            return True
        return ""

    def close(self):
        self.closed = True


def make_engine(home, **overrides):
    cfg = SimpleNamespace(profile_dir=home, download_dir=os.path.join(home, "downloads"),
                          cdp_port=1, site_url="https://muse.ai/", login_wait=1,
                          page_reuse=True, page_idle_ttl=600, max_hot_pages=4)
    for k, v in overrides.items():
        setattr(cfg, k, v)
    eng = mod.MuseEngine(cfg)
    eng.browser = FakeBrowser()
    return eng


def run_in_thread(fn):
    with ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(fn).result()


def test_hot_page_reuse_across_threads():
    with tempfile.TemporaryDirectory() as home:
        eng = make_engine(home)
        pages = []

        def make_page(url, timeout=180):
            page = FakePage(url, timeout)
            pages.append(page)
            return page

        cookies = {"hatch_sess": "s1"}
        with patch.object(mod, "CDP", make_page), \
                patch.object(eng, "renew_session_http",
                             return_value={"ok": True, "cookies": cookies, "cookies_exp": {}}):
            def first():
                page = eng.ensure_page(cookies, {}, account_id="acc1")
                eng.release_page()
                return page

            page1 = run_in_thread(first)
            assert page1 is pages[0] and not page1.closed
            assert eng.page is None
            assert "acc1" in eng._hot_pages and eng._hot_pages["acc1"]["download_dir"]
            assert len(pages) == 1

            def reuse():
                page = eng.ensure_page(cookies, {}, account_id="acc1")
                directory = eng.download_dir
                eng.release_page()
                return page, directory

            page2, directory = run_in_thread(reuse)
            assert page2 is page1, "second request must reuse the hot page"
            assert not page2.closed and len(pages) == 1
            assert str(directory) == str(page1.directory), "download dir must follow the reused page"
            assert page1.cookies_cleared == 1, "unchanged cookies must not be re-applied"

            # Cookie rotation triggers _apply_cookies on the hot page.
            new_cookies = {"hatch_sess": "s2"}
            run_in_thread(lambda: (eng.ensure_page(new_cookies, {}, account_id="acc1"),
                                   eng.release_page()))
            assert page1.cookies_cleared == 2
            assert len(pages) == 1

            # Proxy config mismatch destroys the hot page and opens a fresh one.
            with eng._hot_lock:
                eng._hot_pages["acc1"]["proxy_config"] = {"server": "http://old"}

            def third():
                page = eng.ensure_page(new_cookies, {}, account_id="acc1")
                eng.release_page()
                return page

            page3 = run_in_thread(third)
            assert page3 is not page1 and page1.closed and len(pages) == 2
            assert len(eng.browser.disposed) == 1

            # Idle TTL cleanup destroys the entry.
            eng.cleanup_hot_pages(now=time.time() + 1000)
            assert not eng._hot_pages and page3.closed
            assert not eng._active_contexts and not eng._download_dirs
    print("PASS: hot page reused across threads with cookie reapply, proxy mismatch and TTL cleanup")


def test_hot_page_limits_and_destroy_conditions():
    with tempfile.TemporaryDirectory() as home:
        eng = make_engine(home, max_hot_pages=2)
        pages = []

        def make_page(url, timeout=180):
            page = FakePage(url, timeout)
            pages.append(page)
            return page

        with patch.object(mod, "CDP", make_page), \
                patch.object(eng, "renew_session_http",
                             return_value={"ok": True, "cookies": {"hatch_sess": "s"}, "cookies_exp": {}}):
            for aid in ("a1", "a2", "a3"):
                eng.ensure_page({"hatch_sess": "s"}, {}, account_id=aid)
                eng.release_page()
            assert len(eng._hot_pages) == 2, eng._hot_pages
            assert pages[0].closed, "LRU oldest page must be evicted"

            # Bubble count >= 24 destroys instead of keeping hot.
            eng.ensure_page({"hatch_sess": "s"}, {}, account_id="a4")
            eng.page.bubble_count = "24"
            eng.release_page()
            assert "a4" not in eng._hot_pages and pages[-1].closed

            # destroy=True / drop_hot_page / disabled switch all close the page.
            eng.ensure_page({"hatch_sess": "s"}, {}, account_id="a5")
            eng.release_page(destroy=True)
            assert "a5" not in eng._hot_pages and pages[-1].closed

            eng.ensure_page({"hatch_sess": "s"}, {}, account_id="a6")
            eng.release_page()
            assert "a6" in eng._hot_pages
            eng.drop_hot_page("a6")
            assert "a6" not in eng._hot_pages and pages[-1].closed

            eng.cfg.page_reuse = False
            eng.ensure_page({"hatch_sess": "s"}, {}, account_id="a7")
            eng.release_page()
            assert "a7" not in eng._hot_pages and pages[-1].closed
    print("PASS: max hot pages, bubble limit, destroy flag, drop and reuse switch")


def test_chat_slot_independent_and_renew_force():
    with tempfile.TemporaryDirectory() as home:
        os.environ.update(MUSE2API_HOME=home, MUSE2API_PROFILE_ROOT=home,
                          MUSE2API_KEY="reuse-test-only", MUSE2API_AUTO_UPDATE="0")
        spec_app = importlib.util.spec_from_file_location("reuse_app", ROOT / "app.py")
        app = importlib.util.module_from_spec(spec_app)
        sys.modules[spec_app.name] = app
        spec_app.loader.exec_module(app)
        from store import Store

        cfg = SimpleNamespace(accounts_file=os.path.join(home, "accounts.json"),
                              tasks_file=os.path.join(home, "tasks.json"),
                              account_breaker=True)
        store = Store(cfg)
        a1 = store.add_account({"hatch_sess": "one"}, "one")
        a2 = store.add_account({"hatch_sess": "two"}, "two")
        store.mark(a1["id"], True, "")
        store.mark(a2["id"], True, "")
        pool = app.AccountPoolManager(store)
        chat_lock = app.ConcurrencyLock(1)
        media_lock = app.ConcurrencyLock(1)
        renew_calls = []
        calls = []

        def chat_stream(cookies, prompt, expires=None, timeout=None, **kwargs):
            calls.append(cookies["hatch_sess"])
            if len(calls) == 1:
                raise app.MuseAuthError("Muse 已解除关联")
            yield "ok"

        patches = [
            patch.object(app, "store", store),
            patch.object(app, "ACCOUNT_POOL", pool),
            patch.object(app, "CHAT_LOCK", chat_lock),
            patch.object(app, "GEN_LOCK", media_lock),
            patch.object(app, "_renew_and_persist",
                         side_effect=lambda aid, **kw: (renew_calls.append((aid, kw.get("force"))),
                                                        store.get_account(aid))[1]),
            patch.object(app, "_sync_cookies"),
            patch.object(app.engine, "start"),
            patch.object(app.engine, "chat_stream", side_effect=chat_stream),
            patch.object(app.engine, "release_page"),
            patch.object(app.engine, "reset_thread"),
        ]
        for p in patches:
            p.start()
        try:
            # Media GEN_LOCK held: chat still runs because it uses its own slot.
            media_lock.acquire()
            try:
                out = list(app.safe_chat_stream(a1["cookies"], "hi", None, 5, a1["id"]))
            finally:
                media_lock.release()
            assert out == ["ok"]
            # First attempt: force False. Switched to a2 (ok True): force False.
            assert [force for _, force in renew_calls] == [False, False], renew_calls
            assert not chat_lock.locked() and not media_lock.locked()

            # Switched account with unconfirmed ok must force renew.
            renew_calls.clear()
            calls.clear()
            store.update_account(a2["id"], ok=None)
            store.update_account(a1["id"], ok=True)
            store.record_success(a1["id"])
            out = list(app.safe_chat_stream(a1["cookies"], "hi", None, 5, a1["id"]))
            assert out == ["ok"]
            assert [force for _, force in renew_calls] == [False, True], renew_calls
        finally:
            for p in reversed(patches):
                p.stop()
    print("PASS: chat uses independent slot when media lock is full; switch renew only forces unconfirmed accounts")


if __name__ == "__main__":
    test_hot_page_reuse_across_threads()
    test_hot_page_limits_and_destroy_conditions()
    test_chat_slot_independent_and_renew_force()
