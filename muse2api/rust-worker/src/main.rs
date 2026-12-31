//! High-concurrency Rust Noise worker sidecar for muse2api (1000+ concurrent tokio tasks).
//! Listens on loopback (default 127.0.0.1:18619) and executes Noise_XX_25519_AESGCM_SHA256
//! chat, image, and video sessions without Python threads or GIL contention.

mod media;
mod noise;
mod proto;

use std::collections::HashSet;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::Body;
use axum::extract::{DefaultBodyLimit, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::Engine as _;
use bytes::Bytes;
use percent_encoding::{utf8_percent_encode, AsciiSet, CONTROLS};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::sync::mpsc;
use tokio_util_stream::ReceiverStream;
use uuid::Uuid;

use crate::media::{
    builtin_prompt_re, classify_failure, extract_candidates, extract_done_text,
    is_media_status_pending, is_quota_exhausted, is_region_blocked, is_service_busy,
    is_streaming_quota_ready, media_refusal_text, pick_ext, summarize_model_error, Candidate,
    VIDEO_EXTS,
};
use crate::noise::{NoiseConn, NoiseCreds, NoisePool, ProxyConfig};
use crate::proto::ServiceEventKind;

const PATH_ENCODE_SET: &AsciiSet = &CONTROLS
    .add(b' ')
    .add(b'"')
    .add(b'#')
    .add(b'<')
    .add(b'>')
    .add(b'?')
    .add(b'`')
    .add(b'{')
    .add(b'}');

const INLINE_IMAGE_MAX: usize = 8 * 1024 * 1024;
const FS_WRITE_CHUNK: usize = 512 * 1024;

mod tokio_util_stream {
    use std::pin::Pin;
    use std::task::{Context, Poll};
    use futures_util::Stream;
    use tokio::sync::mpsc::Receiver;

    pub struct ReceiverStream<T>(pub Receiver<T>);

    impl<T> Stream for ReceiverStream<T> {
        type Item = T;
        fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
            self.0.poll_recv(cx)
        }
    }
}

struct AppState {
    pool: NoisePool,
    active_tasks: AtomicUsize,
    download_streams: usize,
}

#[derive(Deserialize)]
struct RefInput {
    mime: String,
    data_base64: String,
    #[serde(default)]
    ext: String,
    #[serde(default)]
    filename: Option<String>,
    #[allow(dead_code)]
    #[serde(default)]
    kind: Option<String>,
}

#[derive(Deserialize)]
struct GenerateReq {
    account_id: String,
    creds: NoiseCreds,
    proxy: Option<ProxyConfig>,
    prompt: String,
    #[serde(default = "default_expect")]
    expect: String,
    #[serde(default = "default_timeout")]
    timeout: f64,
    media_dir: String,
    #[serde(default)]
    refs: Vec<RefInput>,
    #[serde(default)]
    request_id: String,
}

#[derive(Deserialize)]
struct ChatReq {
    account_id: String,
    creds: NoiseCreds,
    proxy: Option<ProxyConfig>,
    prompt: String,
    #[serde(default = "default_timeout")]
    timeout: f64,
    #[serde(default)]
    refs: Vec<RefInput>,
    #[serde(default)]
    session_id: Option<String>,
    #[serde(default)]
    baseline_seq: i64,
    #[serde(default)]
    media_dir: String,
    #[serde(default)]
    request_id: String,
}

#[derive(Deserialize)]
struct DeleteSessionReq {
    account_id: String,
    creds: NoiseCreds,
    proxy: Option<ProxyConfig>,
    session_id: String,
    #[serde(default = "default_delete_timeout")]
    timeout: f64,
    #[serde(default)]
    request_id: String,
}

fn default_delete_timeout() -> f64 {
    15.0
}

#[derive(Deserialize)]
struct EvictReq {
    account_id: String,
}


fn default_expect() -> String {
    "image".to_string()
}

fn default_timeout() -> f64 {
    240.0
}

const REQUEST_ID_MAX_LEN: usize = 128;

/// 与 Python 侧 sanitize_request_id 同口径：trim → 仅保留 [A-Za-z0-9._-] → 截断 128 → 空则生成 uuid hex。
fn sanitize_request_id(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        .take(REQUEST_ID_MAX_LEN)
        .collect();
    if cleaned.is_empty() {
        Uuid::new_v4().simple().to_string()
    } else {
        cleaned
    }
}

fn resolve_request_id(header: Option<&str>, body: &str) -> String {
    let body = body.trim();
    if !body.is_empty() {
        sanitize_request_id(body)
    } else {
        sanitize_request_id(header.unwrap_or(""))
    }
}

fn header_request_id(headers: &HeaderMap) -> Option<&str> {
    headers.get("x-request-id").and_then(|v| v.to_str().ok())
}

fn classify_conn_err(msg: &str, has_proxy: bool) -> (&'static str, String) {
    let low = msg.to_ascii_lowercase();
    if has_proxy
        && (low.starts_with("proxy_err:")
            || low.contains("proxy")
            || low.contains("socks")
            || low.contains("407")
            || low.contains("timed out")
            || low.contains("connection refused")
            || low.contains("reset"))
    {
        return ("proxy", msg.to_string());
    }
    ("fallback", msg.to_string())
}

async fn upload_chunked(conn: &mut NoiseConn, rel_path: &str, raw: &[u8]) -> Result<(), String> {
    if raw.is_empty() {
        let body = json!({
            "path": rel_path, "data_base64": "", "overwrite": true, "append": false, "create_parent": true
        })
        .to_string();
        let (code, _, rb) = conn.request("POST", "/fs/write", body.as_bytes(), Duration::from_secs(60)).await?;
        if code != 200 {
            return Err(format!("upload failed HTTP {code}: {}", String::from_utf8_lossy(&rb)));
        }
        return Ok(());
    }
    for (idx, chunk) in raw.chunks(FS_WRITE_CHUNK).enumerate() {
        let b64 = base64::engine::general_purpose::STANDARD.encode(chunk);
        let body = json!({
            "path": rel_path,
            "data_base64": b64,
            "overwrite": idx == 0,
            "append": idx > 0,
            "create_parent": true
        })
        .to_string();
        let (code, _, rb) = conn.request("POST", "/fs/write", body.as_bytes(), Duration::from_secs(60)).await?;
        if code != 200 {
            return Err(format!("upload failed HTTP {code}: {}", String::from_utf8_lossy(&rb)));
        }
    }
    Ok(())
}

async fn prepare_items(
    conn: &mut NoiseConn,
    prompt: &str,
    refs: &[RefInput],
) -> Result<(Vec<Value>, HashSet<String>, Vec<String>), String> {
    let mut items = Vec::with_capacity(refs.len() + 1);
    let mut hashes = HashSet::new();
    let mut uploaded = Vec::new();
    for (i, r) in refs.iter().enumerate() {
        let raw = base64::engine::general_purpose::STANDARD
            .decode(r.data_base64.trim())
            .map_err(|e| format!("invalid base64 ref {}: {e}", i + 1))?;
        let mut h = Sha256::new();
        h.update(&raw);
        hashes.insert(format!("{:x}", h.finalize()));
        let ext = if r.ext.is_empty() { ".bin" } else { &r.ext };
        let fname = r
            .filename
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| format!("reference_{}{}", i + 1, ext));
        if r.mime.starts_with("image/") && raw.len() <= INLINE_IMAGE_MAX {
            items.push(json!({
                "type": "image",
                "mime_type": r.mime,
                "data_base64": r.data_base64,
                "filename": fname,
            }));
        } else {
            let rel = format!("user/files/ref_{}_{}{}", &Uuid::new_v4().simple().to_string()[..12], i + 1, ext);
            upload_chunked(conn, &rel, &raw).await?;
            uploaded.push(rel.clone());
            items.push(json!({
                "type": "file_ref",
                "mime_type": r.mime,
                "path": rel,
                "filename": fname,
            }));
        }
    }
    if !prompt.is_empty() {
        items.push(json!({"type": "text", "text": prompt}));
    }
    Ok((items, hashes, uploaded))
}

/// True only when Muse's `/health` payload confirms zero in-flight turns, subagents, or tool calls.
/// Muse's newer runtime nests active subagents/tool_calls inside `runtime_work.active_count` while
/// leaving top-level `active_turn_count: 0` and `active_subagent_count: null`.
fn is_health_payload_idle(v: &Value) -> bool {
    if v.get("video_publication_in_flight").and_then(|x| x.as_bool()).unwrap_or(false) {
        return false;
    }
    if v.get("root_turn_active").and_then(|x| x.as_bool()).unwrap_or(false) {
        return false;
    }
    if let Some(rw) = v.get("runtime_work") {
        if rw.get("active_count").and_then(|x| x.as_i64()).unwrap_or(0) > 0 {
            return false;
        }
        if rw.get("active_internal").and_then(|x| x.as_i64()).unwrap_or(0) > 0 {
            return false;
        }
        if rw.get("active_user_facing").and_then(|x| x.as_i64()).unwrap_or(0) > 0 {
            return false;
        }
        if let Some(items) = rw.get("items").and_then(|x| x.as_array()) {
            if !items.is_empty() {
                return false;
            }
        }
        if let Some(ch) = rw.get("active_children") {
            for ck in ["subagent", "tool_call", "tracked_subprocess"] {
                if ch.get(ck).and_then(|x| x.as_i64()).unwrap_or(0) > 0 {
                    return false;
                }
            }
        }
    }
    for k in [
        "active_turn_count",
        "active_subagent_count",
        "active_runtime_work_count",
        "active_delivery_count",
        "active_suspend_blocking_runtime_work",
    ] {
        if v.get(k).and_then(|x| x.as_i64()).unwrap_or(0) > 0 {
            return false;
        }
    }
    v.get("active_turn_count").and_then(|x| x.as_i64()) == Some(0)
}

async fn is_daemon_idle(conn: &mut NoiseConn) -> bool {
    let Ok((200, _, body)) = conn.request("GET", "/health", &[], Duration::from_secs(8)).await else {
        return false;
    };
    let Ok(v) = serde_json::from_slice::<Value>(&body) else {
        return false;
    };
    is_health_payload_idle(&v)
}

async fn download_candidate(
    state: &AppState,
    conn: &mut NoiseConn,
    account_id: &str,
    creds: &NoiseCreds,
    proxy: Option<&ProxyConfig>,
    cand: &Candidate,
    expect: &str,
    upload_hashes: &HashSet<String>,
    media_dir: &Path,
    deadline: Instant,
) -> Result<Option<Value>, String> {
    let tmp_name = format!(".rust_dl_{}", Uuid::new_v4().simple());
    let tmp_path = media_dir.join(&tmp_name);
    let encoded_path = utf8_percent_encode(&cand.path, PATH_ENCODE_SET).to_string();
    let dl_url = format!("/fs/raw/{encoded_path}");

    let mut dl_res = None;
    for attempt in 0..2 {
        let rem = deadline.saturating_duration_since(Instant::now());
        if rem.is_zero() {
            let _ = tokio::fs::remove_file(&tmp_path).await;
            return Err("download timed out".into());
        }
        let dl = if expect == "video" && state.download_streams > 1 {
            conn.download_to_file_parallel(
                &dl_url,
                &tmp_path,
                rem.min(Duration::from_secs(180)),
                state.download_streams,
            )
            .await
        } else {
            conn.download_to_file(&dl_url, &tmp_path, rem.min(Duration::from_secs(180)))
                .await
        };
        match dl {
            Ok(r) => {
                dl_res = Some(r);
                break;
            }
            Err(e) => {
                if attempt >= 1 || Instant::now() >= deadline {
                    let _ = tokio::fs::remove_file(&tmp_path).await;
                    return Err(format!("download failed: {e}"));
                }
                let fresh = state.pool.checkout(account_id, proxy, creds, false).await?;
                let old = std::mem::replace(conn, fresh);
                old.close().await;
            }
        }
    }
    let (code, hdrs, byte_len, digest) = dl_res.unwrap();
    if code != 200 || byte_len == 0 {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return Ok(None);
    }
    if upload_hashes.contains(&digest) {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return Ok(None);
    }
    let mime = if !cand.mime.is_empty() {
        cand.mime.clone()
    } else {
        hdrs.get("content-type")
            .map(|s| s.split(';').next().unwrap_or("").trim().to_string())
            .unwrap_or_default()
    };
    let ext = pick_ext(&mime, &cand.path, expect);
    let kind = if VIDEO_EXTS.contains(&ext) { "video" } else { "image" };
    if expect == "video" && kind != "video" {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return Err(format!("Expected video output, got image ({ext})"));
    }
    let filename = format!("{}{}", Uuid::new_v4().simple(), ext);
    let dst = media_dir.join(&filename);
    tokio::fs::rename(&tmp_path, &dst)
        .await
        .map_err(|e| format!("rename media failed: {e}"))?;
    Ok(Some(json!({
        "path": dst.to_string_lossy(),
        "filename": filename,
        "size": byte_len,
        "ext": ext,
        "mime": mime,
        "kind": kind,
        "via": "rust-noise",
        "w": cand.w,
        "h": cand.h,
    })))
}

async fn post_chat_stream(
    state: &AppState,
    conn: &mut NoiseConn,
    account_id: &str,
    creds: &NoiseCreds,
    proxy: Option<&ProxyConfig>,
    items: &[Value],
    session_id: &str,
) -> Result<String, (&'static str, String)> {
    let payload = json!({ "items": items, "session_id": session_id }).to_string();
    for attempt in 0..2 {
        match conn
            .request("POST", "/chat/stream", payload.as_bytes(), Duration::from_secs(30))
            .await
        {
            Ok((code, _, body)) => {
                if !matches!(code, 200 | 201 | 202) {
                    return Err((
                        "fallback",
                        format!("Noise /chat/stream HTTP {code}: {}", String::from_utf8_lossy(&body)),
                    ));
                }
                let first_line = String::from_utf8_lossy(&body)
                    .lines()
                    .next()
                    .unwrap_or("{}")
                    .to_string();
                if let Ok(v) = serde_json::from_str::<Value>(&first_line) {
                    if let Some(sid) = v.get("session_id").and_then(|s| s.as_str()) {
                        return Ok(sid.to_string());
                    }
                }
                return Ok(session_id.to_string());
            }
            Err(e) => {
                if attempt == 0 && conn.reused {
                    match state.pool.checkout(account_id, proxy, creds, false).await {
                        Ok(fresh) => {
                            let old = std::mem::replace(conn, fresh);
                            old.close().await;
                            continue;
                        }
                        Err(ce) => return Err(classify_conn_err(&ce, proxy.is_some())),
                    }
                }
                return Err(classify_conn_err(&e, proxy.is_some()));
            }
        }
    }
    Err(("fallback", "chat/stream retries exhausted".into()))
}

async fn health(State(st): State<Arc<AppState>>) -> Json<Value> {
    Json(json!({
        "status": "ok",
        "engine": "rust-noise-tokio",
        "active_tasks": st.active_tasks.load(Ordering::Relaxed),
        "warm_noise_conns": st.pool.warm_count().await,
    }))
}

async fn evict_account(State(st): State<Arc<AppState>>, Json(req): Json<EvictReq>) -> Json<Value> {
    st.pool.evict(&req.account_id).await;
    Json(json!({"ok": true}))
}

async fn handle_generate(
    State(st): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<GenerateReq>,
) -> Response {
    let rid = resolve_request_id(header_request_id(&headers), &req.request_id);
    let account_id = req.account_id.clone();
    let (tx, rx) = mpsc::channel::<Result<Bytes, std::io::Error>>(64);
    let st_bg = st.clone();
    tokio::spawn(async move {
        st_bg.active_tasks.fetch_add(1, Ordering::Relaxed);
        let _guard = ActiveGuard(st_bg.clone());
        let started = Instant::now();
        eprintln!("[{rid}] generate start account={account_id}");
        match run_generate(st_bg, req, &tx).await {
            Ok(val) => {
                eprintln!(
                    "[{rid}] generate done account={account_id} elapsed_ms={}",
                    started.elapsed().as_millis()
                );
                let _ = send_ndjson(&tx, json!({"type": "result", "ok": true, "result": val})).await;
            }
            Err((kind, msg)) => {
                eprintln!(
                    "[{rid}] generate error account={account_id} kind={kind} elapsed_ms={} message={msg}",
                    started.elapsed().as_millis()
                );
                let _ = send_ndjson(
                    &tx,
                    json!({"type": "error", "ok": false, "error_kind": kind, "message": msg}),
                )
                .await;
            }
        }
    });
    Response::builder()
        .status(StatusCode::OK)
        .header("content-type", "application/x-ndjson")
        .body(Body::from_stream(ReceiverStream(rx)))
        .unwrap()
}

struct ActiveGuard(Arc<AppState>);
impl Drop for ActiveGuard {
    fn drop(&mut self) {
        self.0.active_tasks.fetch_sub(1, Ordering::Relaxed);
    }
}

async fn run_generate(
    st: Arc<AppState>,
    req: GenerateReq,
    tx: &mpsc::Sender<Result<Bytes, std::io::Error>>,
) -> Result<Value, (&'static str, String)> {
    let deadline = Instant::now() + Duration::from_secs_f64(req.timeout.max(5.0));
    let mut progress_sent: u32 = 0;
    let mut status_sent = String::new();
    let media_dir = PathBuf::from(&req.media_dir);
    tokio::fs::create_dir_all(&media_dir)
        .await
        .map_err(|e| ("generation", format!("mkdir media_dir failed: {e}")))?;

    let mut conn = st
        .pool
        .checkout(&req.account_id, req.proxy.as_ref(), &req.creds, true)
        .await
        .map_err(|e| classify_conn_err(&e, req.proxy.is_some()))?;

    let (items, upload_hashes, uploaded_paths) = match prepare_items(&mut conn, &req.prompt, &req.refs).await {
        Ok(v) => v,
        Err(e) => {
            conn.close().await;
            return Err(("generation", e));
        }
    };

    let init_sid = Uuid::new_v4().to_string();
    let session_id = match post_chat_stream(
        &st,
        &mut conn,
        &req.account_id,
        &req.creds,
        req.proxy.as_ref(),
        &items,
        &init_sid,
    )
    .await
    {
        Ok(sid) => sid,
        Err(e) => {
            cleanup_uploads(&mut conn, &uploaded_paths).await;
            conn.close().await;
            return Err(e);
        }
    };

    send_generation_progress(
        tx,
        &mut progress_sent,
        &mut status_sent,
        40,
        "generating",
        None,
    )
    .await;

    let mut seen_paths: HashSet<String> = HashSet::new();
    let t_sent = Instant::now();
    let mut builtin_sent = 0u8;
    let mut sub_sid: Option<u64> = None;
    let mut result: Option<Result<Value, (&'static str, String)>> = None;
    let mut can_reuse = false;

    // 1. Push-first NDJSON subscription (/chat/subscribe)
    let sub_wait = deadline
        .saturating_duration_since(Instant::now())
        .min(Duration::from_secs(15));
    if let Ok(Some((sid, mut nd_buf))) = conn.open_subscribe(&session_id, sub_wait).await {
        sub_sid = Some(sid);
        let mut last_asst_txt = String::new();
        let mut msg_texts: std::collections::HashMap<String, String> = std::collections::HashMap::new();
        let mut task_done_at: Option<Instant> = None;
        let mut pending_media_seen = false;
        let mut last_event_at = Instant::now();
        let mut last_probe_at = Instant::now();

        'push: while Instant::now() < deadline {
            while let Some(nl) = nd_buf.find('\n') {
                let line = nd_buf[..nl].trim().to_string();
                nd_buf.drain(..=nl);
                if line.is_empty() {
                    continue;
                }
                let Ok(obj) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                let evn = obj.get("event").and_then(|v| v.as_str()).unwrap_or("");
                let pl = obj.get("payload").unwrap_or(&Value::Null);

                if evn == "agent.status" {
                    let act = pl
                        .get("activity_code")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    let st_txt = extract_status_text(pl);
                    if st_txt.is_some() || matches!(act.as_str(), "working" | "making_something" | "responding") {
                        let target = if act == "making_something" && progress_sent < 60 {
                            60
                        } else {
                            progress_sent.max(40)
                        };
                        send_generation_progress(
                            tx,
                            &mut progress_sent,
                            &mut status_sent,
                            target,
                            "generating",
                            st_txt.as_deref(),
                        )
                        .await;
                    }
                    continue;
                }
                if evn == "delta.presentation" {
                    let ev_wrap = json!({"event_name": "delta.presentation", "payload": pl});
                    for cand in extract_candidates(&[ev_wrap], &req.expect) {
                        if !seen_paths.insert(cand.path.clone()) {
                            continue;
                        }
                        if let Some(s) = sub_sid.take() {
                            conn.send_reset(s).await;
                        }
                        send_generation_progress(
                            tx,
                            &mut progress_sent,
                            &mut status_sent,
                            80,
                            "fetching",
                            None,
                        )
                        .await;
                        send_generation_progress(
                            tx,
                            &mut progress_sent,
                            &mut status_sent,
                            85,
                            "downloading",
                            None,
                        )
                        .await;
                        match download_candidate(
                            &st,
                            &mut conn,
                            &req.account_id,
                            &req.creds,
                            req.proxy.as_ref(),
                            &cand,
                            &req.expect,
                            &upload_hashes,
                            &media_dir,
                            deadline,
                        )
                        .await
                        {
                            Ok(Some(v)) => {
                                can_reuse = true;
                                result = Some(Ok(v));
                                break 'push;
                            }
                            Ok(None) => {
                                if let Ok(Some((s2, b2))) =
                                    conn.open_subscribe(&session_id, Duration::from_secs(8)).await
                                {
                                    sub_sid = Some(s2);
                                    nd_buf = b2;
                                }
                                break;
                            }
                            Err(e) => {
                                result = Some(Err(("generation", e)));
                                break 'push;
                            }
                        }
                    }
                    if sub_sid.is_none() {
                        break 'push;
                    }
                } else if evn == "delta.text_append" {
                    let mid = pl.get("message_id").and_then(|v| v.as_str()).unwrap_or("");
                    if let Some(t) = pl.get("text").and_then(|v| v.as_str()) {
                        if !mid.is_empty() {
                            let acc = msg_texts.entry(mid.to_string()).or_default();
                            acc.push_str(t);
                            if is_streaming_quota_ready(acc) {
                                let cancel_body = json!({"session_id": session_id}).to_string();
                                let _ = conn.send_req("POST", "/chat/cancel", cancel_body.as_bytes()).await;
                                result = Some(Err(("quota", summarize_model_error(acc, "quota"))));
                                break 'push;
                            }
                        }
                    }
                } else if evn == "delta.message_done" {
                    let mid = pl.get("message_id").and_then(|v| v.as_str()).unwrap_or("");
                    let mut full_txt = extract_done_text(pl);
                    if full_txt.is_empty() {
                        if let Some(acc) = msg_texts.get(mid) {
                            full_txt = acc.trim().to_string();
                        }
                    }
                    if !full_txt.is_empty() {
                        last_asst_txt = full_txt.clone();
                        if is_media_status_pending(&full_txt) {
                            pending_media_seen = true;
                        }
                        let ev_wrap = json!({"event_name": "message.assistant", "display_text": full_txt, "payload": pl});
                        for cand in extract_candidates(&[ev_wrap], &req.expect) {
                            if !seen_paths.insert(cand.path.clone()) {
                                continue;
                            }
                            if let Some(s) = sub_sid.take() {
                                conn.send_reset(s).await;
                            }
                            send_generation_progress(
                                tx,
                                &mut progress_sent,
                                &mut status_sent,
                                80,
                                "fetching",
                                Some(&full_txt),
                            )
                            .await;
                            send_generation_progress(
                                tx,
                                &mut progress_sent,
                                &mut status_sent,
                                85,
                                "downloading",
                                None,
                            )
                            .await;
                            match download_candidate(
                                &st,
                                &mut conn,
                                &req.account_id,
                                &req.creds,
                                req.proxy.as_ref(),
                                &cand,
                                &req.expect,
                                &upload_hashes,
                                &media_dir,
                                deadline,
                            )
                            .await
                            {
                                Ok(Some(v)) => {
                                    can_reuse = true;
                                    result = Some(Ok(v));
                                    break 'push;
                                }
                                Ok(None) => {
                                    if let Ok(Some((s2, b2))) =
                                        conn.open_subscribe(&session_id, Duration::from_secs(8)).await
                                    {
                                        sub_sid = Some(s2);
                                        nd_buf = b2;
                                    }
                                    break;
                                }
                                Err(e) => {
                                    result = Some(Err(("generation", e)));
                                    break 'push;
                                }
                            }
                        }
                        if sub_sid.is_none() {
                            break 'push;
                        }
                        if is_quota_exhausted(&full_txt) {
                            result = Some(Err((
                                "quota",
                                summarize_model_error(&full_txt, "quota"),
                            )));
                            break 'push;
                        }
                        if let Some(refusal) = media_refusal_text(&full_txt, &req.expect) {
                            result = Some(Err(("refusal", summarize_model_error(&refusal, "refusal"))));
                            break 'push;
                        }
                        if req.expect == "video"
                            && builtin_sent < 2
                            && builtin_prompt_re().is_match(&full_txt)
                            && !is_quota_exhausted(&full_txt)
                            && !is_region_blocked(&full_txt)
                            && !is_service_busy(&full_txt)
                        {
                            builtin_sent += 1;
                            let reply = json!({
                                "session_id": session_id,
                                "items": [{"type": "text", "text": "Use the built-in Muse video channel for this generation only."}],
                            })
                            .to_string();
                            let _ = conn.send_req("POST", "/chat/stream", reply.as_bytes()).await;
                            task_done_at = None;
                            last_asst_txt.clear();
                        }
                    }
                } else if evn == "task.status" {
                    let st_val = pl.get("status").and_then(|v| v.as_str()).unwrap_or("");
                    let sub_cnt = pl.get("active_subagent_count").and_then(|v| v.as_i64()).unwrap_or(0);
                    let agent_id = pl.get("agent_id").and_then(|v| v.as_str()).unwrap_or("");
                    let root_id = pl.get("root_agent_id").and_then(|v| v.as_str()).unwrap_or("");
                    // Ignore subagent completion frames when root agent is about to assemble/deliver media.
                    let is_subagent_ev = !agent_id.is_empty() && !root_id.is_empty() && agent_id != root_id;
                    if !is_subagent_ev && matches!(st_val, "completed" | "failed" | "idle") && sub_cnt == 0 {
                        task_done_at = Some(Instant::now());
                    } else if st_val == "running" {
                        task_done_at = None;
                    }
                }
            }

            if let Some(done_at) = task_done_at {
                if !pending_media_seen && !last_asst_txt.is_empty() && done_at.elapsed() >= Duration::from_millis(2500)
                {
                    if let Some(s) = sub_sid.take() {
                        conn.send_reset(s).await;
                    }
                    let hist_path = format!(
                        "/chat/history?limit=25&session_id={}",
                        utf8_percent_encode(&session_id, PATH_ENCODE_SET)
                    );
                    let mut hist_evs: Vec<Value> = Vec::new();
                    if let Ok((200, _, hb)) = conn.request("GET", &hist_path, &[], Duration::from_secs(10)).await {
                        if let Ok(hv) = serde_json::from_slice::<Value>(&hb) {
                            if let Some(evs) = hv.pointer("/result/chat_events").and_then(|v| v.as_array()) {
                                hist_evs = evs.clone();
                                for cand in extract_candidates(evs, &req.expect) {
                                    if seen_paths.insert(cand.path.clone()) {
                                        send_generation_progress(
                                            tx,
                                            &mut progress_sent,
                                            &mut status_sent,
                                            80,
                                            "fetching",
                                            if last_asst_txt.is_empty() { None } else { Some(last_asst_txt.as_str()) },
                                        )
                                        .await;
                                        send_generation_progress(
                                            tx,
                                            &mut progress_sent,
                                            &mut status_sent,
                                            85,
                                            "downloading",
                                            None,
                                        )
                                        .await;
                                        if let Ok(Some(v)) = download_candidate(
                                            &st,
                                            &mut conn,
                                            &req.account_id,
                                            &req.creds,
                                            req.proxy.as_ref(),
                                            &cand,
                                            &req.expect,
                                            &upload_hashes,
                                            &media_dir,
                                            deadline,
                                        )
                                        .await
                                        {
                                            can_reuse = true;
                                            result = Some(Ok(v));
                                            break 'push;
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if is_daemon_idle(&mut conn).await {
                        result = Some(Err(classify_failure(&last_asst_txt, &hist_evs, &req.expect)));
                        break 'push;
                    }
                    break 'push;
                }
                // Even if Muse echoed a pending phrase earlier, fall back to history polling once task.status completed.
                if done_at.elapsed() >= Duration::from_secs(6) {
                    if let Some(s) = sub_sid.take() {
                        conn.send_reset(s).await;
                    }
                    break 'push;
                }
            }

            let rem = deadline.saturating_duration_since(Instant::now());
            if rem.is_zero() {
                break 'push;
            }
            let slice = if task_done_at.is_some() {
                rem.min(Duration::from_secs(2))
            } else {
                rem.min(Duration::from_secs(10))
            };
            match conn.recv_frame(slice).await {
                Ok(ev) => {
                    if Some(ev.stream_id) != sub_sid {
                        continue;
                    }
                    last_event_at = Instant::now();
                    last_probe_at = last_event_at;
                    match ev.kind {
                        ServiceEventKind::BodyChunk(bc) => {
                            if !bc.data.is_empty() {
                                nd_buf.push_str(&String::from_utf8_lossy(&bc.data));
                            }
                            if bc.end_body {
                                sub_sid = None;
                                break 'push;
                            }
                        }
                        ServiceEventKind::Reset(_) => {
                            sub_sid = None;
                            break 'push;
                        }
                        _ => {}
                    }
                }
                Err(e) if e == "timeout" => {
                    if last_event_at.elapsed() >= Duration::from_secs(30) {
                        if let Some(s) = sub_sid.take() {
                            conn.send_reset(s).await;
                        }
                        break 'push;
                    }
                    if last_probe_at.elapsed() >= Duration::from_secs(12) {
                        last_probe_at = Instant::now();
                        match conn.probe_alive(rem.min(Duration::from_secs(6))).await {
                            Ok(Some(ev)) => {
                                if Some(ev.stream_id) == sub_sid {
                                    last_event_at = Instant::now();
                                    match ev.kind {
                                        ServiceEventKind::BodyChunk(bc) => {
                                            if !bc.data.is_empty() {
                                                nd_buf.push_str(&String::from_utf8_lossy(&bc.data));
                                            }
                                            if bc.end_body {
                                                sub_sid = None;
                                                break 'push;
                                            }
                                        }
                                        ServiceEventKind::Reset(_) => {
                                            sub_sid = None;
                                            break 'push;
                                        }
                                        _ => {}
                                    }
                                }
                            }
                            Ok(None) => continue,
                            Err(_) => {
                                sub_sid = None;
                                if let Ok(fresh) = st.pool.checkout(&req.account_id, req.proxy.as_ref(), &req.creds, false).await {
                                    let old = std::mem::replace(&mut conn, fresh);
                                    old.close().await;
                                }
                                break 'push;
                            }
                        }
                    }
                    continue;
                }
                Err(_) => {
                    sub_sid = None;
                    if let Ok(fresh) = st.pool.checkout(&req.account_id, req.proxy.as_ref(), &req.creds, false).await {
                        let old = std::mem::replace(&mut conn, fresh);
                        old.close().await;
                    }
                    break 'push;
                }
            }
        }
    }

    // 2. History polling fallback if subscription ended early or failed
    if result.is_none() {
        let mut last_txt = String::new();
        let mut last_msg_id = String::new();
        let mut txt_stable = 0u32;
        let mut quota_stable = 0u32;
        let mut refusal_stable = 0u32;
        let mut reconnects = 0u32;
        let mut first_poll = true;
        let hist_path = format!(
            "/chat/history?limit=25&session_id={}",
            utf8_percent_encode(&session_id, PATH_ENCODE_SET)
        );

        while Instant::now() < deadline {
            if first_poll {
                first_poll = false;
            } else {
                tokio::time::sleep(Duration::from_secs(2)).await;
            }
            let rem = deadline.saturating_duration_since(Instant::now());
            if rem.is_zero() {
                break;
            }
            let resp = conn
                .request("GET", &hist_path, &[], rem.min(Duration::from_secs(15)))
                .await;
            let (h_code, _, h_body) = match resp {
                Ok(r) => {
                    reconnects = 0;
                    r
                }
                Err(e) => {
                    reconnects += 1;
                    if reconnects > 4 || Instant::now() >= deadline {
                        result = Some(Err(("generation", format!("Lost connection to Muse VM session: {e}"))));
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(2000)).await;
                    match st.pool.checkout(&req.account_id, req.proxy.as_ref(), &req.creds, false).await {
                        Ok(fresh) => {
                            let old = std::mem::replace(&mut conn, fresh);
                            old.close().await;
                            first_poll = true;
                            continue;
                        }
                        Err(ce) => {
                            if reconnects >= 4 || Instant::now() >= deadline {
                                result = Some(Err(("generation", format!("Failed to reconnect to Muse VM session: {ce}"))));
                                break;
                            }
                            continue;
                        }
                    }
                }
            };
            let elapsed = t_sent.elapsed().as_secs_f64();
            if h_code == 404 {
                if elapsed > 30.0 {
                    result = Some(Err(("generation", "Muse did not create generation session (404)".into())));
                    break;
                }
                continue;
            }
            if h_code != 200 {
                continue;
            }
            let Ok(hv) = serde_json::from_slice::<Value>(&h_body) else {
                continue;
            };
            let Some(evs) = hv.pointer("/result/chat_events").and_then(|v| v.as_array()) else {
                continue;
            };
            let mut found = false;
            for cand in extract_candidates(evs, &req.expect) {
                if !seen_paths.insert(cand.path.clone()) {
                    continue;
                }
                send_generation_progress(
                    tx,
                    &mut progress_sent,
                    &mut status_sent,
                    80,
                    "fetching",
                    None,
                )
                .await;
                send_generation_progress(
                    tx,
                    &mut progress_sent,
                    &mut status_sent,
                    85,
                    "downloading",
                    None,
                )
                .await;
                match download_candidate(
                    &st,
                    &mut conn,
                    &req.account_id,
                    &req.creds,
                    req.proxy.as_ref(),
                    &cand,
                    &req.expect,
                    &upload_hashes,
                    &media_dir,
                    deadline,
                )
                .await
                {
                    Ok(Some(v)) => {
                        can_reuse = true;
                        result = Some(Ok(v));
                        found = true;
                        break;
                    }
                    Ok(None) => {}
                    Err(e) => {
                        result = Some(Err(("generation", e)));
                        found = true;
                        break;
                    }
                }
            }
            if found {
                break;
            }

            let asst: Vec<&Value> = evs
                .iter()
                .filter(|e| e.get("event_name").and_then(|x| x.as_str()) == Some("message.assistant"))
                .collect();
            let Some(latest) = asst.last() else {
                continue;
            };
            let cur_mid = latest.get("message_id").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let cur_txt = latest
                .get("display_text")
                .or_else(|| latest.pointer("/payload/display_text"))
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let ready = latest.get("display_text_ready").and_then(|x| x.as_bool()).unwrap_or(false);
            if cur_txt.is_empty() {
                continue;
            }
            send_generation_progress(
                tx,
                &mut progress_sent,
                &mut status_sent,
                60,
                "generating",
                Some(&cur_txt),
            )
            .await;
            if cur_txt == last_txt && cur_mid == last_msg_id {
                txt_stable += 1;
            } else {
                last_txt = cur_txt.clone();
                last_msg_id = cur_mid;
                txt_stable = 0;
                quota_stable = 0;
                refusal_stable = 0;
            }
            if !ready {
                continue;
            }
            if req.expect == "video"
                && builtin_sent < 2
                && txt_stable >= 2
                && builtin_prompt_re().is_match(&cur_txt)
                && !is_quota_exhausted(&cur_txt)
                && !is_region_blocked(&cur_txt)
                && !is_service_busy(&cur_txt)
            {
                builtin_sent += 1;
                let reply = json!({
                    "session_id": session_id,
                    "items": [{"type": "text", "text": "Use the built-in Muse video channel for this generation only."}],
                })
                .to_string();
                let _ = conn.request("POST", "/chat/stream", reply.as_bytes(), Duration::from_secs(20)).await;
                last_txt.clear();
                txt_stable = 0;
                continue;
            }
            if is_quota_exhausted(&cur_txt) {
                quota_stable += 1;
                if quota_stable >= 2 && elapsed > 4.0 {
                    result = Some(Err((
                        "quota",
                        summarize_model_error(&cur_txt, "quota"),
                    )));
                    break;
                }
                continue;
            }
            if let Some(refusal) = media_refusal_text(&cur_txt, &req.expect) {
                refusal_stable += 1;
                if refusal_stable >= 3 && elapsed > 6.0 {
                    result = Some(Err(("refusal", summarize_model_error(&refusal, "refusal"))));
                    break;
                }
                continue;
            }
            let settled = !is_media_status_pending(&cur_txt) && txt_stable >= 6 && elapsed > 8.0;
            if settled && is_daemon_idle(&mut conn).await {
                result = Some(Err(classify_failure(&cur_txt, evs, &req.expect)));
                break;
            }
        }
    }

    if let Some(s) = sub_sid {
        conn.send_reset(s).await;
        can_reuse = false;
    }
    cleanup_uploads(&mut conn, &uploaded_paths).await;
    if can_reuse {
        st.pool.checkin(&req.account_id, req.proxy.as_ref(), conn).await;
    } else {
        conn.close().await;
    }
    result.unwrap_or_else(|| Err(("generation", "Generation timed out with no output media".into())))
}

async fn cleanup_uploads(conn: &mut NoiseConn, paths: &[String]) {
    for p in paths {
        let body = json!({"path": p, "recursive": false}).to_string();
        let _ = conn.request("POST", "/fs/delete", body.as_bytes(), Duration::from_secs(10)).await;
    }
}

async fn handle_chat_stream(
    State(st): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<ChatReq>,
) -> Response {
    let rid = resolve_request_id(header_request_id(&headers), &req.request_id);
    let account_id = req.account_id.clone();
    let (tx, rx) = mpsc::channel::<Result<Bytes, std::io::Error>>(64);
    let st_bg = st.clone();
    tokio::spawn(async move {
        st_bg.active_tasks.fetch_add(1, Ordering::Relaxed);
        let _guard = ActiveGuard(st_bg.clone());
        let started = Instant::now();
        eprintln!("[{rid}] chat start account={account_id}");
        run_chat_stream(st_bg.clone(), req, tx).await;
        eprintln!(
            "[{rid}] chat done account={account_id} elapsed_ms={}",
            started.elapsed().as_millis()
        );
    });
    let stream = ReceiverStream(rx);
    Response::builder()
        .status(StatusCode::OK)
        .header("content-type", "application/x-ndjson")
        .body(Body::from_stream(stream))
        .unwrap()
}

async fn send_ndjson(tx: &mpsc::Sender<Result<Bytes, std::io::Error>>, val: Value) -> bool {
    let mut line = val.to_string();
    line.push('\n');
    tx.send(Ok(Bytes::from(line))).await.is_ok()
}

fn is_commentary_payload(pl: &Value) -> bool {
    let Some(meta) = pl.get("metadata").and_then(|v| v.as_object()) else {
        return false;
    };
    meta.get("message_kind").and_then(|v| v.as_str()) == Some("commentary")
        || meta.get("recipient").and_then(|v| v.as_str()) == Some("commentary")
}

fn normalize_for_similarity(text: &str) -> String {
    text.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

fn similarity_bigrams(value: &str) -> HashSet<String> {
    let chars: Vec<char> = value.chars().collect();
    let mut set = HashSet::new();
    for window in chars.windows(2) {
        set.insert(window.iter().collect::<String>());
    }
    set
}

fn is_near_duplicate_message(candidate: &str, previous: &str) -> bool {
    let a = normalize_for_similarity(candidate);
    let b = normalize_for_similarity(previous);
    if a.is_empty() || b.is_empty() {
        return false;
    }
    if a == b {
        return true;
    }
    let a_len = a.chars().count();
    let b_len = b.chars().count();
    let (shorter, longer) = if a_len <= b_len { (a.as_str(), b.as_str()) } else { (b.as_str(), a.as_str()) };
    let shorter_len = a_len.min(b_len);
    let longer_len = a_len.max(b_len);
    if shorter_len < 8 {
        return false;
    }
    if longer.contains(shorter) {
        return true;
    }
    if longer_len as f64 / shorter_len as f64 > 2.5 {
        return false;
    }
    let ba = similarity_bigrams(&a);
    let bb = similarity_bigrams(&b);
    if ba.is_empty() || bb.is_empty() {
        return false;
    }
    let intersection = ba.intersection(&bb).count() as f64;
    let containment = intersection / ba.len().min(bb.len()) as f64;
    let prefix = a.chars().zip(b.chars()).take_while(|(x, y)| x == y).count();
    (prefix >= 6 && containment >= 0.4) || containment >= 0.75
}

fn is_duplicate_message(candidate: &str, previous: &[String]) -> bool {
    let text = candidate.trim();
    if text.is_empty() {
        return true;
    }
    previous.iter().any(|item| is_near_duplicate_message(text, item))
}

fn flush_held_message(
    held_mid: &mut String,
    held_text: &mut String,
    merged_text: &str,
    emitted: &mut Vec<String>,
    has_sent: bool,
) -> Vec<String> {
    let original = std::mem::take(held_text);
    held_mid.clear();
    if original.trim().is_empty() {
        return Vec::new();
    }
    let mut baselines: Vec<String> = Vec::new();
    if !merged_text.is_empty() {
        baselines.push(merged_text.to_string());
    }
    baselines.extend(emitted.iter().cloned());
    if is_duplicate_message(&original, &baselines) {
        return Vec::new();
    }
    emitted.push(original.clone());
    if has_sent {
        vec!["\n\n".to_string(), original]
    } else {
        vec![original]
    }
}

fn extract_status_text(pl: &Value) -> Option<String> {
    let text = pl.get("activity_text").and_then(|v| v.as_str()).unwrap_or("").trim();
    if text.is_empty() {
        return None;
    }
    let low = text.to_ascii_lowercase();
    if matches!(low.as_str(), "is working" | "is responding" | "working" | "responding" | "thinking") {
        return None;
    }
    let code = pl.get("activity_code").and_then(|v| v.as_str()).unwrap_or("").trim().to_ascii_lowercase();
    if matches!(code.as_str(), "online" | "idle") {
        return None;
    }
    Some(text.to_string())
}

fn sanitize_status_text(text: &str) -> Option<String> {
    let clean = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = clean.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.chars().take(120).collect())
}

async fn send_generation_progress(
    tx: &mpsc::Sender<Result<Bytes, std::io::Error>>,
    last_progress: &mut u32,
    last_status: &mut String,
    progress: u32,
    stage: &str,
    text: Option<&str>,
) {
    let clean = text.and_then(sanitize_status_text);
    let status_changed = match &clean {
        Some(s) => s != last_status,
        None => false,
    };
    if progress <= *last_progress && !status_changed {
        return;
    }
    if progress > *last_progress {
        *last_progress = progress;
    }
    if let Some(s) = clean {
        if *last_status != s {
            *last_status = s;
        }
    }
    let mut ev = json!({"type": "progress", "progress": *last_progress, "stage": stage});
    if !last_status.is_empty() {
        ev["status_text"] = json!(last_status);
    }
    let _ = send_ndjson(tx, ev).await;
}

const CHAT_TAIL_GRACE: Duration = Duration::from_millis(800);

fn chat_tail_ready(done_elapsed: Option<Duration>, active_subagents: i64, has_output: bool) -> bool {
    has_output && active_subagents <= 0 && matches!(done_elapsed, Some(d) if d >= CHAT_TAIL_GRACE)
}

fn collect_chat_media(
    ev_wrap: &Value,
    enabled: bool,
    seen_media: &mut HashSet<String>,
    pending_media: &mut Vec<(&'static str, Candidate)>,
) {
    if !enabled {
        return;
    }
    let slice = std::slice::from_ref(ev_wrap);
    for expect in ["video", "image"] {
        for cand in extract_candidates(slice, expect) {
            if seen_media.insert(cand.path.clone()) {
                pending_media.push((expect, cand));
            }
        }
    }
}

async fn run_chat_stream(
    st: Arc<AppState>,
    req: ChatReq,
    tx: mpsc::Sender<Result<Bytes, std::io::Error>>,
) {
    let deadline = Instant::now() + Duration::from_secs_f64(req.timeout.max(5.0));
    let mut conn = match st
        .pool
        .checkout(&req.account_id, req.proxy.as_ref(), &req.creds, true)
        .await
    {
        Ok(c) => c,
        Err(e) => {
            let (kind, msg) = classify_conn_err(&e, req.proxy.is_some());
            let _ = send_ndjson(&tx, json!({"type": "error", "error_kind": kind, "message": msg})).await;
            return;
        }
    };

    let (items, upload_hashes, uploaded_paths) = match prepare_items(&mut conn, &req.prompt, &req.refs).await {
        Ok(v) => v,
        Err(e) => {
            conn.close().await;
            let _ = send_ndjson(&tx, json!({"type": "error", "error_kind": "generation", "message": e})).await;
            return;
        }
    };

    let init_sid = req
        .session_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let mut max_seq = req.baseline_seq;
    let session_id = match post_chat_stream(
        &st,
        &mut conn,
        &req.account_id,
        &req.creds,
        req.proxy.as_ref(),
        &items,
        &init_sid,
    )
    .await
    {
        Ok(s) => s,
        Err((kind, msg)) => {
            cleanup_uploads(&mut conn, &uploaded_paths).await;
            conn.close().await;
            let _ = send_ndjson(&tx, json!({"type": "error", "error_kind": kind, "message": msg})).await;
            return;
        }
    };

    let media_dir_opt: Option<PathBuf> = {
        let trimmed = req.media_dir.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(PathBuf::from(trimmed))
        }
    };
    let collect_enabled = media_dir_opt.is_some();
    let mut seen_media: HashSet<String> = HashSet::new();
    let mut pending_media: Vec<(&'static str, Candidate)> = Vec::new();

    let mut sent = String::new();
    let mut sub_sid: Option<u64> = None;
    let mut can_reuse = false;
    let mut finished = false;
    let mut tail_done_at: Option<Instant> = None;
    let mut active_subagents: i64 = 0;

    let sub_wait = deadline
        .saturating_duration_since(Instant::now())
        .min(Duration::from_secs(15));
    if let Ok(Some((sid, mut nd_buf))) = conn.open_subscribe(&session_id, sub_wait).await {
        sub_sid = Some(sid);
        let mut merged_mid = String::new();
        let mut merged_text = String::new();
        let mut held_mid = String::new();
        let mut held_text = String::new();
        let mut emitted_messages: Vec<String> = Vec::new();
        let mut skipped_ids: HashSet<String> = HashSet::new();
        let mut last_status = String::new();
        let mut last_probe_at = Instant::now();
        // 上游 Muse 偶发静默丢消息：首条回复（文本）前若 60 秒无任何事件，
        // 主动失败以便上层 safe_chat_stream 立即换新会话重试，避免白等整个 300 秒。
        let mut last_activity_at = Instant::now();
        let first_reply_timeout = Duration::from_secs_f64(req.timeout.max(5.0).min(60.0));
        'push: while Instant::now() < deadline {
            if sent.is_empty() && held_text.is_empty() && last_activity_at.elapsed() >= first_reply_timeout {
                break 'push;
            }
            if tx.is_closed() {
                let _ = conn
                    .request("POST", "/chat/cancel", json!({"session_id": session_id}).to_string().as_bytes(), Duration::from_secs(5))
                    .await;
                finished = true;
                break;
            }
            while let Some(nl) = nd_buf.find('\n') {
                let line = nd_buf[..nl].trim().to_string();
                nd_buf.drain(..=nl);
                if line.is_empty() {
                    continue;
                }
                let Ok(obj) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                let evn = obj.get("event").and_then(|v| v.as_str()).unwrap_or("");
                if let Some(s) = obj.get("seq").and_then(|v| v.as_i64()) {
                    if s > max_seq {
                        max_seq = s;
                    }
                    if req.baseline_seq > 0 && s > 0 && s <= req.baseline_seq {
                        continue;
                    }
                }
                let pl = obj.get("payload").unwrap_or(&Value::Null);
                if evn == "delta.presentation" {
                    let ev_wrap = json!({"event_name": "delta.presentation", "payload": pl});
                    collect_chat_media(&ev_wrap, collect_enabled, &mut seen_media, &mut pending_media);
                    continue;
                }
                if evn == "agent.status" {
                    if let Some(st_txt) = extract_status_text(pl) {
                        if st_txt != last_status {
                            last_status = st_txt.clone();
                            let _ = send_ndjson(&tx, json!({"type": "reasoning", "text": st_txt})).await;
                        }
                    }
                    continue;
                }
                let mid = pl.get("message_id").and_then(|v| v.as_str()).unwrap_or("");
                let is_comm = is_commentary_payload(pl);
                if evn == "delta.message_start" {
                    let role = pl.get("role").and_then(|v| v.as_str()).unwrap_or("");
                    if !mid.is_empty() && (is_comm || role.eq_ignore_ascii_case("user")) {
                        skipped_ids.insert(mid.to_string());
                    } else if !is_comm {
                        tail_done_at = None;
                    }
                    continue;
                }
                if evn == "delta.text_append" {
                    if is_comm || (!mid.is_empty() && skipped_ids.contains(mid)) {
                        if !mid.is_empty() {
                            skipped_ids.insert(mid.to_string());
                        }
                        if is_comm {
                            if let Some(piece) = pl.get("text").and_then(|v| v.as_str()) {
                                if !piece.is_empty() {
                                    let _ = send_ndjson(&tx, json!({"type": "reasoning", "text": piece})).await;
                                }
                            }
                        }
                        continue;
                    }
                    if let Some(piece) = pl.get("text").and_then(|v| v.as_str()) {
                        if !piece.is_empty() {
                            tail_done_at = None;
                            let is_first_message = merged_mid.is_empty()
                                && merged_text.is_empty()
                                && emitted_messages.is_empty()
                                && held_mid.is_empty();
                            if is_first_message {
                                merged_mid = mid.to_string();
                                merged_text.push_str(piece);
                                sent.push_str(piece);
                                if !send_ndjson(&tx, json!({"type": "delta", "text": piece})).await {
                                    finished = true;
                                    break 'push;
                                }
                            } else if mid.is_empty() || mid == merged_mid {
                                merged_text.push_str(piece);
                                sent.push_str(piece);
                                if !send_ndjson(&tx, json!({"type": "delta", "text": piece})).await {
                                    finished = true;
                                    break 'push;
                                }
                            } else {
                                // 同一轮里的新 message_id 先缓存，message_done 时与已输出
                                // 内容比对，重复回复直接丢弃。
                                if !held_mid.is_empty() && mid != held_mid {
                                    let pieces = flush_held_message(
                                        &mut held_mid,
                                        &mut held_text,
                                        &merged_text,
                                        &mut emitted_messages,
                                        !sent.is_empty(),
                                    );
                                    let mut send_failed = false;
                                    for out_piece in pieces {
                                        sent.push_str(&out_piece);
                                        if !send_ndjson(&tx, json!({"type": "delta", "text": out_piece})).await {
                                            send_failed = true;
                                            break;
                                        }
                                    }
                                    if send_failed {
                                        finished = true;
                                        break 'push;
                                    }
                                }
                                held_mid = mid.to_string();
                                held_text.push_str(piece);
                            }
                        }
                    }
                } else if evn == "delta.message_done" || evn == "message.assistant" {
                    if is_comm || (!mid.is_empty() && skipped_ids.contains(mid)) {
                        if !mid.is_empty() {
                            skipped_ids.insert(mid.to_string());
                        }
                        continue;
                    }
                    let full = extract_done_text(pl);
                    let ev_wrap = json!({"event_name": "message.assistant", "display_text": full, "payload": pl});
                    collect_chat_media(&ev_wrap, collect_enabled, &mut seen_media, &mut pending_media);
                    if !held_mid.is_empty() && mid == held_mid {
                        if held_text.is_empty() && !full.is_empty() {
                            held_text = full.clone();
                        }
                        let pieces = flush_held_message(
                            &mut held_mid,
                            &mut held_text,
                            &merged_text,
                            &mut emitted_messages,
                            !sent.is_empty(),
                        );
                        let mut send_failed = false;
                        for out_piece in pieces {
                            sent.push_str(&out_piece);
                            if !send_ndjson(&tx, json!({"type": "delta", "text": out_piece})).await {
                                send_failed = true;
                                break;
                            }
                        }
                        if send_failed {
                            finished = true;
                            break 'push;
                        }
                    } else if !full.is_empty() && sent.is_empty() {
                        merged_mid = mid.to_string();
                        merged_text = full.clone();
                        sent = full.clone();
                        let _ = send_ndjson(&tx, json!({"type": "delta", "text": full})).await;
                    } else if !mid.is_empty() && !merged_mid.is_empty() && mid != merged_mid && !full.is_empty() {
                        let mut baselines: Vec<String> = Vec::new();
                        if !merged_text.is_empty() {
                            baselines.push(merged_text.clone());
                        }
                        baselines.extend(emitted_messages.iter().cloned());
                        if !is_duplicate_message(&full, &baselines) {
                            emitted_messages.push(full.clone());
                            let mut failed = false;
                            if !sent.is_empty() {
                                sent.push_str("\n\n");
                                if !send_ndjson(&tx, json!({"type": "delta", "text": "\n\n"})).await {
                                    failed = true;
                                }
                            }
                            if !failed {
                                sent.push_str(&full);
                                if !send_ndjson(&tx, json!({"type": "delta", "text": full})).await {
                                    failed = true;
                                }
                            }
                            if failed {
                                finished = true;
                                break 'push;
                            }
                        }
                    }
                    let agent_id = pl.get("agent_id").and_then(|v| v.as_str()).unwrap_or("");
                    let root_id = pl.get("root_agent_id").and_then(|v| v.as_str()).unwrap_or("");
                    let is_subagent_ev = !agent_id.is_empty() && !root_id.is_empty() && agent_id != root_id;
                    if let Some(cnt) = pl.get("active_subagent_count").and_then(|v| v.as_i64()) {
                        active_subagents = cnt.max(0);
                    }
                    if !is_subagent_ev && (!sent.is_empty() || !pending_media.is_empty()) && active_subagents <= 0 {
                        // Assistant message complete: short grace keeps trailing frames, then finish
                        // without waiting 8-11s for the late root task.status event.
                        tail_done_at = Some(Instant::now());
                    }
                } else if evn == "task.status" {
                    let st_val = pl.get("status").and_then(|v| v.as_str()).unwrap_or("");
                    let sub_cnt = pl.get("active_subagent_count").and_then(|v| v.as_i64()).unwrap_or(0);
                    let agent_id = pl.get("agent_id").and_then(|v| v.as_str()).unwrap_or("");
                    let root_id = pl.get("root_agent_id").and_then(|v| v.as_str()).unwrap_or("");
                    let is_subagent_ev = !agent_id.is_empty() && !root_id.is_empty() && agent_id != root_id;
                    if !is_subagent_ev {
                        active_subagents = sub_cnt.max(0);
                    }
                    if !is_subagent_ev && matches!(st_val, "completed" | "failed" | "idle") && sub_cnt == 0 {
                        let pieces = flush_held_message(
                            &mut held_mid,
                            &mut held_text,
                            &merged_text,
                            &mut emitted_messages,
                            !sent.is_empty(),
                        );
                        for out_piece in pieces {
                            sent.push_str(&out_piece);
                            let _ = send_ndjson(&tx, json!({"type": "delta", "text": out_piece})).await;
                        }
                        if let Some(s) = sub_sid.take() {
                            conn.send_reset(s).await;
                        }
                        if !sent.is_empty() || !pending_media.is_empty() {
                            can_reuse = true;
                            finished = true;
                        }
                        break 'push;
                    }
                }
            }
            if let Some(done_at) = tail_done_at {
                if chat_tail_ready(
                    Some(done_at.elapsed()),
                    active_subagents,
                    !sent.is_empty() || !pending_media.is_empty(),
                ) {
                    if let Some(s) = sub_sid.take() {
                        conn.send_reset(s).await;
                    }
                    can_reuse = true;
                    finished = true;
                    break 'push;
                }
            }
            let rem = deadline.saturating_duration_since(Instant::now());
            if rem.is_zero() {
                break;
            }
            let wait_slice = if tail_done_at.is_some() {
                rem.min(Duration::from_millis(200))
            } else {
                rem.min(Duration::from_secs(2))
            };
            match conn.recv_frame(wait_slice).await {
                Ok(ev) => {
                    if Some(ev.stream_id) != sub_sid {
                        continue;
                    }
                    last_probe_at = Instant::now();
                    last_activity_at = Instant::now();
                    match ev.kind {
                        ServiceEventKind::BodyChunk(bc) => {
                            if !bc.data.is_empty() {
                                nd_buf.push_str(&String::from_utf8_lossy(&bc.data));
                            }
                            if bc.end_body {
                                sub_sid = None;
                                if !sent.is_empty() || !pending_media.is_empty() {
                                    can_reuse = true;
                                    finished = true;
                                }
                                break 'push;
                            }
                        }
                        ServiceEventKind::Reset(_) => {
                            sub_sid = None;
                            if !sent.is_empty() || !pending_media.is_empty() {
                                finished = true;
                            }
                            break 'push;
                        }
                        _ => {}
                    }
                }
                Err(e) if e == "timeout" => {
                    if last_probe_at.elapsed() >= Duration::from_secs(12) {
                        last_probe_at = Instant::now();
                        match conn.probe_alive(rem.min(Duration::from_secs(6))).await {
                            Ok(Some(ev)) => {
                                if Some(ev.stream_id) == sub_sid {
                                    last_activity_at = Instant::now();
                                    match ev.kind {
                                        ServiceEventKind::BodyChunk(bc) => {
                                            if !bc.data.is_empty() {
                                                nd_buf.push_str(&String::from_utf8_lossy(&bc.data));
                                            }
                                            if bc.end_body {
                                                sub_sid = None;
                                                if !sent.is_empty() || !pending_media.is_empty() {
                                                    can_reuse = true;
                                                    finished = true;
                                                }
                                                break 'push;
                                            }
                                        }
                                        ServiceEventKind::Reset(_) => {
                                            sub_sid = None;
                                            if !sent.is_empty() || !pending_media.is_empty() {
                                                finished = true;
                                            }
                                            break 'push;
                                        }
                                        _ => {}
                                    }
                                }
                            }
                            Ok(None) => continue,
                            Err(_) => {
                                sub_sid = None;
                                if !sent.is_empty() || !pending_media.is_empty() {
                                    finished = true;
                                }
                                break 'push;
                            }
                        }
                    }
                    continue;
                }
                Err(_) => {
                    sub_sid = None;
                    if !sent.is_empty() || !pending_media.is_empty() {
                        finished = true;
                    }
                    break 'push;
                }
            }
        }
        // Flush a held follow-up message that never received message_done before the stream ended.
        let pieces = flush_held_message(
            &mut held_mid,
            &mut held_text,
            &merged_text,
            &mut emitted_messages,
            !sent.is_empty(),
        );
        for out_piece in pieces {
            sent.push_str(&out_piece);
            let _ = send_ndjson(&tx, json!({"type": "delta", "text": out_piece})).await;
        }
    }

    // If Muse said media generation is in progress inside chat, wait while daemon is still working
    // and collect any late delta.presentation / assistant media from history before closing.
    if let Some(ref mdir) = media_dir_opt {
        if let Some(s) = sub_sid.take() {
            conn.send_reset(s).await;
            can_reuse = false;
        }
        let is_err_reply =
            is_quota_exhausted(&sent) || is_region_blocked(&sent) || is_service_busy(&sent);
        if pending_media.is_empty()
            && !tx.is_closed()
            && !is_err_reply
            && is_media_status_pending(&sent)
        {
            let hist_path = format!(
                "/chat/history?limit=25&session_id={}",
                utf8_percent_encode(&session_id, PATH_ENCODE_SET)
            );
            let mut idle_polls = 0u32;
            let mut hist_fail = 0u32;
            while Instant::now() < deadline && !tx.is_closed() {
                if let Ok((200, _, hb)) = conn.request("GET", &hist_path, &[], Duration::from_secs(10)).await {
                    hist_fail = 0;
                    if let Ok(hv) = serde_json::from_slice::<Value>(&hb) {
                        if let Some(evs) = hv.pointer("/result/chat_events").and_then(|v| v.as_array()) {
                            for ev in evs {
                                let eseq = ev.get("seq").and_then(|v| v.as_i64()).unwrap_or(0);
                                if eseq > max_seq {
                                    max_seq = eseq;
                                }
                                if req.baseline_seq > 0 && eseq > 0 && eseq <= req.baseline_seq {
                                    continue;
                                }
                                collect_chat_media(ev, collect_enabled, &mut seen_media, &mut pending_media);
                            }
                        }
                    }
                } else {
                    hist_fail += 1;
                    if hist_fail >= 3 {
                        break;
                    }
                }
                if !pending_media.is_empty() {
                    break;
                }
                if is_daemon_idle(&mut conn).await {
                    idle_polls += 1;
                    if idle_polls >= 2 {
                        break;
                    }
                } else {
                    idle_polls = 0;
                }
                tokio::time::sleep(Duration::from_secs(2)).await;
            }
        }
        if !pending_media.is_empty() && !tx.is_closed() && tokio::fs::create_dir_all(mdir).await.is_ok() {
            for (expect, cand) in &pending_media {
                if tx.is_closed() || Instant::now() >= deadline {
                    break;
                }
                if let Ok(Some(v)) = download_candidate(
                    &st,
                    &mut conn,
                    &req.account_id,
                    &req.creds,
                    req.proxy.as_ref(),
                    cand,
                    expect,
                    &upload_hashes,
                    mdir,
                    deadline,
                )
                .await
                {
                    let _ = send_ndjson(
                        &tx,
                        json!({
                            "type": "media",
                            "filename": v["filename"],
                            "kind": v["kind"],
                            "mime": v["mime"],
                            "size": v["size"],
                        }),
                    )
                    .await;
                    finished = true;
                }
            }
        }
    }

    if !finished && sent.is_empty() {
        let _ = send_ndjson(
            &tx,
            json!({"type": "error", "error_kind": "generation", "message": "Timed out waiting for Muse reply"}),
        )
        .await;
    } else if !tx.is_closed() {
        let _ = send_ndjson(&tx, json!({"type": "done", "session_id": session_id, "seq": max_seq})).await;
    }

    if let Some(s) = sub_sid {
        conn.send_reset(s).await;
        can_reuse = false;
    }
    cleanup_uploads(&mut conn, &uploaded_paths).await;
    if can_reuse {
        st.pool.checkin(&req.account_id, req.proxy.as_ref(), conn).await;
    } else {
        conn.close().await;
    }
}

async fn handle_delete_session(
    State(st): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<DeleteSessionReq>,
) -> Json<Value> {
    let rid = resolve_request_id(header_request_id(&headers), &req.request_id);
    let started = Instant::now();
    eprintln!("[{rid}] session delete start account={}", req.account_id);
    let mut conn = match st
        .pool
        .checkout(&req.account_id, req.proxy.as_ref(), &req.creds, true)
        .await
    {
        Ok(c) => c,
        Err(e) => {
            eprintln!("[{rid}] session delete checkout error account={}", req.account_id);
            return Json(json!({"ok": false, "message": e}));
        }
    };
    let timeout = Duration::from_secs_f64(req.timeout.max(3.0));
    let body = json!({"method": "/api/session/delete", "session_id": req.session_id}).to_string();
    let mut deleted = false;
    let mut can_reuse = false;
    for attempt in 0..3 {
        match conn.request("POST", "/api/session/delete", body.as_bytes(), timeout).await {
            Ok((code, _, _)) if (200..300).contains(&code) => {
                deleted = true;
                can_reuse = true;
                break;
            }
            Ok((409, _, _)) if attempt < 2 => {
                tokio::time::sleep(Duration::from_millis(500)).await;
            }
            Ok((code, _, _)) => {
                can_reuse = code < 500;
                break;
            }
            Err(_) => break,
        }
    }
    if can_reuse {
        st.pool.checkin(&req.account_id, req.proxy.as_ref(), conn).await;
    } else {
        conn.close().await;
    }
    eprintln!(
        "[{rid}] session delete done account={} ok={deleted} elapsed_ms={}",
        req.account_id,
        started.elapsed().as_millis()
    );
    Json(json!({"ok": deleted}))
}

#[tokio::main]
async fn main() {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let bind = std::env::var("MUSE_RUST_BIND").unwrap_or_else(|_| "127.0.0.1:18619".to_string());
    let addr: SocketAddr = bind.parse().expect("invalid MUSE_RUST_BIND");
    let download_streams = std::env::var("MUSE2API_RUST_DOWNLOAD_STREAMS")
        .ok()
        .and_then(|v| v.trim().parse::<usize>().ok())
        .unwrap_or(4)
        .clamp(1, 8);
    let state = Arc::new(AppState {
        pool: NoisePool::new(),
        active_tasks: AtomicUsize::new(0),
        download_streams,
    });

    let app = Router::new()
        .route("/health", get(health))
        .route("/v1/generate", post(handle_generate))
        .route("/v1/chat/stream", post(handle_chat_stream))
        .route("/v1/session/delete", post(handle_delete_session))
        .route("/v1/evict", post(evict_account))
        .layer(DefaultBodyLimit::max(150 * 1024 * 1024))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("bind muse-noise-worker failed");
    eprintln!("muse-noise-worker listening on http://{addr}");
    axum::serve(listener, app).await.expect("serve failed");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_health_idle_respects_runtime_work_subagents() {
        let mid_video = json!({
            "active_turn_count": 0,
            "active_subagent_count": null,
            "active_runtime_work_count": null,
            "root_turn_active": false,
            "runtime_work": {
                "active_count": 2,
                "active_internal": 2,
                "active_user_facing": 0,
                "active_children": {"subagent": 1, "tool_call": 1},
                "items": [{"class": "subagent", "state": "waiting_for_tool_dispatch"}]
            }
        });
        assert!(!is_health_payload_idle(&mid_video));

        let follow_up = json!({
            "active_turn_count": 0,
            "root_turn_active": false,
            "runtime_work": {
                "active_count": 1,
                "active_internal": 0,
                "active_user_facing": 1,
                "active_children": {"subagent": 0, "tool_call": 0},
                "items": [{"class": "root_public_follow_up", "state": "running"}]
            }
        });
        assert!(!is_health_payload_idle(&follow_up));

        let truly_idle = json!({
            "active_turn_count": 0,
            "root_turn_active": false,
            "runtime_work": {
                "active_count": 0,
                "active_internal": 0,
                "active_user_facing": 0,
                "active_children": {"subagent": 0, "tool_call": 0},
                "items": []
            }
        });
        assert!(is_health_payload_idle(&truly_idle));
    }

    #[test]
    fn test_commentary_and_status_filtering() {
        let comm_kind = json!({"metadata": {"message_kind": "commentary"}});
        let comm_rec = json!({"metadata": {"recipient": "commentary"}});
        let normal = json!({"metadata": {"message_kind": "assistant"}});
        assert!(is_commentary_payload(&comm_kind));
        assert!(is_commentary_payload(&comm_rec));
        assert!(!is_commentary_payload(&normal));

        assert_eq!(extract_status_text(&json!({"activity_text": "is working"})), None);
        assert_eq!(extract_status_text(&json!({"activity_text": "Searching the web", "activity_code": "online"})), None);
        assert_eq!(
            extract_status_text(&json!({"activity_text": "Searching the web", "activity_code": "search"})),
            Some("Searching the web".to_string())
        );
    }

    #[test]
    fn test_chat_tail_grace_and_subagent_gate() {
        assert!(!chat_tail_ready(None, 0, true));
        assert!(!chat_tail_ready(Some(Duration::from_millis(799)), 0, true));
        assert!(chat_tail_ready(Some(Duration::from_millis(800)), 0, true));
        assert!(!chat_tail_ready(Some(Duration::from_secs(2)), 1, true));
        assert!(!chat_tail_ready(Some(Duration::from_secs(2)), 0, false));
    }

    #[test]
    fn test_sanitize_status_text_truncates_and_collapses_whitespace() {
        assert_eq!(sanitize_status_text("  working \n on   video "), Some("working on video".to_string()));
        assert_eq!(sanitize_status_text("   "), None);
        let long = "字".repeat(150);
        assert_eq!(sanitize_status_text(&long).unwrap().chars().count(), 120);
    }

    #[test]
    fn test_sanitize_request_id_contract() {
        assert_eq!(sanitize_request_id("  fe_abc.9z-1  "), "fe_abc.9z-1");
        assert_eq!(sanitize_request_id("ab<script>cd"), "abscriptcd");
        assert_eq!(sanitize_request_id("c".repeat(200).as_str()).len(), 128);
        assert_eq!(
            sanitize_request_id(&format!("ab<>{}", "c".repeat(130))),
            format!("ab{}", "c".repeat(126))
        );
        let generated = sanitize_request_id("<<<>>>###");
        assert_eq!(generated.len(), 32);
        assert!(generated.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn test_resolve_request_id_body_then_header() {
        let header_rid = "hdr_rid-1";
        assert_eq!(resolve_request_id(Some(header_rid), ""), "hdr_rid-1");
        assert_eq!(resolve_request_id(Some(header_rid), " body_rid.2 "), "body_rid.2");
        let generated = resolve_request_id(None, "");
        assert_eq!(generated.len(), 32);
    }

    #[test]
    fn test_duplicate_assistant_message_dedupe() {
        let first = "你好，测试创作者。今天想一起构思什么图像或视频想法？";
        let duplicate = "你好，测试创作者。今天想一起构思什么图像或视频想法？";
        assert!(is_near_duplicate_message(duplicate, first));

        let variant = "你好，Regina。今天想继续推进第001章，还是先构思一个新的画面或视频想法？";
        let variant_a = "你好，Regina。我在，想继续打磨第001章的画面，还是先聊聊新的创作想法？";
        assert!(is_near_duplicate_message(variant, variant_a));

        assert!(!is_near_duplicate_message("你想叫我什么名字？", "嗨 Gomez，我是你的个人智能体，不只是普通的助手。"));
        assert!(is_duplicate_message(duplicate, &[first.to_string()]));
        assert!(!is_duplicate_message("你想叫我什么名字？", &[first.to_string()]));

        let mut held_mid = "m2".to_string();
        let mut held_text = duplicate.to_string();
        let mut emitted = Vec::new();
        let pieces = flush_held_message(&mut held_mid, &mut held_text, first, &mut emitted, true);
        assert!(pieces.is_empty());
        assert!(emitted.is_empty());

        let mut held_mid = "m3".to_string();
        let mut held_text = "你想叫我什么名字？".to_string();
        let pieces = flush_held_message(&mut held_mid, &mut held_text, first, &mut emitted, true);
        assert_eq!(pieces.len(), 2);
        assert_eq!(pieces[0], "\n\n");
        assert_eq!(pieces[1], "你想叫我什么名字？");
    }
}
