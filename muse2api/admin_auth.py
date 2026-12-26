"""Management-plane header authentication (headless form, EXP-68 阶段 3).

浏览器会话通道（登录 / session / CSRF / 登录限流 / open-redirect 防护 /
admin_password 与 sessions.db 首启自动生成链路）已随管理 UI 一并退役；
``/admin/*`` 的唯一凭证通道是 header（``x-api-key`` 或 ``Authorization:
Bearer``）校验独立管理 Key ``MUSE2API_ADMIN_KEY``（恒时比较）。未配置管理
Key 时回退生成 Key —— EXP-66 阶段 1 的回退语义不变（兼容旧部署 / RISK-8
回滚路径），生产严格双 Key 由 deploy.sh 校验强制（必填且 ≠ 生成 Key）。

Configuration is read from ``config.CFG`` lazily so tests can reload the
config module against a temporary ``MUSE2API_HOME``.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import os
import threading
from dataclasses import dataclass

from fastapi import HTTPException

log = logging.getLogger("muse2api")

# 管理 Key 与旧管理密码共用 adm_ 前缀（区别于生成 Key 的 m2a_），运维可肉眼识别凭证类型。
ADMIN_KEY_PREFIX = "adm_"
ERROR_UNAUTHORIZED = "未登录或凭据无效"


class AdminAuthError(RuntimeError):
    """Management-key resolution failed."""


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


@dataclass
class AuthContext:
    via: str


class AdminAuth:
    """Management Key resolution + header-channel authentication."""

    def __init__(self) -> None:
        self._init_lock = threading.RLock()
        self._initialized = False
        self._admin_key_ready = False
        self._admin_key_fallback_marker = None
        self._same_warn_marker = None

    def reset_for_tests(self) -> None:
        with self._init_lock:
            self._initialized = False
            self._admin_key_ready = False
            self._admin_key_fallback_marker = None
            self._same_warn_marker = None

    def _data_admin_key_file(self):
        if os.getenv("MUSE2API_DOCKER") == "1":
            return _cfg().admin_key_file
        return None

    def _ensure_admin_key_locked(self) -> None:
        """Resolve the management key before the first /admin auth check.

        Resolution order: explicit ``MUSE2API_ADMIN_KEY`` env (compose
        injection) → a persisted ``data/admin.key`` (Docker form, read-only)
        → whatever ``config._load_dotenv`` loaded from ``<base_dir>/.env``.
        When none is present the key **stays empty** and the header channel
        falls back to the generation key — that is the design's compatibility
        contract for legacy deployments and bare processes (§四.1 回退语义),
        keeps the RISK-8 rollback path intact (delete the env line + restart
        → legacy behaviour) and avoids silently minting a key hono never sees.
        """
        cfg = _cfg()
        explicit = bool(getattr(_config(), "ADMIN_KEY_FROM_ENV", False))
        if explicit:
            cfg.admin_key = os.environ.get("MUSE2API_ADMIN_KEY", "").strip()
            self._admin_key_ready = True
            self._warn_same_admin_key_locked()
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
        self._warn_same_admin_key_locked()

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

    def _warn_same_admin_key_locked(self) -> None:
        """一次性告警：管理 Key 与生成 Key 同值（管理/生成凭证未分离）。"""
        cfg = _cfg()
        api_key = (cfg.api_key or "").strip()
        admin_key = (getattr(cfg, "admin_key", "") or "").strip()
        if not (admin_key and api_key and _const_eq(admin_key, api_key)):
            return
        marker = ("same-admin-key", _token_hash(admin_key))
        known = self._same_warn_marker
        if known == marker:
            return
        self._same_warn_marker = marker
        log.warning("MUSE2API_ADMIN_KEY 与 MUSE2API_KEY 相同；管理/生成凭证未分离，"
                    "请配置独立的管理 Key（不打印值）")

    def _ensure_initialized(self) -> None:
        if self._admin_key_ready:
            return
        with self._init_lock:
            if self._admin_key_ready:
                return
            self._ensure_admin_key_locked()
            self._initialized = True

    # ---- authentication dependency ----

    def authenticate(self, request) -> AuthContext:
        """Headless 唯一管理凭证通道：header 管理 Key 恒时比较，失败即 401。"""
        self._ensure_initialized()
        x_api_key = (request.headers.get("x-api-key") or "").strip()
        token = x_api_key
        if not token:
            authorization = request.headers.get("authorization") or ""
            if authorization.lower().startswith("bearer "):
                parts = authorization.split(None, 1)
                token = parts[1].strip() if len(parts) > 1 else ""
        admin_key, fallback = self._resolve_admin_key()
        if token and admin_key and _const_eq(token, admin_key):
            if fallback:
                self._log_admin_key_fallback_once()
            return AuthContext(via="header")
        raise HTTPException(401, ERROR_UNAUTHORIZED,
                            headers={"Cache-Control": "no-store"})


ADMIN_AUTH = AdminAuth()
