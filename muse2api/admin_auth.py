"""Administrator password, session, CSRF, cookie and login throttling helpers.

Only the Python standard library is used for persistence (sqlite3 / hashlib /
hmac / secrets); FastAPI is used only to raise HTTPException from the auth
dependency. Configuration is read from ``config.CFG`` lazily so tests can
reload the config module against a temporary ``MUSE2API_HOME``.
"""
from __future__ import annotations

import hashlib
import hmac
import html
import logging
import os
import re
import secrets
import sqlite3
import tempfile
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from urllib.parse import unquote, urlsplit

from fastapi import HTTPException

log = logging.getLogger("muse2api")

COOKIE_NAME = "muse2api_session"
PASSWORD_PREFIX = "adm_"
# 管理 Key 与管理密码共用 adm_ 前缀（区别于生成 Key 的 m2a_），运维可肉眼识别凭证类型。
ADMIN_KEY_PREFIX = "adm_"
SERVICE_UNAVAILABLE = "服务暂时不可用，请稍后重试"
ERROR_EMPTY_PASSWORD = "请输入管理员密码"
ERROR_BAD_PASSWORD = "管理员密码错误，请检查后重试"
ERROR_RATE_LIMITED = "尝试过于频繁，请稍后再试"
ERROR_UNAUTHORIZED = "未登录或凭据无效"
ERROR_CSRF = "请求来源校验失败"
ERROR_UNSUPPORTED_MEDIA = "请求格式不支持"

_SESSION_SCHEMA = """
CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  csrf_token TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  pw_fp      TEXT NOT NULL,
  client_ip  TEXT,
  user_agent TEXT
)
"""
_SESSION_INDEX = "CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON admin_sessions(expires_at)"
_ENCODED_SLASH_RE = re.compile(r"%2f|%5c", re.IGNORECASE)


class AdminAuthError(RuntimeError):
    """Session storage or administrator-password persistence failed."""


def _config():
    # Resolve ``config`` through sys.modules on every call: tests pop and
    # reload it to point CFG at a fresh MUSE2API_HOME.
    import config
    return config


def _cfg():
    return _config().CFG


def _const_eq(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


# ------------------------- path prefix / template helpers -------------------------

def outer(base: str, path: str) -> str:
    """Return the external URL for an internal path (path starts with '/')."""
    base = (base or "").rstrip("/")
    if not path.startswith("/"):
        path = "/" + path
    return base + path


def public_prefix(request=None) -> str:
    """Resolve the public path prefix (BASE) without a trailing slash."""
    cfg = _cfg()
    public_base = (cfg.public_base or "").strip()
    if public_base:
        try:
            path = urlsplit(public_base).path or ""
        except ValueError:
            path = ""
        return path.rstrip("/")
    if request is not None:
        root_path = request.scope.get("root_path", "") or ""
        return root_path.rstrip("/")
    return ""


_BASE_PLACEHOLDER = "__MUSE2API_BASE__"
_META_BASE_TAG_RE = re.compile(
    r"<meta\b[^>]*\sname\s*=\s*(?P<quote>['\"])muse2api-base(?P=quote)[^>]*>",
    re.IGNORECASE,
)


def inject_base(html_text: str, base: str) -> str:
    """Fill only the ``<meta name="muse2api-base">`` content placeholder.

    Inline JS keeps its literal ``__MUSE2API_BASE__`` template guard; a global
    string replace would rewrite that guard to ``raw === '/museapi'``, which
    then discards the injected BASE at runtime.
    """
    escaped = html.escape(base or "", quote=True)

    def _fill_meta(match: re.Match) -> str:
        tag = match.group(0)
        if _BASE_PLACEHOLDER not in tag:
            return tag
        return tag.replace(_BASE_PLACEHOLDER, escaped)

    return _META_BASE_TAG_RE.sub(_fill_meta, html_text)


# ------------------------- safe_next -------------------------

def safe_next(raw, base: str) -> str:
    """Validate a post-login target; always returns an in-site URL with BASE."""
    base = (base or "").rstrip("/")
    default = outer(base, "/admin")
    if not isinstance(raw, str):
        return default
    s = raw.strip()
    if not s or len(s) > 512:
        return default
    if not s.startswith("/") or s.startswith("//"):
        return default
    if "\\" in s:
        return default
    for ch in s:
        code = ord(ch)
        if code < 0x20 or code == 0x7F or ch.isspace():
            return default
    try:
        parsed = urlsplit(s)
    except ValueError:
        return default
    if parsed.scheme or parsed.netloc:
        return default
    raw_path = parsed.path
    if _ENCODED_SLASH_RE.search(raw_path):
        return default
    decoded_path = unquote(raw_path)
    if "\\" in decoded_path:
        return default
    for ch in decoded_path:
        code = ord(ch)
        if code < 0x20 or code == 0x7F or ch.isspace():
            return default
    if unquote(decoded_path) != decoded_path:
        return default
    for segment in decoded_path.split("/"):
        if segment in (".", ".."):
            return default
    norm = decoded_path
    if norm != "/":
        norm = norm.rstrip("/")
        if not norm:
            norm = "/"
    login_paths = {"/login", outer(base, "/login")}
    if norm in login_paths:
        return default
    if base:
        if not (norm == base or norm.startswith(base + "/")):
            return default
    path_out = outer(base, "/") if (base and norm == base) else norm
    query = parsed.query
    return path_out + ("?" + query if query else "")


# ------------------------- DNS helpers for rate limiting -------------------------

def client_ip(request) -> str:
    cfg = _cfg()
    if getattr(cfg, "trust_proxy", False):
        forwarded = request.headers.get("x-forwarded-for") or ""
        for part in forwarded.split(","):
            ip = part.strip()
            if ip:
                return ip
    client = getattr(request, "client", None)
    host = getattr(client, "host", None) if client is not None else None
    return str(host or "")


# ------------------------- atomic persistence helpers -------------------------

def atomic_secret(path: str, contents: str) -> None:
    """Write a 0600 file atomically (mkstemp + fsync + os.replace)."""
    directory = os.path.dirname(path) or "."
    os.makedirs(directory, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=directory, prefix=".muse2api-key-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(contents)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def persist_env(key: str, value: str) -> None:
    """Write ``key=value`` back to <base_dir>/.env, preserving other lines."""
    path = os.path.join(_cfg().base_dir, ".env")
    try:
        with open(path, encoding="utf-8") as f:
            lines = f.read().splitlines()
    except OSError:
        lines = []
    found = False
    for i, line in enumerate(lines):
        if line.strip().startswith(key + "="):
            lines[i] = f"{key}={value}"
            found = True
    if not found:
        lines.append(f"{key}={value}")
    atomic_secret(path, "\n".join(lines).strip() + "\n")


@dataclass
class AuthContext:
    via: str
    csrf_token: str | None = None
    expires_at: int | None = None
    token_hash: str | None = None


class AdminAuth:
    """Single-admin credentials, SQLite sessions, CSRF and login rate limits."""

    def __init__(self) -> None:
        self._init_lock = threading.RLock()
        self._db_lock = threading.RLock()
        self._initialized = False
        self._same_warn_marker = None
        self._admin_key_ready = False
        self._admin_key_fallback_marker = None
        self._rate_lock = threading.Lock()
        self._rate: dict[str, dict] = {}

    # ---- password lifecycle ----

    def reset_for_tests(self) -> None:
        with self._init_lock:
            self._initialized = False
            self._same_warn_marker = None
            self._admin_key_ready = False
            self._admin_key_fallback_marker = None
        with self._rate_lock:
            self._rate.clear()

    def _data_password_file(self):
        if os.getenv("MUSE2API_DOCKER") == "1":
            return os.path.join(_cfg().data_dir, "admin_password")
        return None

    def _data_admin_key_file(self):
        if os.getenv("MUSE2API_DOCKER") == "1":
            return _cfg().admin_key_file
        return None

    def _ensure_admin_key_locked(self) -> None:
        """Resolve the management key before the first /admin auth check.

        Lives here so app.py keeps zero diffs (EXP-66 阶段 1). Resolution
        order: explicit ``MUSE2API_ADMIN_KEY`` env (compose injection) → a
        persisted ``data/admin.key`` (Docker form, read-only) → whatever
        ``config._load_dotenv`` loaded from ``<base_dir>/.env``. When none is
        present the key **stays empty** and the header channel falls back to
        the generation key — that is the design's compatibility contract for
        legacy deployments and bare processes (§四.1 回退语义), keeps the
        RISK-8 rollback path intact (delete the env line + restart → legacy
        behaviour) and avoids silently minting a key hono never sees
        (§四.1: 凭证单一来源，避免自动生成落盘后与 hono 侧失配).
        """
        cfg = _cfg()
        explicit = bool(getattr(_config(), "ADMIN_KEY_FROM_ENV", False))
        if explicit:
            cfg.admin_key = os.environ.get("MUSE2API_ADMIN_KEY", "").strip()
            self._admin_key_ready = True
            return
        path = self._data_admin_key_file()
        if path:
            try:
                with open(path, encoding="utf-8") as f:
                    saved = f.read().strip()
            except FileNotFoundError:
                saved = None
            if saved is not None:
                if not saved or "\n" in saved:
                    raise RuntimeError("持久化管理 Key 文件无效，请恢复备份或显式配置 MUSE2API_ADMIN_KEY")
                cfg.admin_key = saved
        self._admin_key_ready = True

    def _resolve_admin_key(self) -> tuple[str, bool]:
        """Return (management key for the header channel, fallback_used).

        Falls back to the generation key when MUSE2API_ADMIN_KEY is absent so
        legacy deployments keep working; deploy.sh enforces the explicit value
        in production (required and distinct), making the strict two-key mode
        the default.
        """
        cfg = _cfg()
        admin_key = (getattr(cfg, "admin_key", "") or "").strip()
        if admin_key:
            return admin_key, False
        return (cfg.api_key or "").strip(), True

    def _log_admin_key_fallback_once(self) -> None:
        marker = ("fallback", _token_hash((_cfg().api_key or "").strip()))
        if self._admin_key_fallback_marker != marker:
            self._admin_key_fallback_marker = marker
            log.warning(
                "MUSE2API_ADMIN_KEY 未配置：/admin/* header 通道回退校验生成 Key；"
                "生产部署请配置独立管理 Key（与生成 Key 不同值）"
            )

    def _ensure_initialized(self) -> None:
        cfg = _cfg()
        if self._initialized and (cfg.admin_password or "").strip() and self._admin_key_ready:
            return
        with self._init_lock:
            cfg = _cfg()
            if self._initialized and (cfg.admin_password or "").strip() and self._admin_key_ready:
                return
            self._ensure_admin_key_locked()
            self._init_password_locked()

    def init_admin_password(self) -> None:
        """Startup entry point: resolve/generate the admin password and clean sessions."""
        with self._init_lock:
            self._ensure_admin_key_locked()
            self._init_password_locked()

    def _init_password_locked(self) -> None:
        cfg = _cfg()
        explicit = bool(getattr(_config(), "ADMIN_PASSWORD_FROM_ENV", False))
        source = ""
        if explicit:
            cfg.admin_password = os.environ.get("MUSE2API_ADMIN_PASSWORD", "").strip()
            source = "environment"
        else:
            path = self._data_password_file()
            if path:
                try:
                    with open(path, encoding="utf-8") as f:
                        saved = f.read().strip()
                except FileNotFoundError:
                    saved = None
                if saved is not None:
                    if not saved or "\n" in saved:
                        raise RuntimeError("持久化管理员密码文件无效，请恢复备份或显式配置 MUSE2API_ADMIN_PASSWORD")
                    cfg.admin_password = saved
                elif (cfg.admin_password or "").strip():
                    cfg.admin_password = cfg.admin_password.strip()
                else:
                    password = PASSWORD_PREFIX + secrets.token_hex(24)
                    atomic_secret(path, password + "\n")
                    cfg.admin_password = password
                source = path
            else:
                if not (cfg.admin_password or "").strip():
                    password = PASSWORD_PREFIX + secrets.token_hex(24)
                    persist_env("MUSE2API_ADMIN_PASSWORD", password)
                    cfg.admin_password = password
                    source = os.path.join(cfg.base_dir, ".env")
                else:
                    source = os.path.join(cfg.base_dir, ".env")
        cfg.admin_password = (cfg.admin_password or "").strip()
        try:
            os.makedirs(cfg.data_dir, exist_ok=True)
        except OSError:
            pass
        self._log_same_password_warning_locked()
        try:
            self.cleanup_sessions()
        except AdminAuthError:
            log.warning("Failed to clean expired admin sessions on startup")
        log.info("admin password loaded from %s", source or "configuration")
        self._initialized = True

    def _log_same_password_warning_locked(self) -> None:
        cfg = _cfg()
        password = (cfg.admin_password or "").strip()
        api_key = (cfg.api_key or "").strip()
        admin_key = (getattr(cfg, "admin_key", "") or "").strip()
        warnings = []
        if password and api_key and _const_eq(password, api_key):
            warnings.append(("same-password", _token_hash(password),
                             "MUSE2API_ADMIN_PASSWORD 与 MUSE2API_KEY 相同；"
                             "登录时输入 API Key 值将被拒绝，请配置不同的管理员密码（不打印值）"))
        if admin_key and api_key and _const_eq(admin_key, api_key):
            warnings.append(("same-admin-key", _token_hash(admin_key),
                             "MUSE2API_ADMIN_KEY 与 MUSE2API_KEY 相同；管理/生成凭证未分离，"
                             "请配置独立的管理 Key（不打印值）"))
        known = list(self._same_warn_marker) if isinstance(self._same_warn_marker, list) else []
        for kind, digest, message in warnings:
            marker = (kind, digest)
            if marker not in known:
                known.append(marker)
                log.warning(message)
        self._same_warn_marker = known or None

    def password_fingerprint(self) -> str:
        password = (_cfg().admin_password or "").strip()
        return hashlib.sha256(password.encode("utf-8")).hexdigest()

    def verify_password(self, raw) -> bool:
        self._ensure_initialized()
        if not isinstance(raw, str):
            return False
        supplied = raw.strip()
        if not supplied:
            return False
        cfg = _cfg()
        admin_password = (cfg.admin_password or "").strip()
        api_key = (cfg.api_key or "").strip()
        if not admin_password:
            return False
        if api_key and _const_eq(supplied, api_key):
            return False
        return _const_eq(supplied, admin_password)

    # ---- SQLite session store ----

    def _db_path(self) -> str:
        return os.path.join(_cfg().data_dir, "sessions.db")

    def _chmod_db_files(self, path: str) -> None:
        for candidate in (path, path + "-wal", path + "-shm"):
            try:
                if os.path.exists(candidate):
                    os.chmod(candidate, 0o600)
            except OSError:
                pass

    def _connect(self) -> sqlite3.Connection:
        path = self._db_path()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        con = sqlite3.connect(path, timeout=5)
        con.row_factory = sqlite3.Row
        try:
            con.execute("PRAGMA journal_mode=WAL")
            con.execute("PRAGMA busy_timeout=5000")
            con.execute(_SESSION_SCHEMA)
            con.execute(_SESSION_INDEX)
            con.commit()
        except Exception:
            con.close()
            raise
        self._chmod_db_files(path)
        return con

    def _db_op(self, fn):
        # One in-process lock serialises SQLite schema setup/reads/writes:
        # the deployment is a single worker, and this avoids WAL init races
        # between concurrent requests in FastAPI's threadpool.
        with self._db_lock:
            try:
                return fn()
            except AdminAuthError:
                raise
            except (sqlite3.Error, OSError) as exc:
                raise AdminAuthError(f"session store error: {type(exc).__name__}") from exc

    def cleanup_sessions(self, now: int | None = None) -> None:
        now_s = int(time.time()) if now is None else int(now)
        cutoff = now_s - 86400

        def op():
            con = self._connect()
            try:
                con.execute(
                    "DELETE FROM admin_sessions WHERE expires_at <= ? "
                    "OR (revoked_at IS NOT NULL AND revoked_at < ?)",
                    (now_s, cutoff),
                )
                con.commit()
            finally:
                con.close()

        self._db_op(op)

    def create_session(self, client_ip_value: str = "", user_agent: str = "") -> dict:
        self._ensure_initialized()
        cfg = _cfg()
        ttl = max(1, int(getattr(cfg, "session_ttl_seconds", 604800) or 604800))
        now = int(time.time())
        expires_at = now + ttl
        token = secrets.token_urlsafe(32)
        token_hash = _token_hash(token)
        csrf_token = secrets.token_urlsafe(32)
        pw_fp = self.password_fingerprint()

        def op():
            con = self._connect()
            try:
                try:
                    con.execute("DELETE FROM admin_sessions WHERE expires_at <= ?", (now,))
                except sqlite3.Error:
                    pass
                con.execute(
                    "INSERT INTO admin_sessions "
                    "(token_hash, csrf_token, created_at, expires_at, revoked_at, pw_fp, client_ip, user_agent) "
                    "VALUES (?, ?, ?, ?, NULL, ?, ?, ?)",
                    (token_hash, csrf_token, now, expires_at, pw_fp,
                     (client_ip_value or "")[:128], (user_agent or "")[:512]),
                )
                con.commit()
            finally:
                con.close()

        self._db_op(op)
        return {
            "token": token,
            "token_hash": token_hash,
            "csrf_token": csrf_token,
            "created_at": now,
            "expires_at": expires_at,
            "ttl": ttl,
        }

    def get_session(self, token: str):
        if not isinstance(token, str) or not token:
            return None
        self._ensure_initialized()
        token_hash = _token_hash(token)
        pw_fp = self.password_fingerprint()
        now = int(time.time())

        def op():
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT token_hash, csrf_token, created_at, expires_at, revoked_at, pw_fp "
                    "FROM admin_sessions WHERE token_hash = ? AND revoked_at IS NULL "
                    "AND expires_at > ? AND pw_fp = ?",
                    (token_hash, now, pw_fp),
                ).fetchone()
                return dict(row) if row else None
            finally:
                con.close()

        return self._db_op(op)

    def revoke_session(self, token: str) -> bool:
        if not isinstance(token, str) or not token:
            return False
        token_hash = _token_hash(token)
        now = int(time.time())

        def op():
            con = self._connect()
            try:
                cur = con.execute(
                    "UPDATE admin_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL",
                    (now, token_hash),
                )
                con.commit()
                return cur.rowcount > 0
            finally:
                con.close()

        return self._db_op(op)

    # ---- authentication dependency ----

    def authenticate(self, request) -> AuthContext:
        self._ensure_initialized()
        x_api_key = (request.headers.get("x-api-key") or "").strip()
        token = x_api_key
        if not token:
            authorization = request.headers.get("authorization") or ""
            if authorization.lower().startswith("bearer "):
                parts = authorization.split(None, 1)
                token = parts[1].strip() if len(parts) > 1 else ""
        # 管理 Key 分离（EXP-66 阶段 1）：header 通道校验管理 Key；未配置时
        # 回退生成 Key 保持旧部署兼容（deploy.sh 强制生产默认严格双 Key）。
        admin_key, fallback = self._resolve_admin_key()
        if token and admin_key and _const_eq(token, admin_key):
            if fallback:
                self._log_admin_key_fallback_once()
            return AuthContext(via="header", csrf_token=None, expires_at=None, token_hash=None)

        cookie_token = _cookie_value(request)
        session = self.get_session(cookie_token) if cookie_token else None
        if not session:
            raise HTTPException(401, ERROR_UNAUTHORIZED,
                                headers={"Cache-Control": "no-store"})
        method = (getattr(request, "method", "") or "").upper()
        if method in ("POST", "PUT", "PATCH", "DELETE"):
            supplied = request.headers.get("x-csrf-token") or ""
            expected = session.get("csrf_token") or ""
            if not supplied or not expected or not _const_eq(supplied, expected):
                raise HTTPException(403, ERROR_CSRF,
                                    headers={"Cache-Control": "no-store"})
        return AuthContext(
            via="session",
            csrf_token=session["csrf_token"],
            expires_at=int(session["expires_at"]),
            token_hash=session["token_hash"],
        )

    def optional_session(self, request):
        """Return the active cookie session (ignores Header Key), or None."""
        cookie_token = _cookie_value(request)
        if not cookie_token:
            return None
        return self.get_session(cookie_token)

    # ---- rate limiting ----

    def _purge_rate_locked(self, now: float, cap: int | None = None) -> None:
        stale = [ip for ip, entry in self._rate.items()
                 if now - float(entry.get("updated_at") or 0) > 86400]
        for ip in stale:
            self._rate.pop(ip, None)
        if cap is not None and len(self._rate) >= cap:
            ordered = sorted(self._rate.items(),
                             key=lambda item: float(item[1].get("updated_at") or 0))
            overflow = len(self._rate) - cap + 1
            for ip, _ in ordered[:max(0, overflow)]:
                self._rate.pop(ip, None)

    def rate_is_locked(self, ip: str, now: float | None = None) -> bool:
        now_f = time.time() if now is None else float(now)
        with self._rate_lock:
            self._purge_rate_locked(now_f)
            entry = self._rate.get(ip)
            if not entry:
                return False
            locked_until = float(entry.get("locked_until") or 0)
            if not locked_until:
                return False
            if now_f < locked_until:
                return True
            # Cooldown finished: reset this source on the first request after it.
            self._rate.pop(ip, None)
            return False

    def rate_fail(self, ip: str, now: float | None = None) -> bool:
        """Record one failed credential check; return True if this attempt triggered a lock."""
        now_f = time.time() if now is None else float(now)
        cfg = _cfg()
        max_failures = max(1, int(getattr(cfg, "login_max_failures", 5) or 5))
        cooldown = max(0, int(getattr(cfg, "login_cooldown_seconds", 60) or 0))
        with self._rate_lock:
            self._purge_rate_locked(now_f, cap=4096)
            entry = self._rate.get(ip)
            if entry is None:
                entry = {"failures": 0, "locked_until": 0.0, "updated_at": now_f}
                self._rate[ip] = entry
            if entry.get("locked_until") and now_f >= float(entry["locked_until"]):
                entry["failures"] = 0
                entry["locked_until"] = 0.0
            entry["failures"] = int(entry.get("failures") or 0) + 1
            entry["updated_at"] = now_f
            if entry["failures"] >= max_failures:
                entry["locked_until"] = now_f + cooldown
                entry["failures"] = 0
                return True
            return False

    def rate_clear(self, ip: str) -> None:
        with self._rate_lock:
            self._rate.pop(ip, None)

    # ---- cookies ----

    def cookie_secure(self, request) -> bool:
        mode = getattr(_cfg(), "cookie_secure", None)
        if mode is True:
            return True
        if mode is False:
            return False
        scheme = (getattr(getattr(request, "url", None), "scheme", "") or "").lower()
        if scheme == "https":
            return True
        forwarded_proto = request.headers.get("x-forwarded-proto") or ""
        first = forwarded_proto.split(",", 1)[0].strip().lower()
        return first == "https"

    def cookie_path(self, base: str) -> str:
        return base or "/"

    def set_session_cookie(self, response, session: dict, request, base: str) -> None:
        ttl = max(1, int(session.get("ttl") or getattr(_cfg(), "session_ttl_seconds", 604800) or 604800))
        expires = datetime.fromtimestamp(int(session["expires_at"]), tz=timezone.utc)
        response.set_cookie(
            key=COOKIE_NAME,
            value=session["token"],
            max_age=ttl,
            expires=expires,
            path=self.cookie_path(base),
            httponly=True,
            samesite="lax",
            secure=self.cookie_secure(request),
        )

    def clear_session_cookie(self, response, request, base: str) -> None:
        response.set_cookie(
            key=COOKIE_NAME,
            value="",
            max_age=0,
            expires=datetime(1970, 1, 1, tzinfo=timezone.utc),
            path=self.cookie_path(base),
            httponly=True,
            samesite="lax",
            secure=self.cookie_secure(request),
        )


def _cookie_value(request, name: str = COOKIE_NAME) -> str:
    try:
        cookies = request.cookies
    except Exception:  # noqa: BLE001
        return ""
    try:
        return cookies.get(name) or ""
    except Exception:  # noqa: BLE001
        return ""


def cookie_token(request, name: str = COOKIE_NAME) -> str:
    """Return one cookie value without trusting malformed Cookie headers."""
    return _cookie_value(request, name)


ADMIN_AUTH = AdminAuth()

# Module-level convenience wrappers (used by app.py and tests).
def init_admin_password() -> None:
    ADMIN_AUTH.init_admin_password()


def verify_password(raw) -> bool:
    return ADMIN_AUTH.verify_password(raw)


def set_session_cookie(response, session: dict, request, base: str) -> None:
    ADMIN_AUTH.set_session_cookie(response, session, request, base)


def clear_session_cookie(response, request, base: str) -> None:
    ADMIN_AUTH.clear_session_cookie(response, request, base)
