//! Async Noise_XX_25519_AESGCM_SHA256 WebSocket client over direct, HTTP CONNECT, or SOCKS5 proxy.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::Engine as _;
use futures_util::{SinkExt, StreamExt};
use rand::RngCore;
use rustls::pki_types::ServerName;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt, BufWriter};
use tokio::net::TcpStream;
use tokio::sync::Mutex;
use tokio::time::timeout;
use tokio_rustls::client::TlsStream;
use tokio_rustls::TlsConnector;
use tokio_socks::tcp::Socks5Stream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{client_async, WebSocketStream};
use url::Url;
use uuid::Uuid;

use crate::proto::{
    decode_service_response, encode_http_request, encode_reset, encode_transport_frames, pb_bytes,
    pb_parse, ServiceEvent, ServiceEventKind, WireVal,
};

const NOISE_PARAMS: &str = "Noise_XX_25519_AESGCM_SHA256";
const CONN_IDLE_TTL: Duration = Duration::from_secs(180);
const CONN_POOL_MAX: usize = 1024;
const MAX_NOISE_BUF: usize = 65535;
const DOWNLOAD_FIRST_RANGE_BYTES: u64 = 2 * 1024 * 1024;
const DOWNLOAD_MIN_PART_BYTES: u64 = 512 * 1024;
const DOWNLOAD_STREAM_BUF_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ContentRange {
    pub start: u64,
    pub end: u64,
    pub total: u64,
}

pub fn parse_content_range(value: &str) -> Option<ContentRange> {
    let rest = value.trim().strip_prefix("bytes ")?;
    let (range, total) = rest.split_once('/')?;
    let total: u64 = total.trim().parse().ok()?;
    if total == 0 {
        return None;
    }
    let (start, end) = range.split_once('-')?;
    let start: u64 = start.trim().parse().ok()?;
    let end: u64 = end.trim().parse().ok()?;
    if start > end || end >= total {
        return None;
    }
    Some(ContentRange { start, end, total })
}

/// Ranges still missing after the first (probe/first-chunk) range `0..=first_end`.
pub fn plan_parallel_ranges(total: u64, first_end: u64, streams: usize) -> Vec<(u64, u64)> {
    if streams <= 1 || total == 0 || first_end + 1 >= total {
        return Vec::new();
    }
    let remaining = total - (first_end + 1);
    let max_extra = (streams - 1) as u64;
    let wanted = remaining.div_ceil(DOWNLOAD_MIN_PART_BYTES).max(1);
    let parts = max_extra.min(wanted);
    let per = remaining.div_ceil(parts);
    let mut out = Vec::new();
    let mut off = first_end + 1;
    while off < total && (out.len() as u64) < parts {
        let end = (off + per - 1).min(total - 1);
        out.push((off, end));
        off = end + 1;
    }
    if off < total {
        out.push((off, total - 1));
    }
    out
}

#[derive(Clone, Debug, serde::Deserialize)]
pub struct ProxyConfig {
    pub server: String,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub password: String,
}

#[derive(Clone, Debug, serde::Deserialize)]
pub struct NoiseCreds {
    pub vm_id: String,
    pub token: String,
    #[serde(default)]
    pub notary_token: String,
}

pub struct NoiseConn {
    ws: WebSocketStream<TlsStream<TcpStream>>,
    noise: snow::TransportState,
    stream_id: u64,
    assemblies: HashMap<u64, (usize, HashMap<usize, Vec<u8>>)>,
    pub reused: bool,
    last_used: Instant,
}

pub struct NoisePool {
    inner: Mutex<HashMap<(String, String), NoiseConn>>,
    tls: Arc<TlsConnector>,
}

fn pool_key(account_id: &str, proxy: Option<&ProxyConfig>) -> (String, String) {
    let proxy_id = match proxy {
        Some(p) => {
            let mut hasher = Sha256::new();
            hasher.update(p.server.as_bytes());
            hasher.update(b"\0");
            hasher.update(p.username.as_bytes());
            hasher.update(b"\0");
            hasher.update(p.password.as_bytes());
            format!("{:x}", hasher.finalize())
        }
        None => String::new(),
    };
    (account_id.to_string(), proxy_id)
}

impl NoisePool {
    pub fn new() -> Self {
        let mut roots = rustls::RootCertStore::empty();
        roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let cfg = rustls::ClientConfig::builder()
            .with_root_certificates(roots)
            .with_no_client_auth();
        Self {
            inner: Mutex::new(HashMap::new()),
            tls: Arc::new(TlsConnector::from(Arc::new(cfg))),
        }
    }

    pub async fn warm_count(&self) -> usize {
        let mut g = self.inner.lock().await;
        let now = Instant::now();
        g.retain(|_, c| now.duration_since(c.last_used) < CONN_IDLE_TTL);
        g.len()
    }

    pub async fn evict(&self, account_id: &str) {
        let mut g = self.inner.lock().await;
        g.retain(|(aid, _), _| aid != account_id);
    }

    pub async fn checkout(
        &self,
        account_id: &str,
        proxy: Option<&ProxyConfig>,
        creds: &NoiseCreds,
        allow_pool: bool,
    ) -> Result<NoiseConn, String> {
        let key = pool_key(account_id, proxy);
        if allow_pool {
            let mut g = self.inner.lock().await;
            let now = Instant::now();
            g.retain(|_, c| now.duration_since(c.last_used) < CONN_IDLE_TTL);
            if let Some(mut conn) = g.remove(&key) {
                conn.reused = true;
                conn.assemblies.clear();
                return Ok(conn);
            }
        }
        self.open_fresh(creds, proxy).await
    }

    pub async fn checkin(&self, account_id: &str, proxy: Option<&ProxyConfig>, mut conn: NoiseConn) {
        if !conn.assemblies.is_empty() {
            let _ = conn.ws.close(None).await;
            return;
        }
        conn.last_used = Instant::now();
        let key = pool_key(account_id, proxy);
        let mut g = self.inner.lock().await;
        let now = Instant::now();
        g.retain(|_, c| now.duration_since(c.last_used) < CONN_IDLE_TTL);
        if g.len() >= CONN_POOL_MAX {
            if let Some(oldest_key) = g
                .iter()
                .min_by_key(|(_, c)| c.last_used)
                .map(|(k, _)| k.clone())
            {
                g.remove(&oldest_key);
            }
        }
        g.insert(key, conn);
    }

    async fn connect_tcp_through_proxy(
        &self,
        target_host: &str,
        target_port: u16,
        proxy: Option<&ProxyConfig>,
    ) -> Result<TcpStream, String> {
        let Some(px) = proxy else {
            return timeout(Duration::from_secs(20), TcpStream::connect((target_host, target_port)))
                .await
                .map_err(|_| "proxy_err: direct TCP connect timed out".to_string())?
                .map_err(|e| format!("connect failed: {e}"));
        };
        let parsed = Url::parse(&px.server).map_err(|e| format!("proxy_err: invalid proxy url: {e}"))?;
        let scheme = parsed.scheme().to_ascii_lowercase();
        let phost = parsed
            .host_str()
            .ok_or_else(|| "proxy_err: missing proxy host".to_string())?;
        let pport = parsed.port().unwrap_or(if scheme.starts_with("socks") { 1080 } else { 80 });

        if scheme == "socks5" || scheme == "socks5h" {
            let stream = if !px.username.is_empty() || !px.password.is_empty() {
                timeout(
                    Duration::from_secs(20),
                    Socks5Stream::connect_with_password(
                        (phost, pport),
                        (target_host, target_port),
                        &px.username,
                        &px.password,
                    ),
                )
                .await
                .map_err(|_| "proxy_err: SOCKS5 connect timed out".to_string())?
                .map_err(|e| format!("proxy_err: SOCKS5 connect failed: {e}"))?
            } else {
                timeout(
                    Duration::from_secs(20),
                    Socks5Stream::connect((phost, pport), (target_host, target_port)),
                )
                .await
                .map_err(|_| "proxy_err: SOCKS5 connect timed out".to_string())?
                .map_err(|e| format!("proxy_err: SOCKS5 connect failed: {e}"))?
            };
            return Ok(stream.into_inner());
        }

        // HTTP CONNECT tunnel
        let mut tcp = timeout(Duration::from_secs(15), TcpStream::connect((phost, pport)))
            .await
            .map_err(|_| "proxy_err: HTTP proxy TCP connect timed out".to_string())?
            .map_err(|e| format!("proxy_err: HTTP proxy connect failed: {e}"))?;
        let _ = tcp.set_nodelay(true);

        let mut req = format!(
            "CONNECT {target_host}:{target_port} HTTP/1.1\r\nHost: {target_host}:{target_port}\r\nProxy-Connection: Keep-Alive\r\n"
        );
        if !px.username.is_empty() || !px.password.is_empty() {
            let cred = format!("{}:{}", px.username, px.password);
            let b64 = base64::engine::general_purpose::STANDARD.encode(cred.as_bytes());
            req.push_str(&format!("Proxy-Authorization: Basic {b64}\r\n"));
        }
        req.push_str("\r\n");
        timeout(Duration::from_secs(15), tcp.write_all(req.as_bytes()))
            .await
            .map_err(|_| "proxy_err: HTTP CONNECT write timed out".to_string())?
            .map_err(|e| format!("proxy_err: HTTP CONNECT write failed: {e}"))?;

        let mut hdr = Vec::with_capacity(512);
        let mut b = [0u8; 1];
        timeout(Duration::from_secs(15), async {
            while !hdr.ends_with(b"\r\n\r\n") {
                if hdr.len() > 8192 {
                    return Err("proxy_err: HTTP CONNECT header too large".to_string());
                }
                let n = tcp
                    .read(&mut b)
                    .await
                    .map_err(|e| format!("proxy_err: HTTP CONNECT read failed: {e}"))?;
                if n == 0 {
                    return Err("proxy_err: HTTP proxy closed connection".to_string());
                }
                hdr.push(b[0]);
            }
            Ok(())
        })
        .await
        .map_err(|_| "proxy_err: HTTP CONNECT response timed out".to_string())??;

        let first_line = String::from_utf8_lossy(&hdr)
            .lines()
            .next()
            .unwrap_or("")
            .to_string();
        if !first_line.contains(" 200") {
            return Err(format!("proxy_err: HTTP CONNECT rejected ({first_line})"));
        }
        Ok(tcp)
    }

    async fn open_fresh(
        &self,
        creds: &NoiseCreds,
        proxy: Option<&ProxyConfig>,
    ) -> Result<NoiseConn, String> {
        let target_host = "hatch.metaaivm.com";
        let tcp = self
            .connect_tcp_through_proxy(target_host, 443, proxy)
            .await?;
        let _ = tcp.set_nodelay(true);

        let server_name = ServerName::try_from(target_host)
            .map_err(|e| format!("tls server name invalid: {e}"))?;
        let tls_stream = timeout(Duration::from_secs(20), self.tls.connect(server_name, tcp))
            .await
            .map_err(|_| "proxy_err: TLS handshake timed out".to_string())?
            .map_err(|e| format!("tls handshake failed: {e}"))?;

        let mut url = Url::parse("wss://hatch.metaaivm.com/v1/noise").unwrap();
        {
            let mut qp = url.query_pairs_mut();
            qp.append_pair("vm_id", &creds.vm_id);
            qp.append_pair("auth_token", &creds.token);
            if !creds.notary_token.is_empty() {
                qp.append_pair("notary_token", &creds.notary_token);
            }
            qp.append_pair("app_id", "hatch-web");
            qp.append_pair("app_version", "2");
            qp.append_pair("request_id", &Uuid::new_v4().to_string());
        }

        let mut req = url
            .as_str()
            .into_client_request()
            .map_err(|e| format!("ws request build failed: {e}"))?;
        let hdrs = req.headers_mut();
        hdrs.insert("Origin", "https://muse.ai".parse().unwrap());
        hdrs.insert(
            "User-Agent",
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36"
                .parse()
                .unwrap(),
        );
        hdrs.insert("Accept-Language", "en-US,en;q=0.9".parse().unwrap());

        let (mut ws, _) = timeout(Duration::from_secs(20), client_async(req, tls_stream))
            .await
            .map_err(|_| "ws handshake timed out".to_string())?
            .map_err(|e| format!("ws handshake failed: {e}"))?;

        // 3-message Noise_XX_25519_AESGCM_SHA256 handshake via snow
        let builder = snow::Builder::new(NOISE_PARAMS.parse().unwrap());
        let kp = builder
            .generate_keypair()
            .map_err(|e| format!("noise keypair failed: {e}"))?;
        let mut hs = builder
            .local_private_key(&kp.private)
            .build_initiator()
            .map_err(|e| format!("noise initiator init failed: {e}"))?;

        let mut nonce32 = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut nonce32);
        let mut msg1_payload = Vec::with_capacity(34);
        pb_bytes(1, &nonce32, &mut msg1_payload);

        let mut buf = vec![0u8; MAX_NOISE_BUF];
        let n1 = hs
            .write_message(&msg1_payload, &mut buf)
            .map_err(|e| format!("noise msg1 failed: {e}"))?;
        ws.send(Message::Binary(buf[..n1].to_vec()))
            .await
            .map_err(|e| format!("noise send msg1 failed: {e}"))?;

        let msg2 = timeout(Duration::from_secs(20), async {
            while let Some(item) = ws.next().await {
                match item {
                    Ok(Message::Binary(b)) => return Ok(b),
                    Ok(Message::Text(t)) => return Ok(t.into_bytes()),
                    Ok(Message::Ping(p)) => {
                        let _ = ws.send(Message::Pong(p)).await;
                    }
                    Ok(Message::Close(_)) => return Err("ws closed during noise msg2".to_string()),
                    Err(e) => return Err(format!("ws recv msg2 failed: {e}")),
                    _ => {}
                }
            }
            Err("ws ended before noise msg2".to_string())
        })
        .await
        .map_err(|_| "noise msg2 timed out".to_string())??;

        let mut p2 = vec![0u8; MAX_NOISE_BUF];
        hs.read_message(&msg2, &mut p2)
            .map_err(|e| format!("noise read msg2 failed: {e}"))?;

        let n3 = hs
            .write_message(&[], &mut buf)
            .map_err(|e| format!("noise msg3 failed: {e}"))?;
        ws.send(Message::Binary(buf[..n3].to_vec()))
            .await
            .map_err(|e| format!("noise send msg3 failed: {e}"))?;

        let noise = hs
            .into_transport_mode()
            .map_err(|e| format!("noise transport transition failed: {e}"))?;

        Ok(NoiseConn {
            ws,
            noise,
            stream_id: 0,
            assemblies: HashMap::new(),
            reused: false,
            last_used: Instant::now(),
        })
    }
}

struct RangeSink {
    writer: BufWriter<tokio::fs::File>,
    written: u64,
    expected: u64,
    done: bool,
}

fn part_path(dest: &Path, idx: usize) -> PathBuf {
    let mut name = dest
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "download".to_string());
    name.push_str(&format!(".part{idx}"));
    dest.with_file_name(name)
}

async fn open_range_sink(tmp: &Path, expected: u64) -> Result<RangeSink, String> {
    let file = tokio::fs::File::create(tmp)
        .await
        .map_err(|e| format!("create part failed: {e}"))?;
    Ok(RangeSink {
        writer: BufWriter::with_capacity(DOWNLOAD_STREAM_BUF_BYTES, file),
        written: 0,
        expected,
        done: false,
    })
}

fn log_download(mode: &str, path: &str, bytes: usize, started: Instant) {
    if bytes >= 1024 * 1024 {
        let elapsed = started.elapsed();
        let secs = elapsed.as_secs_f64().max(0.001);
        let (_, name) = path.rsplit_once('/').unwrap_or(("", path));
        eprintln!(
            "[media] {mode} download {name} {bytes} bytes in {} ms ({:.2} MB/s)",
            elapsed.as_millis(),
            bytes as f64 / 1_000_000.0 / secs
        );
    }
}

impl NoiseConn {
    async fn send_encrypted_frames(&mut self, svc_req: &[u8]) -> Result<(), String> {
        let frames = encode_transport_frames(svc_req)?;
        let mut enc_buf = vec![0u8; MAX_NOISE_BUF];
        for frame in frames {
            let n = self
                .noise
                .write_message(&frame, &mut enc_buf)
                .map_err(|e| format!("noise encrypt failed: {e}"))?;
            timeout(
                Duration::from_secs(15),
                self.ws.send(Message::Binary(enc_buf[..n].to_vec())),
            )
            .await
            .map_err(|_| "ws send timed out".to_string())?
            .map_err(|e| format!("ws send failed: {e}"))?;
        }
        Ok(())
    }

    pub async fn send_req(&mut self, verb: &str, path: &str, body: &[u8]) -> Result<u64, String> {
        self.stream_id += 1;
        let sid = self.stream_id;
        let req_id = Uuid::new_v4().to_string();
        let mut hdrs: Vec<(&str, &str)> = Vec::with_capacity(4);
        if verb != "GET" {
            hdrs.push(("Content-Type", "application/json"));
        }
        hdrs.push(("x-request-id", &req_id));
        hdrs.push(("x-app-id", "hatch-web"));
        hdrs.push(("Accept-Language", "en-US"));
        let svc_req = encode_http_request(sid, verb, path, &hdrs, body, true, 0);
        self.send_encrypted_frames(&svc_req).await?;
        Ok(sid)
    }

    pub async fn send_get_range(&mut self, path: &str, range: &str) -> Result<u64, String> {
        self.stream_id += 1;
        let sid = self.stream_id;
        let req_id = Uuid::new_v4().to_string();
        let hdrs: Vec<(&str, &str)> = vec![
            ("x-request-id", &req_id),
            ("x-app-id", "hatch-web"),
            ("Accept-Language", "en-US"),
            ("Range", range),
        ];
        let svc_req = encode_http_request(sid, "GET", path, &hdrs, &[], true, 0);
        self.send_encrypted_frames(&svc_req).await?;
        Ok(sid)
    }

    pub async fn send_reset(&mut self, stream_id: u64) {
        let svc_req = encode_reset(stream_id, 0, "done");
        let _ = timeout(Duration::from_secs(2), self.send_encrypted_frames(&svc_req)).await;
    }

    fn process_raw_frame(&mut self, raw: &[u8], dec_buf: &mut [u8]) -> Result<Option<ServiceEvent>, String> {
        let n = self
            .noise
            .read_message(raw, dec_buf)
            .map_err(|e| format!("noise decrypt failed: {e}"))?;
        let pt = &dec_buf[..n];
        let mut chunk_id = 0u64;
        let mut chunk_idx = 0usize;
        let mut total_chunks = 1usize;
        let mut payload: &[u8] = &[];
        for (fn_num, val) in pb_parse(pt)? {
            match (fn_num, val) {
                (1, WireVal::Varint(v)) => chunk_id = v,
                (2, WireVal::Varint(v)) => chunk_idx = v as usize,
                (3, WireVal::Varint(v)) => total_chunks = v as usize,
                (4, WireVal::Bytes(b)) => payload = b,
                _ => {}
            }
        }
        if total_chunks <= 1 {
            return decode_service_response(payload).map(Some);
        }
        if chunk_idx >= total_chunks {
            return Ok(None);
        }
        let entry = self
            .assemblies
            .entry(chunk_id)
            .or_insert_with(|| (total_chunks, HashMap::with_capacity(total_chunks)));
        entry.1.insert(chunk_idx, payload.to_vec());
        if entry.1.len() == total_chunks {
            let (_, parts) = self.assemblies.remove(&chunk_id).unwrap();
            let mut full = Vec::new();
            for i in 0..total_chunks {
                if let Some(p) = parts.get(&i) {
                    full.extend_from_slice(p);
                }
            }
            return decode_service_response(&full).map(Some);
        }
        Ok(None)
    }

    /// Detect half-open WebSockets during quiet push periods via Ping/Pong while preserving any incoming Noise frame.
    pub async fn probe_alive(&mut self, wait: Duration) -> Result<Option<ServiceEvent>, String> {
        timeout(Duration::from_secs(3), self.ws.send(Message::Ping(b"ka".to_vec())))
            .await
            .map_err(|_| "ws_dead: ping send timed out".to_string())?
            .map_err(|e| format!("ws_dead: ping send failed: {e}"))?;
        let mut dec_buf = vec![0u8; MAX_NOISE_BUF];
        timeout(wait, async {
            loop {
                match self.ws.next().await {
                    Some(Ok(Message::Pong(_))) => return Ok(None),
                    Some(Ok(Message::Ping(p))) => {
                        let _ = timeout(Duration::from_secs(3), self.ws.send(Message::Pong(p))).await;
                        return Ok(None);
                    }
                    Some(Ok(Message::Binary(b))) => {
                        if let Some(ev) = self.process_raw_frame(&b, &mut dec_buf)? {
                            return Ok(Some(ev));
                        }
                    }
                    Some(Ok(Message::Text(t))) => {
                        if let Some(ev) = self.process_raw_frame(t.as_bytes(), &mut dec_buf)? {
                            return Ok(Some(ev));
                        }
                    }
                    Some(Ok(Message::Close(_))) | None => {
                        return Err("ws_dead: Noise WebSocket closed".to_string());
                    }
                    Some(Err(e)) => return Err(format!("ws_dead: {e}")),
                    _ => continue,
                }
            }
        })
        .await
        .map_err(|_| "ws_dead: ping probe timed out".to_string())?
    }

    pub async fn recv_frame(&mut self, wait: Duration) -> Result<ServiceEvent, String> {
        let mut dec_buf = vec![0u8; MAX_NOISE_BUF];
        self.recv_frame_into(wait, &mut dec_buf).await
    }

    pub async fn recv_frame_into(
        &mut self,
        wait: Duration,
        dec_buf: &mut Vec<u8>,
    ) -> Result<ServiceEvent, String> {
        if dec_buf.len() < MAX_NOISE_BUF {
            dec_buf.resize(MAX_NOISE_BUF, 0);
        }
        timeout(wait, async {
            loop {
                let raw = match self.ws.next().await {
                    Some(Ok(Message::Binary(b))) => b,
                    Some(Ok(Message::Text(t))) => t.into_bytes(),
                    Some(Ok(Message::Ping(p))) => {
                        let _ = timeout(Duration::from_secs(3), self.ws.send(Message::Pong(p))).await;
                        continue;
                    }
                    Some(Ok(Message::Pong(_))) => continue,
                    Some(Ok(Message::Close(_))) | None => {
                        return Err("ws_closed: Noise WebSocket closed".to_string());
                    }
                    Some(Err(e)) => return Err(format!("ws_err: {e}")),
                    _ => continue,
                };
                if let Some(ev) = self.process_raw_frame(&raw, dec_buf)? {
                    return Ok(ev);
                }
            }
        })
        .await
        .map_err(|_| "timeout".to_string())?
    }

    pub async fn request(
        &mut self,
        verb: &str,
        path: &str,
        body: &[u8],
        wait: Duration,
    ) -> Result<(u16, Vec<(String, String)>, Vec<u8>), String> {
        let sid = self.send_req(verb, path, body).await?;
        let deadline = Instant::now() + wait;
        let mut status = 0u16;
        let mut headers = Vec::new();
        let mut out = Vec::new();
        loop {
            let rem = deadline.saturating_duration_since(Instant::now());
            if rem.is_zero() {
                return Err(format!("timeout waiting for {verb} {path}"));
            }
            let ev = self.recv_frame(rem).await?;
            if ev.stream_id != sid {
                continue;
            }
            match ev.kind {
                ServiceEventKind::Response(r) => {
                    status = r.status;
                    headers = r.headers;
                    if !r.body.is_empty() {
                        out.extend_from_slice(&r.body);
                    }
                    if r.end_body {
                        return Ok((status, headers, out));
                    }
                }
                ServiceEventKind::BodyChunk(bc) => {
                    if !bc.data.is_empty() {
                        out.extend_from_slice(&bc.data);
                    }
                    if bc.end_body {
                        return Ok((status, headers, out));
                    }
                }
                ServiceEventKind::Reset(rst) => {
                    return Err(format!("stream reset ({}): {}", rst.code, rst.reason));
                }
                ServiceEventKind::Unknown => {}
            }
        }
    }

    pub async fn download_to_file(
        &mut self,
        path: &str,
        dest: &Path,
        wait: Duration,
    ) -> Result<(u16, HashMap<String, String>, usize, String), String> {
        let t_start = Instant::now();
        let sid = self.send_req("GET", path, &[]).await?;
        let deadline = Instant::now() + wait;
        let mut dec_buf = vec![0u8; MAX_NOISE_BUF];
        let mut status = 0u16;
        let mut hdr_map = HashMap::new();
        let mut hasher = Sha256::new();
        let mut total = 0usize;
        let file = tokio::fs::File::create(dest)
            .await
            .map_err(|e| format!("create file failed: {e}"))?;
        let mut writer = BufWriter::with_capacity(DOWNLOAD_STREAM_BUF_BYTES, file);

        loop {
            let rem = deadline.saturating_duration_since(Instant::now());
            if rem.is_zero() {
                return Err(format!("timeout downloading {path}"));
            }
            let ev = self
                .recv_frame_into(rem.min(Duration::from_secs(45)), &mut dec_buf)
                .await?;
            if ev.stream_id != sid {
                continue;
            }
            let finished = match ev.kind {
                ServiceEventKind::Response(r) => {
                    status = r.status;
                    for (k, v) in r.headers {
                        hdr_map.insert(k.to_ascii_lowercase(), v);
                    }
                    if !r.body.is_empty() {
                        writer.write_all(&r.body)
                            .await
                            .map_err(|e| format!("write failed: {e}"))?;
                        hasher.update(&r.body);
                        total += r.body.len();
                    }
                    r.end_body
                }
                ServiceEventKind::BodyChunk(bc) => {
                    if !bc.data.is_empty() {
                        writer.write_all(&bc.data)
                            .await
                            .map_err(|e| format!("write failed: {e}"))?;
                        hasher.update(&bc.data);
                        total += bc.data.len();
                    }
                    bc.end_body
                }
                ServiceEventKind::Reset(rst) => {
                    return Err(format!("download stream reset ({}): {}", rst.code, rst.reason));
                }
                ServiceEventKind::Unknown => false,
            };
            if finished {
                writer.flush().await.map_err(|e| format!("flush failed: {e}"))?;
                let hex = format!("{:x}", hasher.finalize());
                log_download("single", path, total, t_start);
                return Ok((status, hdr_map, total, hex));
            }
        }
    }

    async fn finish_single_download(
        &mut self,
        sid: u64,
        mut status: u16,
        headers: Vec<(String, String)>,
        initial: Vec<u8>,
        initial_end: bool,
        dest: &Path,
        path: &str,
        deadline: Instant,
        dec_buf: &mut Vec<u8>,
    ) -> Result<(u16, HashMap<String, String>, usize, String), String> {
        let t_start = Instant::now();
        let mut hdr_map = HashMap::new();
        for (k, v) in headers {
            hdr_map.insert(k.to_ascii_lowercase(), v);
        }
        let mut hasher = Sha256::new();
        let mut total = 0usize;
        let file = tokio::fs::File::create(dest)
            .await
            .map_err(|e| format!("create file failed: {e}"))?;
        let mut writer = BufWriter::with_capacity(DOWNLOAD_STREAM_BUF_BYTES, file);
        if !initial.is_empty() {
            writer.write_all(&initial)
                .await
                .map_err(|e| format!("write failed: {e}"))?;
            hasher.update(&initial);
            total += initial.len();
        }
        let mut finished = initial_end;
        while !finished {
            let rem = deadline.saturating_duration_since(Instant::now());
            if rem.is_zero() {
                return Err(format!("timeout downloading {path}"));
            }
            let ev = self
                .recv_frame_into(rem.min(Duration::from_secs(45)), dec_buf)
                .await?;
            if ev.stream_id != sid {
                continue;
            }
            match ev.kind {
                ServiceEventKind::Response(r) => {
                    status = r.status;
                    for (k, v) in r.headers {
                        hdr_map.insert(k.to_ascii_lowercase(), v);
                    }
                    if !r.body.is_empty() {
                        writer.write_all(&r.body)
                            .await
                            .map_err(|e| format!("write failed: {e}"))?;
                        hasher.update(&r.body);
                        total += r.body.len();
                    }
                    if r.end_body {
                        finished = true;
                    }
                }
                ServiceEventKind::BodyChunk(bc) => {
                    if !bc.data.is_empty() {
                        writer.write_all(&bc.data)
                            .await
                            .map_err(|e| format!("write failed: {e}"))?;
                        hasher.update(&bc.data);
                        total += bc.data.len();
                    }
                    if bc.end_body {
                        finished = true;
                    }
                }
                ServiceEventKind::Reset(rst) => {
                    return Err(format!("download stream reset ({}): {}", rst.code, rst.reason));
                }
                ServiceEventKind::Unknown => {}
            }
        }
        writer.flush().await.map_err(|e| format!("flush failed: {e}"))?;
        let hex = format!("{:x}", hasher.finalize());
        log_download("single", path, total, t_start);
        Ok((status, hdr_map, total, hex))
    }

    /// Parallel ranged download for large media (video). Streams byte ranges on the same
    /// Noise connection, avoiding the per-stream 16 KiB pacing of a single `/fs/raw` GET.
    pub async fn download_to_file_parallel(
        &mut self,
        path: &str,
        dest: &Path,
        wait: Duration,
        streams: usize,
    ) -> Result<(u16, HashMap<String, String>, usize, String), String> {
        let streams = streams.clamp(2, 8);
        let mut temps: Vec<PathBuf> = Vec::new();
        let res = self
            .download_parallel_inner(path, dest, wait, streams, &mut temps)
            .await;
        if res.is_err() {
            for p in temps.iter() {
                let _ = tokio::fs::remove_file(p).await;
            }
            let _ = tokio::fs::remove_file(dest).await;
        }
        res
    }

    async fn download_parallel_inner(
        &mut self,
        path: &str,
        dest: &Path,
        wait: Duration,
        streams: usize,
        temps: &mut Vec<PathBuf>,
    ) -> Result<(u16, HashMap<String, String>, usize, String), String> {
        let t_start = Instant::now();
        let deadline = Instant::now() + wait;
        let mut dec_buf = vec![0u8; MAX_NOISE_BUF];
        let first_range = format!("bytes=0-{}", DOWNLOAD_FIRST_RANGE_BYTES - 1);
        let sid0 = self.send_get_range(path, &first_range).await?;
        let (status, headers, body, end_body) = loop {
            let rem = deadline.saturating_duration_since(Instant::now());
            if rem.is_zero() {
                return Err(format!("timeout downloading {path}"));
            }
            let ev = self
                .recv_frame_into(rem.min(Duration::from_secs(45)), &mut dec_buf)
                .await?;
            if ev.stream_id != sid0 {
                continue;
            }
            match ev.kind {
                ServiceEventKind::Response(r) => break (r.status, r.headers, r.body, r.end_body),
                ServiceEventKind::Reset(rst) => {
                    return Err(format!("download stream reset ({}): {}", rst.code, rst.reason));
                }
                ServiceEventKind::BodyChunk(_) | ServiceEventKind::Unknown => {}
            }
        };
        if status == 200 {
            return self
                .finish_single_download(sid0, status, headers, body, end_body,
                                         dest, path, deadline, &mut dec_buf)
                .await;
        }
        let hdr_map: HashMap<String, String> = headers
            .iter()
            .map(|(k, v)| (k.to_ascii_lowercase(), v.clone()))
            .collect();
        let range = if status == 206 {
            hdr_map
                .get("content-range")
                .and_then(|v| parse_content_range(v))
                .filter(|r| r.start == 0)
        } else {
            None
        };
        let Some(range) = range else {
            // Range unsupported/rejected: fall back to a normal single-stream GET.
            let rem = deadline.saturating_duration_since(Instant::now());
            return self.download_to_file(path, dest, rem).await;
        };
        if range.end + 1 >= range.total {
            return self
                .finish_single_download(sid0, status, headers, body, end_body,
                                         dest, path, deadline, &mut dec_buf)
                .await;
        }
        let extra_ranges = plan_parallel_ranges(range.total, range.end, streams);
        if extra_ranges.is_empty() {
            let rem = deadline.saturating_duration_since(Instant::now());
            return self.download_to_file(path, dest, rem).await;
        }

        let mut sinks: Vec<RangeSink> = Vec::new();
        let mut sid_to_idx: HashMap<u64, usize> = HashMap::new();
        let tmp0 = part_path(dest, 0);
        temps.push(tmp0.clone());
        let mut sink0 = open_range_sink(&tmp0, range.end - range.start + 1).await?;
        if !body.is_empty() {
            sink0
                .writer
                .write_all(&body)
                .await
                .map_err(|e| format!("write failed: {e}"))?;
            sink0.written += body.len() as u64;
        }
        if end_body {
            sink0
                .writer
                .flush()
                .await
                .map_err(|e| format!("flush failed: {e}"))?;
            sink0.done = true;
        }
        if sink0.done && sink0.written != sink0.expected {
            return Err(format!("range 0 size mismatch: {} != {}", sink0.written, sink0.expected));
        }
        sinks.push(sink0);
        sid_to_idx.insert(sid0, 0);

        for (idx, (start, end)) in extra_ranges.iter().enumerate() {
            let idx = idx + 1;
            let sid = self
                .send_get_range(path, &format!("bytes={}-{}", start, end))
                .await?;
            let tmp = part_path(dest, idx);
            temps.push(tmp.clone());
            let sink = open_range_sink(&tmp, end - start + 1).await?;
            sinks.push(sink);
            sid_to_idx.insert(sid, idx);
        }
        let part_count = sinks.len();

        while !sinks.iter().all(|s| s.done) {
            let rem = deadline.saturating_duration_since(Instant::now());
            if rem.is_zero() {
                return Err(format!("timeout downloading {path}"));
            }
            let ev = self
                .recv_frame_into(rem.min(Duration::from_secs(45)), &mut dec_buf)
                .await?;
            let Some(&idx) = sid_to_idx.get(&ev.stream_id) else {
                continue;
            };
            let sink = &mut sinks[idx];
            if sink.done {
                continue;
            }
            match ev.kind {
                ServiceEventKind::Response(r) => {
                    if r.status != 206 {
                        return Err(format!("range request returned HTTP {}", r.status));
                    }
                    if let Some(cr) = r
                        .headers
                        .iter()
                        .find(|(k, _)| k.eq_ignore_ascii_case("content-range"))
                        .and_then(|(_, v)| parse_content_range(v))
                    {
                        if cr.total != range.total || cr.end - cr.start + 1 != sink.expected {
                            return Err(format!(
                                "range response mismatch: bytes {}-{}/{} expected {} bytes",
                                cr.start, cr.end, cr.total, sink.expected
                            ));
                        }
                    }
                    if !r.body.is_empty() {
                        sink.writer
                            .write_all(&r.body)
                            .await
                            .map_err(|e| format!("write failed: {e}"))?;
                        sink.written += r.body.len() as u64;
                    }
                    if r.end_body {
                        sink.writer
                            .flush()
                            .await
                            .map_err(|e| format!("flush failed: {e}"))?;
                        sink.done = true;
                    }
                }
                ServiceEventKind::BodyChunk(bc) => {
                    if !bc.data.is_empty() {
                        sink.writer
                            .write_all(&bc.data)
                            .await
                            .map_err(|e| format!("write failed: {e}"))?;
                        sink.written += bc.data.len() as u64;
                    }
                    if bc.end_body {
                        sink.writer
                            .flush()
                            .await
                            .map_err(|e| format!("flush failed: {e}"))?;
                        sink.done = true;
                    }
                }
                ServiceEventKind::Reset(rst) => {
                    return Err(format!("download stream reset ({}): {}", rst.code, rst.reason));
                }
                ServiceEventKind::Unknown => {}
            }
            if sink.done && sink.written != sink.expected {
                return Err(format!("range size mismatch: {} != {}", sink.written, sink.expected));
            }
        }

        for sink in sinks.iter_mut() {
            sink.writer
                .flush()
                .await
                .map_err(|e| format!("flush failed: {e}"))?;
        }
        drop(sinks);

        let file = tokio::fs::File::create(dest)
            .await
            .map_err(|e| format!("create file failed: {e}"))?;
        let mut writer = BufWriter::with_capacity(DOWNLOAD_STREAM_BUF_BYTES, file);
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; DOWNLOAD_STREAM_BUF_BYTES];
        let mut total = 0u64;
        for idx in 0..part_count {
            let part = part_path(dest, idx);
            let mut f = tokio::fs::File::open(&part)
                .await
                .map_err(|e| format!("open part failed: {e}"))?;
            loop {
                let n = f
                    .read(&mut buf)
                    .await
                    .map_err(|e| format!("read part failed: {e}"))?;
                if n == 0 {
                    break;
                }
                writer
                    .write_all(&buf[..n])
                    .await
                    .map_err(|e| format!("write failed: {e}"))?;
                hasher.update(&buf[..n]);
                total += n as u64;
            }
            drop(f);
            let _ = tokio::fs::remove_file(&part).await;
        }
        writer.flush().await.map_err(|e| format!("flush failed: {e}"))?;
        if total != range.total {
            return Err(format!("assembled size mismatch: {total} != {}", range.total));
        }
        let hex = format!("{:x}", hasher.finalize());
        let mut out_hdrs = hdr_map;
        out_hdrs.insert("content-length".to_string(), range.total.to_string());
        log_download("parallel", path, total as usize, t_start);
        // Ranged parts are reassembled into the full file: expose the normal 200 contract.
        Ok((200, out_hdrs, total as usize, hex))
    }

    pub async fn open_subscribe(
        &mut self,
        session_id: &str,
        wait: Duration,
    ) -> Result<Option<(u64, String)>, String> {
        let body = serde_json::json!({ "session_id": session_id }).to_string();
        let sid = self.send_req("POST", "/chat/subscribe", body.as_bytes()).await?;
        let deadline = Instant::now() + wait;
        let mut buf = String::new();
        loop {
            let rem = deadline.saturating_duration_since(Instant::now());
            if rem.is_zero() {
                return Ok(None);
            }
            let ev = self.recv_frame(rem).await?;
            if ev.stream_id != sid {
                continue;
            }
            match ev.kind {
                ServiceEventKind::Response(r) => {
                    if r.status != 200 {
                        if !r.end_body {
                            let d_end = Instant::now() + Duration::from_secs(2);
                            while Instant::now() < d_end {
                                if let Ok(dev) = self.recv_frame(Duration::from_secs(1)).await {
                                    if dev.stream_id == sid {
                                        match dev.kind {
                                            ServiceEventKind::BodyChunk(bc) if bc.end_body => break,
                                            ServiceEventKind::Reset(_) => break,
                                            _ => {}
                                        }
                                    }
                                } else {
                                    break;
                                }
                            }
                        }
                        return Ok(None);
                    }
                    if !r.body.is_empty() {
                        buf.push_str(&String::from_utf8_lossy(&r.body));
                    }
                    return Ok(Some((sid, buf)));
                }
                ServiceEventKind::Reset(_) => return Ok(None),
                _ => {}
            }
        }
    }

    pub async fn close(mut self) {
        let _ = timeout(Duration::from_secs(2), self.ws.close(None)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_content_range() {
        let cr = parse_content_range("bytes 0-0/9629612").unwrap();
        assert_eq!((cr.start, cr.end, cr.total), (0, 0, 9629612));
        let cr = parse_content_range("bytes 8388608-9629611/9629612").unwrap();
        assert_eq!((cr.start, cr.end, cr.total), (8388608, 9629611, 9629612));
        assert!(parse_content_range("bytes 0-10/10").is_none());
        assert!(parse_content_range("items 0-10/20").is_none());
        assert!(parse_content_range("bytes 5-2/10").is_none());
        assert!(parse_content_range("bytes 0-0/0").is_none());
    }

    #[test]
    fn test_plan_parallel_ranges() {
        assert!(plan_parallel_ranges(1000, 999, 4).is_empty());
        assert!(plan_parallel_ranges(9_629_612, 0, 1).is_empty());
        let ranges = plan_parallel_ranges(9_629_612, 2_097_151, 4);
        assert_eq!(ranges.len(), 3);
        let mut next = 2_097_152u64;
        for (start, end) in &ranges {
            assert_eq!(*start, next);
            assert!(end >= start);
            next = end + 1;
        }
        assert_eq!(next, 9_629_612);
        // Small remainder creates only as many ranges as needed.
        let tail = plan_parallel_ranges(2_097_155, 2_097_151, 4);
        assert_eq!(tail.len(), 1);
        assert_eq!(tail[0], (2_097_152, 2_097_154));
    }

    #[test]
    fn test_part_path_is_sibling_and_unique() {
        let dest = Path::new("/data/media/.rust_dl_abc");
        assert_eq!(part_path(dest, 0), PathBuf::from("/data/media/.rust_dl_abc.part0"));
        assert_eq!(part_path(dest, 3), PathBuf::from("/data/media/.rust_dl_abc.part3"));
    }

    #[test]
    fn test_pool_key_includes_proxy_credentials() {
        let p1 = ProxyConfig {
            server: "http://gw.example.com:8080".into(),
            username: "sess-a".into(),
            password: "pw1".into(),
        };
        let p2 = ProxyConfig {
            server: "http://gw.example.com:8080".into(),
            username: "sess-b".into(),
            password: "pw1".into(),
        };
        let p3 = ProxyConfig {
            server: "http://gw.example.com:8080".into(),
            username: "sess-a".into(),
            password: "pw2".into(),
        };
        assert_ne!(pool_key("acc1", Some(&p1)), pool_key("acc1", Some(&p2)));
        assert_ne!(pool_key("acc1", Some(&p1)), pool_key("acc1", Some(&p3)));
        assert_eq!(pool_key("acc1", Some(&p1)), pool_key("acc1", Some(&p1)));
        assert_ne!(pool_key("acc1", Some(&p1)), pool_key("acc1", None));
    }
}
