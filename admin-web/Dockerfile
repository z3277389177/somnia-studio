# Somnia Studio Admin Web 镜像：Node 构建 Vue 3 SPA → nginx 提供静态资源并同源反代 /api。

ARG DOCKERHUB_REGISTRY=docker.io
ARG NPM_REGISTRY=https://registry.npmmirror.com

FROM ${DOCKERHUB_REGISTRY}/node:22-bookworm-slim AS builder
ARG NPM_REGISTRY
ARG VITE_API_BASE=/api
# 用户端门户地址（首页装修预览 iframe）；公网部署由 compose 按实际域名传入。
ARG VITE_PORTAL_BASE_URL=

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:${PATH} \
    npm_config_registry=${NPM_REGISTRY} \
    PNPM_CONFIG_REGISTRY=${NPM_REGISTRY} \
    VITE_API_BASE=${VITE_API_BASE} \
    VITE_PORTAL_BASE_URL=${VITE_PORTAL_BASE_URL}

RUN npm install --global pnpm@10.8.1

WORKDIR /workspace

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,target=/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile --child-concurrency=1 --network-concurrency=1 \
      --registry "${NPM_REGISTRY}"

COPY . .
RUN pnpm build

FROM ${DOCKERHUB_REGISTRY}/nginx:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=builder /workspace/dist /usr/share/nginx/html

EXPOSE 80
