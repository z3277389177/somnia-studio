# Somnia Studio · Infinite Canvas & Model Gateway (`tapcanvas/`)

Agent-native infinite canvas for AI film, anime drama, commercial video and multimodal production: one sentence or a novel chapter in — character-locked storyboards, voiceover, editing and the full video out.

> The directory name `tapcanvas/`, the workspace package names `@tapcanvas/*`, the `TAPCANVAS_*` environment prefix and protocol fields (such as `X-TapCanvas-Source` and `tapcanvas://` asset URIs) are internal contracts. They are kept for compatibility: renaming them breaks workspace dependencies and existing data.

## Core Capabilities

- **Dock + pipeline "one-click production"**: four sources (one-sentence idea, canvas script, current chapter, novel by chapter) chained through character/scene asset locking, structured storyboards, first/last-frame continuity, video generation and composition.
- **Infinite node canvas × production pipeline**: the same project can switch between a free node graph and a five-stage pipeline (script → characters & scenes → storyboard → clips → final cut).
- **Agent-native execution (Agents Bridge)**: `POST /public/agents/chat` drives an agent runtime that schedules Skills, MCP and sub-agents against real project and canvas state, with delivery self-checks.
- **Editable subtitles and video compositor**: font/stroke/shadow styles, draggable subtitle timeline, overlapping lines, in-browser export and 3D director-desk previews.
- **Direct Muse pool access**: `apps/hono-api` talks to the `muse2api` account pool directly; the model catalog is published dynamically and billed in credits, and the frontend hardcodes no model list.
- **Traceable assets and durable tasks**: asset library, versions, generation history, task ledger, resume-on-restart and delivery evidence.

## Architecture

Main path: **infinite canvas → Agents Bridge → production workflow kernel → task & media workers → verifiable delivery**.

- `apps/web`: Vite + React 18 + TypeScript + Mantine + React Flow — canvas interaction and deterministic execution.
- `apps/hono-api`: Hono + Prisma + PostgreSQL — protocol contracts, authorization, durable task ledger and delivery evidence.
- `apps/agents-cli`: the Agents Bridge — Skills, MCP and sub-agent orchestration.
- Upstream pool: `muse2api` (deployed separately outside this directory) exposing OpenAI-compatible chat, image and video endpoints.
- `apps/media-worker`: Go media worker (ffmpeg composition, object storage).
- `apps/director-desk`: 3D director desk.
- `packages/schemas`: protocol and type contracts shared between frontend and backend.

## Local Development

Requirements: Node.js `^22.19.0` or `>=24`, pnpm `10.8.1`.

```bash
corepack enable
pnpm -w install --frozen-lockfile
npm --prefix apps/director-desk ci
pnpm dev:web     # http://localhost:5173
pnpm dev:api     # http://localhost:8788
pnpm build       # build web / api / agents
pnpm test:web && pnpm test:api && pnpm test:agents
```

- Environment templates: [apps/hono-api/.env.example](./apps/hono-api/.env.example) and [apps/web/.env.example](./apps/web/.env.example). Values in the templates are placeholders only — replace them with your own endpoints and strong random secrets before deploying.
- Start / stop / status helpers live at the repository root: `start.sh`, `stop.sh`, `status.sh`.

## Documentation

| Document | Contents |
| ---- | ---- |
| [Docs index](./docs/README.md) | Documentation index and reading order |
| [Detailed docs (zh-CN)](./docs/README.zh-CN.md) | Features, model configuration and integration guides |
| [Development guide](./docs/development.md) | Local development, build and test flow |
| [Docker deployment](./docs/docker.md) | Docker Compose full-stack deployment |
| [Project index](./docs/PROJECT_INDEX.zh-CN.md) | Directory structure and module responsibilities |
| [Public API](./docs/PublicAPI.zh-CN.md) | Public API contracts, including `/public/agents/chat` |
| [API & AI chat architecture](./apps/hono-api/README.md) | Hono API, tasks and the AI chat pipeline |
| [Agents Bridge](./apps/agents-cli/README.md) | Agents Bridge notes |

## License

This directory combines code from several sources. Check the matching license file before redistributing, and never remove original copyright or license notices:

| Scope | License |
| ---- | ------ |
| Root and code not declared otherwise | MIT — see [LICENSE](./LICENSE) |
| `apps/director-desk` (DirectorDesk) | MIT — see the `LICENSE` in that directory |
| `apps/agents-cli/skills/skill-creator` | Apache-2.0 — see `LICENSE.txt` in that directory |
| `apps/agents-cli/skills/seedance-*` | MIT — see the `LICENSE` in each directory |
| `apps/director-desk/src/animation/library` | CC0-1.0 — see `NOTICE.txt` |
