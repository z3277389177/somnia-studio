ARG DOCKERHUB_REGISTRY=docker.io
FROM ${DOCKERHUB_REGISTRY}/rust:slim-bookworm AS rust-builder
WORKDIR /build/rust-worker
COPY rust-worker/Cargo.toml rust-worker/Cargo.lock* ./
COPY rust-worker/src ./src
RUN cargo build --release

FROM ${DOCKERHUB_REGISTRY}/python:3.11-slim-bookworm

ARG APT_MIRROR=mirrors.aliyun.com
ARG PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple/

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    MALLOC_ARENA_MAX=2 \
    PYTHONPATH=/app/src \
    MUSE2API_HOME=/app \
    MUSE2API_HOST=0.0.0.0 \
    MUSE2API_PORT=18610 \
    MUSE2API_CHROMIUM=/usr/bin/chromium \
    MUSE2API_CDP_PORT=19210 \
    MUSE2API_TRANSPORT=noise \
    MUSE2API_RUST_WORKER=1 \
    MUSE2API_RUST_WORKER_PORT=18619

ARG BUILD_SHA=
ENV MUSE2API_BUILD_SHA=$BUILD_SHA
LABEL org.opencontainers.image.revision=$BUILD_SHA

WORKDIR /app

# Chromium 仅用于登录引导 / 显式浏览器回退，热路径（对话、生图、生视频）走 Rust Noise 纯协议。
RUN if [ -n "${APT_MIRROR}" ]; then \
      sed -i "s|deb.debian.org|${APT_MIRROR}|g" /etc/apt/sources.list.d/debian.sources; \
    fi \
    && apt-get update -o Acquire::Retries=5 -o Acquire::http::Timeout=300 \
    && apt-get install -y --no-install-recommends -o Acquire::Retries=5 -o Acquire::http::Timeout=300 \
    chromium \
    ffmpeg \
    fonts-wqy-zenhei \
    fonts-freefont-ttf \
    procps \
    tini \
    curl \
    git \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY --from=rust-builder /build/rust-worker/target/release/muse-noise-worker /usr/local/bin/muse-noise-worker

# 安装 Python 依赖
COPY requirements.txt .
RUN pip install --no-cache-dir -i "${PIP_INDEX_URL}" -r requirements.txt

# 复制代码与必要目录
COPY pyproject.toml version.json ./
COPY src/ ./src/
COPY deploy/ ./deploy/
COPY tools/ ./tools/

# 创建持久化数据目录
RUN mkdir -p /app/data/media /app/data/downloads /root/muse2api-profiles

ENV MUSE2API_DOCKER=1
VOLUME ["/app/data"]

EXPOSE 18610

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["python", "-m", "uvicorn", "muse2api.app:app", "--host", "0.0.0.0", "--port", "18610", "--backlog", "2048"]
