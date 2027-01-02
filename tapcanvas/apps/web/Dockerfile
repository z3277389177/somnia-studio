# Somnia Studio 用户端镜像：Node 构建 React SPA（含 vendored 导演台）→ nginx 提供静态资源并同源反代 hono-api。
# 构建上下文为 tapcanvas/ 工作区根（docker-compose.yml: context ./tapcanvas, dockerfile apps/web/Dockerfile）。
# Web 应用从 packages/ 导入共享协议源码，并从 hono-api 导入两份确定性契约，干净构建必须显式接收这些源码。
ARG DOCKERHUB_REGISTRY=docker.io
ARG NPM_REGISTRY=https://registry.npmmirror.com

# SPA 产物与架构无关：在构建宿主原生执行 Vite/esbuild，multi-arch 发布时不经 qemu 模拟。
FROM --platform=$BUILDPLATFORM ${DOCKERHUB_REGISTRY}/node:22.19.0-bookworm-slim AS builder
ARG NPM_REGISTRY
ARG VITE_API_BASE=/api
# 默认免对象存储（local）；使用 TOS/R2 时由 compose 显式传入对应 PUBLIC_BASE_URL，不再内置上游域名。
ARG VITE_OBJECT_STORAGE_PROVIDER=local
ARG VITE_TOS_PUBLIC_BASE_URL=
ARG VITE_R2_PUBLIC_BASE_URL=
ARG VITE_ADMIN_PREVIEW_ORIGIN=
ARG VITE_GITHUB_CLIENT_ID=
ARG VITE_GITHUB_REDIRECT_URI=

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:${PATH} \
    npm_config_registry=${NPM_REGISTRY} \
    PNPM_CONFIG_REGISTRY=${NPM_REGISTRY} \
    VITE_API_BASE=${VITE_API_BASE} \
    VITE_OBJECT_STORAGE_PROVIDER=${VITE_OBJECT_STORAGE_PROVIDER} \
    VITE_TOS_PUBLIC_BASE_URL=${VITE_TOS_PUBLIC_BASE_URL} \
    VITE_R2_PUBLIC_BASE_URL=${VITE_R2_PUBLIC_BASE_URL} \
    VITE_ADMIN_PREVIEW_ORIGIN=${VITE_ADMIN_PREVIEW_ORIGIN} \
    VITE_GITHUB_CLIENT_ID=${VITE_GITHUB_CLIENT_ID} \
    VITE_GITHUB_REDIRECT_URI=${VITE_GITHUB_REDIRECT_URI}

RUN npm install --global pnpm@10.8.1

WORKDIR /workspace/apps/web
COPY apps/web/package.json apps/web/pnpm-lock.yaml ./
RUN --mount=type=cache,target=/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile --ignore-workspace \
      --child-concurrency=1 --network-concurrency=1 \
      --registry "${NPM_REGISTRY}"

COPY tsconfig.base.json /workspace/tsconfig.base.json
COPY packages /workspace/packages
COPY apps/hono-api/src/modules/flow/flow.anchor-bindings.ts \
     /workspace/apps/hono-api/src/modules/flow/flow.anchor-bindings.ts
COPY apps/hono-api/src/modules/project-directory/project-directory.contract.ts \
     /workspace/apps/hono-api/src/modules/project-directory/project-directory.contract.ts
COPY apps/web /workspace/apps/web

# vendored 导演台由 web 的 prebuild（scripts/build-director-desk.mjs）以 npm 构建，需先安装其依赖。
COPY apps/director-desk/package.json apps/director-desk/package-lock.json /workspace/apps/director-desk/
RUN --mount=type=cache,target=/root/.npm,sharing=locked \
    npm --prefix /workspace/apps/director-desk ci --registry "${NPM_REGISTRY}"
COPY apps/director-desk /workspace/apps/director-desk

RUN pnpm build

FROM ${DOCKERHUB_REGISTRY}/nginx:1.27-alpine AS runtime
COPY apps/web/nginx.conf /etc/nginx/nginx.conf
COPY --from=builder /workspace/apps/web/dist /usr/share/nginx/html

EXPOSE 80
