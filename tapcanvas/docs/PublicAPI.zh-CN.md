# Public API（`X-API-Key`）

用于「其他网站」或脚本通过在 `/stats` 生成的 API Key 调用绘图 / 视频 / 任务轮询 / 图像理解接口。所有生成请求固定转发到 Muse 号池，模型目录由号池下发（已启用模型见 `GET /muse-models`，定价在管理端「模型与定价」维护）。完整的 OpenAPI 3.1 schema 见服务端 `GET /openapi.json`，可复制的中文说明见 `GET /`。

## 1. 认证与安全

- Header（推荐）：`X-API-Key: tc_sk_...`；或 `Authorization: Bearer tc_sk_...`。
- CORS：跨站调用需在服务端 `CORS_ALLOWED_ORIGINS` 列出来源，或经同源反代访问。
- `vendor` / `vendorCandidates` 字段仅作兼容保留，服务端会忽略，不再做多厂商候选重试；失败按号池 / 上游真实错误显式返回，不做静默降级。

## 2. 通用返回结构

```json
{
  "vendor": "muse",
  "result": {
    "id": "task id",
    "kind": "text_to_image | image_edit | text_to_video | ...",
    "status": "queued | running | succeeded | failed",
    "progress": { "stage": "generating", "progress": 40, "elapsedSeconds": 12, "statusText": "正在绘制" },
    "assets": [{ "type": "image|video", "url": "...", "thumbnailUrl": null }],
    "raw": {}
  }
}
```

`status` 为 `queued` / `running` 时用 `POST /public/tasks/result` 轮询；`raw` 已脱敏，不含号池账号与内部指令。

## 3. 接口列表

模型通过 `extras.modelAlias`（推荐）或 `extras.modelKey` 选择，取值以 `GET /muse-models` 实际返回为准（例如生图 `muse-image-2.0`、生视频 `muse-video-2.0`、对话 `muse-spark`）。

### 3.1 绘图

`POST /public/draw`

```json
{
  "kind": "text_to_image",
  "prompt": "一张电影感海报，高细节，干净背景",
  "extras": { "modelAlias": "muse-image-2.0", "aspectRatio": "16:9", "referenceImages": ["https://example.com/ref.png"] }
}
```

- `kind?`：`text_to_image`（默认）或 `image_edit`
- `prompt`（必填）、`negativePrompt?`、`seed?`、`steps?`、`cfgScale?`
- `width?` / `height?`：像素；号池按模型规格推导，常仅用于推断横竖构图
- `extras.aspectRatio?`：`16:9` / `9:16` / `1:1` / `4:3` / `3:4` / `21:9`
- `extras.resolution?`：分辨率档位，按模型能力支持
- `extras.referenceImages?`：参考图 / 首图，`https://...` 或 `data:image/*;base64,...`

### 3.2 生成视频

`POST /public/video`

```json
{
  "prompt": "雨夜霓虹街头，一只白猫缓慢走过",
  "durationSeconds": 6,
  "extras": { "modelAlias": "muse-video-2.0" }
}
```

- `prompt`（必填）、`durationSeconds?`（等价于 `extras.durationSeconds`）
- `extras` 中的首帧 / 尾帧 / 参考图字段（`firstFrameUrl`、`lastFrameUrl`、`referenceImages` 等）按所选模型能力透传给号池

### 3.3 查任务（轮询）

`POST /public/tasks/result`

```json
{ "taskId": "xxxx", "taskKind": "text_to_video" }
```

服务端优先按 `taskId` 记录推断任务来源，Muse 号池任务不需要传 `vendor`。

### 3.4 统一入口

`POST /public/tasks`

```json
{ "request": { "kind": "text_to_image", "prompt": "…", "extras": { "modelKey": "muse-image-2.0" } } }
```

需要完全复用内部 `TaskRequest` 结构时使用。

### 3.5 图像理解

`POST /public/vision`

```json
{ "imageUrl": "https://example.com/cat.png", "prompt": "请用英文描述这张图片的可复现提示词" }
```

- 图片输入二选一：`imageUrl`（http(s)）或 `imageData`（`data:image/*;base64,...`）
- 模型由部署配置 `IMAGE_UNDERSTANDING_MODEL_KEY` 决定（默认 `muse-spark`），调用方不可覆盖
- 返回 `{ id, vendor, text }`，失败显式报错，不做绘图降级

### 3.6 Agents 对话

`POST /public/agents/chat`（配合 `POST /public/agents/chat/status`、`/resume`、`/interrupt`）

面向 Agents Bridge 的对话链路，把用户 / 项目 / 画布工具事实透传给 agents-cli，由 Skills、MCP 与子代理完成编排后做交付自检。请求结构以 `GET /openapi.json` 的 `AgentsChatRequestSchema` 为准。

### 3.7 其它已挂载入口

| 方法与路径 | 用途 |
| --- | --- |
| `GET /public/usage` | 当前 Key 的用量 |
| `POST /public/oss/upload` | 把远端 URL 或 Data URL 登记为资产 |
| `GET /public/asset-download` | 资产下载地址 |
| `POST /public/video/concat`、`POST /public/video/mux-audio` | 视频拼接与配音 |
| `POST /public/audio/speech`、`GET /public/audio/doubao-voices` | 豆包语音合成与音色列表 |
| `POST /public/mcp`、`GET /public/mcp` | MCP 入口 |
| `POST /public/v1/agent-memory` | 写入 Agent 记忆 |

## 4. 本地查看

- 可复制的中文接口说明：`http://localhost:8788/`
- OpenAPI 3.1 schema：`http://localhost:8788/openapi.json`
