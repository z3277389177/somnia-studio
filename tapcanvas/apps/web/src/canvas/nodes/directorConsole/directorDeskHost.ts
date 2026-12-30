import type { AgentsChatStreamEvent } from '../../../api/server'
import { claimDirectorDeskCall, listPendingDirectorDeskCalls, reportDirectorDeskCall } from '../../../api/directorDeskRelay'
import { addDirectorDeskVideoNode, uploadDirectorDeskVideo } from './directorDeskCanvasExport'

/**
 * 导演台 AI 面板的宿主实现。
 *
 * 导演台（apps/director-desk）桌面版把 AI 运行交给 Electron 主进程；被 TapCanvas 以同源 iframe
 * 嵌入时改由本模块承担同一份 `window.directorDesktop` 合同，把导演台 AI 面板接到 TapCanvas
 * 自己的 AI 对话链路上：渠道列表来自系统模型目录，一轮对话走 `/public/agents/chat` 流式返回，
 * 事件按导演台自己的 AgentEvent 形状回灌到它的面板。
 *
 * 不伪造桌面能力：软件更新与 MCP 服务在网页嵌入中不存在，对应入口由导演台按能力存在性
 * 自行降级（apps/director-desk/src/ui/update-panel.ts、ai-mcp.ts）。
 */

/** 与导演台 src/automation/desktop-types.ts 的 Channel 对齐。 */
export type DirectorDeskChannel = {
  id: string
  name: string
  protocol: 'chat' | 'responses' | 'anthropic'
  baseUrl: string
  model: string
  hasKey: boolean
  remembered: boolean
  stream: boolean
  maxTokens: number
  maxRounds: number
}

export type DirectorDeskConversation = { sessionId: string; profileId: string; transcript: string }

export type DirectorDeskHostDeps = {
  /** 系统模型目录里的可选文本模型（id 即渠道 id）。 */
  channels: readonly DirectorDeskChannel[]
  /** 取指定渠道对应的对话请求字段；返回 null 表示该渠道已不在当前目录中。 */
  resolveModelRequest: (channelId: string) => { field: 'modelKey' | 'modelAlias'; model: string } | null
  /** 发起一轮对话；返回中断函数。 */
  runChat: (input: {
    prompt: string
    modelRequest: { field: 'modelKey' | 'modelAlias'; model: string }
    sessionId: string
    onEvent: (event: AgentsChatStreamEvent) => void
    onSettled: (error?: Error) => void
  }) => () => void
  canvasNodeId: string
  /** 成片上传时归属的项目；缺省则只挂到当前节点。 */
  currentProjectId?: string
  /** 导演台工具执行器就绪（此时才能套预设 / 读场景）。 */
  onToolsReady?: () => void
}

/**
 * 宿主 → 导演台的单向状态提示（kind: 'notice'）。浏览器嵌入里成片上传、工程下载都发生在
 * 宿主侧，导演台自己的进度条看不到这一段，需要宿主把进度/结果推过去显示。
 */
export type DirectorDeskNotice =
  | { phase: 'uploading'; name: string; fraction: number }
  | { phase: 'hosted'; name: string }
  | { phase: 'downloading'; name: string }
  | { phase: 'failed'; name: string; error: string }

export type DirectorDeskHost = {
  /** iframe 挂载后调用，开始服务桥接请求。 */
  attach: (frame: HTMLIFrameElement) => void
  detach: () => void
  /** 关闭再打开时恢复的对话快照。 */
  conversation: () => DirectorDeskConversation
  /** 直接调用导演台自己的工具（director_read / director_apply / director_job …）。 */
  runTool: (name: string, args?: Record<string, unknown>) => Promise<DeskToolResult>
  /** 给当前预览机位套一条运镜预设（走 director_apply，可撤销）。 */
  applyCameraPreset: (preset: string, options?: { duration?: number; amplitude?: number; angle?: number; side?: 1 | -1 }) => Promise<DeskToolResult>
  /** 给当前场景套一条光影预设。 */
  applyLightingPreset: (preset: string) => Promise<DeskToolResult>
}

type BridgeCall = { id: number; method: string; args?: unknown }
type DeskToolResult = { ok: boolean; data?: unknown; error?: string }
type ToolReply = { id: number; result?: { ok?: boolean; data?: unknown; error?: string } }

function asErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** 把宿主上传链路里的底层报错翻译成用户能据此行动的说明。 */
export function describeExportError(error: unknown): string {
  const message = asErrorMessage(error)
  if (/upload asset failed: (\d+)/.test(message)) {
    const status = message.match(/upload asset failed: (\d+)/)?.[1]
    if (status === '401') return '登录状态已失效，请重新登录后再导出'
    if (status === '413') return '成片超过了服务端上传上限，请缩短时长或降低分辨率'
    return `成片上传失败（HTTP ${status}），请稍后重试`
  }
  if (/OSS PUT failed \((\d+)\)/.test(message)) {
    const status = message.match(/OSS PUT failed \((\d+)\)/)?.[1]
    if (status === '413') return '成片超过了存储上限，请缩短时长或降低分辨率后重新导出'
    return `成片上传被对象存储拒绝（HTTP ${status}），请稍后重试或联系管理员`
  }
  if (/network error during direct upload|check TOS CORS/i.test(message)) return '成片上传中断：网络不稳定或存储跨域配置异常，请检查网络后重试'
  if (/缺少可用 URL/.test(message)) return '成片上传完成但没有拿到可播放地址，请重新导出'
  return `成片上传失败：${message}`
}

type DeskReadResult = {
  revision?: number
  cameraId?: string
  duration?: number
  entities?: Array<{ id: string; kind: string }>
}

function requestId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function createDirectorDeskHost(deps: DirectorDeskHostDeps): DirectorDeskHost {
  let frame: HTMLIFrameElement | null = null
  let abortRun: (() => void) | null = null
  let sessionId = ''
  let transcript = ''
  let profileId = deps.channels[0]?.id ?? ''
  let toolSeq = 0
  let toolReady = false
  const toolWaiters = new Map<number, (reply: ToolReply) => void>()

  const conversation = (): DirectorDeskConversation => ({ sessionId, profileId, transcript })

  function post(message: Record<string, unknown>): void {
    frame?.contentWindow?.postMessage({ __tcDirectorDesk: true, ...message }, window.location.origin)
  }

  function notify(notice: DirectorDeskNotice): void {
    post({ kind: 'notice', data: notice })
  }

  function emitEvent(event: Record<string, unknown>): void {
    post({ kind: 'event', data: { sessionId, channel: profileId, ...event } })
  }

  /**
   * 调用导演台自己的工具（父 → 子）。
   *
   * 导演台在初始化时通过 onTool 注册它的工具执行器；宿主用同一条通道执行工具，
   * 例如读取它内置的技能文本。工具参数与返回都由导演台自己校验。
   */
  function callDeskTool(name: string, args: Record<string, unknown> = {}): Promise<DeskToolResult> {
    if (!frame?.contentWindow) return Promise.resolve({ ok: false, error: '导演台尚未打开' })
    const id = ++toolSeq
    return new Promise<DeskToolResult>((resolve) => {
      const timer = window.setTimeout(() => {
        toolWaiters.delete(id)
        resolve({ ok: false, error: `导演台工具 ${name} 超时未返回` })
      }, 30_000)
      toolWaiters.set(id, (reply) => {
        window.clearTimeout(timer)
        const result = reply.result
        resolve(result
          ? { ok: result.ok === true, ...(result.data === undefined ? {} : { data: result.data }), ...(result.error ? { error: result.error } : {}) }
          : { ok: false, error: '导演台工具未返回结果' })
      })
      post({ kind: 'tool', data: { id, name, args } })
    })
  }

  function emitDone(): void {
    abortRun = null
    emitEvent({ type: 'done' })
  }

  /** 服务端排队的导演台工具调用：认领 → 交给导演台执行 → 回报真实结果。 */
  const RELAY_POLL_INTERVAL_MS = 1200
  let relayTimer: number | null = null
  let relayBusy = false

  async function drainRelayQueue(): Promise<void> {
    if (relayBusy || !frame?.contentWindow) return
    relayBusy = true
    try {
      for (const call of await listPendingDirectorDeskCalls()) {
        const claimed = await claimDirectorDeskCall(call.callId)
        if (!claimed.ok) continue
        const result = await callDeskTool(claimed.tool, (claimed.arguments ?? {}) as Record<string, unknown>)
        await reportDirectorDeskCall({
          callId: call.callId,
          leaseToken: claimed.leaseToken,
          ok: result.ok,
          ...(result.ok ? { data: result.data } : { error: result.error || '导演台执行失败' }),
        })
      }
    } catch (error) {
      // 轮询本身失败（网络、未登录）只记录诊断，不打断导演台使用；真正的工具调用会由服务端超时显式失败。
      console.error('[director-desk-relay] 轮询待执行工具失败', error)
    } finally {
      relayBusy = false
    }
  }

  function startRelayPolling(): void {
    if (relayTimer !== null) return
    relayTimer = window.setInterval(() => { void drainRelayQueue() }, RELAY_POLL_INTERVAL_MS)
    void drainRelayQueue()
  }

  function stopRelayPolling(): void {
    if (relayTimer === null) return
    window.clearInterval(relayTimer)
    relayTimer = null
  }

  function mapStreamEvent(event: AgentsChatStreamEvent): void {
    switch (event.event) {
      case 'session':
        sessionId = event.data.sessionId || sessionId
        return
      case 'content': {
        const delta = event.data.delta || ''
        if (!delta) return
        transcript += delta
        emitEvent({ type: 'text', text: delta })
        return
      }
      case 'tool': {
        const payload = event.data
        emitEvent({
          type: 'tool',
          name: payload.toolName,
          status: payload.phase === 'started' ? 'running' : payload.status === 'succeeded' ? 'succeeded' : 'failed',
          ...(payload.outputPreview ? { summary: payload.outputPreview } : {}),
        })
        return
      }
      case 'result': {
        const usage = (event.data.response as { usage?: unknown } | undefined)?.usage
        if (usage) emitEvent({ type: 'usage', usage })
        emitDone()
        return
      }
      case 'error':
        emitEvent({ type: 'error', text: event.data.message || '对话失败' })
        emitDone()
        return
      default:
        return
    }
  }

  function startRun(prompt: string, channelId: string): { ok: boolean; error?: string } {
    const modelRequest = deps.resolveModelRequest(channelId)
    if (!modelRequest) return { ok: false, error: '系统模型目录里找不到该渠道，请重新选择' }
    abortRun?.()
    abortRun = null
    profileId = channelId
    transcript += `\n你：${prompt}\nAI：`
    emitEvent({ type: 'status', text: '已提交给 Somnia Studio AI' })
    abortRun = deps.runChat({
      prompt,
      modelRequest,
      sessionId,
      onEvent: mapStreamEvent,
      onSettled: (error) => {
        if (error) {
          emitEvent({ type: 'error', text: asErrorMessage(error) })
          emitDone()
          return
        }
        // 流结束时若已收到 result/error 事件，emitDone 已执行；这里只兜底尚未收口的轮次。
        if (abortRun) emitDone()
      },
    })
    return { ok: true }
  }

  async function handleCall(call: BridgeCall): Promise<Record<string, unknown>> {
    switch (call.method) {
      case 'profiles':
        return { ok: true, data: deps.channels }

      case 'conversation':
        return { ok: true, data: conversation() }

      case 'newConversation':
        abortRun?.()
        abortRun = null
        transcript = ''
        sessionId = `director-${deps.canvasNodeId}-${Date.now().toString(36)}`
        return { ok: true, data: conversation() }

      case 'run': {
        const args = (call.args ?? {}) as { prompt?: unknown; profileId?: unknown }
        const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : ''
        if (!prompt) return { ok: false, error: '任务内容为空' }
        const channelId = typeof args.profileId === 'string' && args.profileId ? args.profileId : profileId
        const started = startRun(prompt, channelId)
        return started.ok ? { ok: true } : { ok: false, error: started.error }
      }

      case 'stop':
        abortRun?.()
        abortRun = null
        emitDone()
        return { ok: true }

      case 'skills': {
        const skill = await callDeskTool('director_skill', {})
        if (!skill.ok) return { ok: false, error: skill.error || '读取导演台技能失败' }
        const data = (skill.data ?? {}) as { instructions?: string; version?: string }
        const instructions = typeof data.instructions === 'string' ? data.instructions : ''
        return {
          ok: true,
          data: {
            version: data.version ?? '',
            instructions,
            files: ['SKILL.md'],
            skills: [{
              id: 'director-desk',
              name: '导演台内置技能',
              description: '导演台自身的场景/运镜/导出契约，随版本读取。',
              version: data.version ?? '',
              enabled: true,
              builtin: true,
              source: 'director-desk',
              files: ['SKILL.md'],
            }],
          },
        }
      }

      case 'copyText': {
        const text = typeof call.args === 'string' ? call.args : ''
        try {
          await navigator.clipboard.writeText(text)
          return { ok: true }
        } catch (error) {
          return { ok: false, error: asErrorMessage(error) }
        }
      }

      /**
       * 交付：导演台桌面版把成片/工程写到本机目录；嵌入 TapCanvas 后，
       * 成片改为上传到 TapCanvas 资产并落成画布视频节点，工程文件仍走浏览器下载。
       */
      case 'files': {
        const payload = (call.args ?? {}) as { action?: unknown; data?: unknown }
        const action = typeof payload.action === 'string' ? payload.action : ''
        const data = (payload.data ?? {}) as { name?: unknown; bytes?: unknown; content?: unknown }
        const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : '导演台导出'

        if (action === 'save-export') {
          if (!(data.bytes instanceof ArrayBuffer)) return { ok: false, error: '导出内容缺失，无法上传' }
          const sizeMb = (data.bytes.byteLength / 1024 / 1024).toFixed(1)
          try {
            const blob = new Blob([data.bytes], { type: name.endsWith('.webm') ? 'video/webm' : 'video/mp4' })
            notify({ phase: 'uploading', name, fraction: 0 })
            const hosted = await uploadDirectorDeskVideo({
              blob,
              label: name,
              ownerNodeId: deps.canvasNodeId,
              ...(deps.currentProjectId ? { projectId: deps.currentProjectId } : {}),
              onProgress: (fraction) => notify({ phase: 'uploading', name, fraction }),
            })
            addDirectorDeskVideoNode({ url: hosted.url, assetId: hosted.assetId, name, directorNodeId: deps.canvasNodeId })
            notify({ phase: 'hosted', name })
            return { ok: true, data: { saved: true, filename: name } }
          } catch (error) {
            const reason = describeExportError(error)
            notify({ phase: 'failed', name, error: `${reason}（${sizeMb} MB）` })
            return { ok: false, error: reason }
          }
        }

        if (action === 'save-project') {
          if (typeof data.content !== 'string') return { ok: false, error: '工程内容缺失' }
          const url = URL.createObjectURL(new Blob([data.content], { type: 'application/json' }))
          const anchor = document.createElement('a')
          anchor.href = url
          anchor.download = name
          anchor.click()
          window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
          notify({ phase: 'downloading', name })
          // 浏览器无法确认落盘结果，如实返回未确认，由导演台提示用户核对文件。
          return { ok: true, data: { saved: false } }
        }

        return { ok: false, error: `不支持的交付动作：${action}` }
      }

      // 渠道由 TapCanvas 模型管理统一维护，导演台不再自建渠道：保存/连通测试都按当前目录回答。
      case 'configure':
        return { ok: true, data: deps.channels }

      case 'test':
        return deps.channels.length
          ? { ok: true }
          : { ok: false, error: '系统模型目录为空，请先在 Somnia Studio 配置可用模型' }

      default:
        return { ok: false, error: `宿主未实现该方法：${call.method}` }
    }
  }

  function onMessage(event: MessageEvent): void {
    if (event.source !== frame?.contentWindow || event.origin !== window.location.origin) return
    const data = event.data as (BridgeCall & { __tcDirectorDesk?: boolean; kind?: string }) | null
    if (!data || data.__tcDirectorDesk !== true) return

    if (data.kind === 'toolResult') {
      const waiter = toolWaiters.get(data.id)
      if (!waiter) return
      toolWaiters.delete(data.id)
      waiter(data as ToolReply)
      return
    }

    if (data.kind === 'toolsReady') {
      if (!toolReady) {
        toolReady = true
        deps.onToolsReady?.()
      }
      return
    }

    if (data.kind !== 'call') return
    void handleCall(data).then(
      (result) => post({ kind: 'result', id: data.id, result }),
      (error: unknown) => post({ kind: 'result', id: data.id, error: asErrorMessage(error) }),
    )
  }

  /** 读当前场景的 revision 与机位；预设必须带最新 revision 才能提交。 */
  async function readDeskScene(sections: string[]): Promise<{ ok: true; data: DeskReadResult } | { ok: false; error: string }> {
    const read = await callDeskTool('director_read', { sections })
    if (!read.ok) return { ok: false, error: read.error || '读取场景失败' }
    return { ok: true, data: (read.data ?? {}) as DeskReadResult }
  }

  async function applyCameraPreset(preset: string, options: { duration?: number; amplitude?: number; angle?: number; side?: 1 | -1 } = {}): Promise<DeskToolResult> {
    const read = await readDeskScene(['entities'])
    if (!read.ok) return read
    const scene = read.data
    const cameraId = scene.cameraId && scene.cameraId !== 'program'
      ? scene.cameraId
      : scene.entities?.find((entity) => entity.kind === 'camera')?.id
    if (!cameraId) return { ok: false, error: '场景里还没有摄影机，请先添加一个机位再套运镜' }
    const sceneDuration = typeof scene.duration === 'number' && scene.duration > 0 ? scene.duration : 5
    const duration = Math.max(0.5, Math.min(options.duration ?? 5, sceneDuration))
    const patch: Record<string, unknown> = {}
    if (typeof options.amplitude === 'number') patch.amplitude = options.amplitude
    if (typeof options.angle === 'number') patch.angle = options.angle
    if (options.side === 1 || options.side === -1) patch.side = options.side
    return callDeskTool('director_apply', {
      revision: scene.revision,
      requestId: requestId(`tc-camera-${preset}`),
      operations: [{
        operation: 'camera-motion',
        id: cameraId,
        asset: preset,
        time: 0,
        duration,
        ...(Object.keys(patch).length ? { patch } : {}),
      }],
    })
  }

  async function applyLightingPreset(preset: string): Promise<DeskToolResult> {
    const read = await readDeskScene([])
    if (!read.ok) return read
    return callDeskTool('director_apply', {
      revision: (read.data ?? {}).revision,
      requestId: requestId(`tc-light-${preset}`),
      operations: [{ operation: 'lighting-preset', asset: preset }],
    })
  }

  return {
    attach: (next) => {
      frame = next
      window.addEventListener('message', onMessage)
      startRelayPolling()
    },
    detach: () => {
      window.removeEventListener('message', onMessage)
      stopRelayPolling()
      abortRun?.()
      abortRun = null
      for (const [, waiter] of toolWaiters) waiter({ id: 0, result: { ok: false, error: '导演台已关闭' } })
      toolWaiters.clear()
      toolReady = false
      frame = null
    },
    conversation,
    runTool: callDeskTool,
    applyCameraPreset,
    applyLightingPreset,
  }
}
