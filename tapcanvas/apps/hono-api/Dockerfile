# Somnia Studio hono-api 镜像：Node 22 + pnpm + PostgreSQL 客户端 + ffmpeg/Chromium/PySceneDetect/yt-dlp 工具链。
# 依赖安装、Prisma 生成、DB bootstrap/migrate/seed 与 esbuild 打包均在容器启动时由
# scripts/prepare-container-start.mjs 完成（源码经 docker-compose.yml 以 ./tapcanvas/apps/hono-api:/app 挂载）。
ARG DOCKERHUB_REGISTRY=docker.io
ARG NPM_REGISTRY=https://registry.npmmirror.com
ARG APT_MIRROR=mirrors.aliyun.com
FROM ${DOCKERHUB_REGISTRY}/node:22-bookworm-slim

ARG PREINSTALL_APP_DEPS=0
# FROM 之前声明的 ARG 在 stage 内不可见，这里重新声明；PIP_INDEX_URL 仅 pip 层使用
ARG PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple/

WORKDIR /app

# postgresql-client 版本与 postgres 服务（pgvector/pgvector:pg15）保持一致；
# libgl1 供 PySceneDetect 的 opencv 运行时加载 libGL.so.1（bookworm 已无 libgl1-mesa-glx）。
# pip 必须走国内镜像：opencv 单包 ~73MB，默认 PyPI 国际线路实测拖垮整次构建 40min+。
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
  --mount=type=cache,target=/var/lib/apt,sharing=locked \
  mirror="${APT_MIRROR:-mirrors.aliyun.com}" \
  && printf "deb http://%s/debian bookworm main\n" "$mirror" > /etc/apt/sources.list \
  && printf "deb http://%s/debian bookworm-updates main\n" "$mirror" >> /etc/apt/sources.list \
  && printf "deb http://%s/debian bookworm-security main\n" "$mirror" >> /etc/apt/sources.list \
  && rm -f /etc/apt/sources.list.d/debian.sources \
  && apt-get update -o Acquire::Retries=5 -o Acquire::http::Timeout=30 \
  && apt-get install -y --no-install-recommends ca-certificates curl gnupg \
  && mkdir -p /usr/share/postgresql-common/pgdg \
  && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc \
    | gpg --dearmor -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.gpg \
  && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.gpg] http://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" \
    > /etc/apt/sources.list.d/pgdg.list \
  && apt-get update -o Acquire::Retries=5 -o Acquire::http::Timeout=30 \
  && apt-get install -y --no-install-recommends sqlite3 postgresql-client-15 python3 python3-pip python3-pil fonts-noto-cjk ffmpeg libgl1 chromium \
  && rm -rf /var/lib/apt/lists/* \
  && pip install --no-cache-dir --break-system-packages -i "${PIP_INDEX_URL:-https://mirrors.aliyun.com/pypi/simple/}" 'scenedetect[opencv]' yt-dlp

# PNPM_STORE_DIR 与 docker-compose.yml 的 pnpm_store:/app/.pnpm-store 同路径，api 与各 worker 共享持久缓存。
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:${PATH} \
    COREPACK_NPM_REGISTRY=${NPM_REGISTRY} \
    HTTP_PROXY="" \
    HTTPS_PROXY="" \
    http_proxy="" \
    https_proxy="" \
    NO_PROXY="" \
    no_proxy="" \
    npm_config_proxy="" \
    npm_config_https_proxy="" \
    npm_config_registry=${NPM_REGISTRY} \
    PNPM_CONFIG_REGISTRY=${NPM_REGISTRY} \
    PNPM_STORE_DIR=/app/.pnpm-store

RUN --mount=type=cache,target=/root/.npm,sharing=locked \
  rm -f /root/.npmrc \
  && npm config delete proxy || true \
  && npm config delete https-proxy || true \
  && npm config set proxy "" \
  && npm config set https-proxy "" \
  && npm config set registry "${NPM_REGISTRY}" \
  && /usr/bin/env -i PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" \
     npm_config_registry="${NPM_REGISTRY}" \
     npm_config_proxy="" \
     npm_config_https_proxy="" \
     npm install -g pnpm@10.8.1

# hyperframes 渲染栈（tapcanvas_hyperframes_render 工具用）：
# - CLI/producer 预装到 /opt/hyperframes，运行时禁 npx 现拉
# - 浏览器用 apt 的 chromium（Chrome for Testing 无 linux-arm64 构建，puppeteer 下载必败）
ENV PUPPETEER_SKIP_DOWNLOAD="1" \
    PUPPETEER_SKIP_CHROMIUM_DOWNLOAD="1" \
    PRODUCER_HEADLESS_SHELL_PATH="/usr/bin/chromium" \
    HYPERFRAMES_BROWSER_PATH="/usr/bin/chromium" \
    HYPERFRAMES_CLI_ENTRY="/opt/hyperframes/node_modules/hyperframes/dist/cli.js"

# 非阻塞安装：hyperframes 的传递依赖 onnxruntime-node 会下载原生二进制，国内服务器常因 GitHub/CDN 302 失败。
# 该工具可降级（cli.js 缺失时运行时干净报 not installed，不影响主管线），失败时清掉残留即可。
# SKIP_HYPERFRAMES=1 显式跳过本层（本地开发默认，compose 已设）；ARG 紧贴本层以保留前面重层缓存。
ARG SKIP_HYPERFRAMES=""
RUN --mount=type=cache,target=/root/.npm,sharing=locked \
  mkdir -p /opt/hyperframes \
  && cd /opt/hyperframes \
  && printf '{"name":"hyperframes-runtime","private":true}\n' > package.json \
  && if [ "${SKIP_HYPERFRAMES}" = "1" ]; then \
       echo "[build] SKIP_HYPERFRAMES=1：跳过 hyperframes 安装，运行时将报 not installed（主管线不受影响）"; \
     else \
  ( /usr/bin/env -i PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" \
       HOME=/root \
       npm_config_registry="${NPM_REGISTRY}" \
       npm_config_proxy="" \
       npm_config_https_proxy="" \
       PUPPETEER_SKIP_DOWNLOAD=1 PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=1 \
       npm install --no-audit --no-fund hyperframes@0.6.88 @hyperframes/producer@0.6.88 \
     && test -f /opt/hyperframes/node_modules/hyperframes/dist/cli.js ) \
     || ( echo "[build] WARN: hyperframes 可选安装失败(多为 onnxruntime-node 下载受阻)，移除残留，运行时将报 not installed" \
          && rm -rf /opt/hyperframes/node_modules ); \
     fi

COPY package.json pnpm-lock.yaml ./
COPY prisma ./prisma

# PREINSTALL_APP_DEPS=1 时在镜像内预装依赖（仅 lockfile 层变化才重装）；默认 0，由启动期按挂载源码安装。
RUN --mount=type=cache,target=/pnpm/store,sharing=locked \
    if [ "${PREINSTALL_APP_DEPS}" = "1" ]; then \
      pnpm install --frozen-lockfile --child-concurrency=1 --network-concurrency=1 --registry "${NPM_REGISTRY}"; \
    else \
      mkdir -p /app/node_modules; \
    fi

COPY tsconfig.json tsconfig.base.json ./
COPY schema.sql ./
COPY sql ./sql
COPY scripts ./scripts
COPY marketplace-skills ./marketplace-skills
# 浏览器扩展源码（CESH-110）：/admin/muse-pool/extension.zip 运行时从此目录实时打包。
COPY assets ./assets
COPY src ./src

EXPOSE 8788

CMD ["sh", "-lc", "node scripts/prepare-container-start.mjs && exec node dist/main.js"]
