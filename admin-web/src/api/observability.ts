import { apiRequest } from './http'

// EXP-84 P0-2：按 requestId 检索落库请求记录（OBS-01，只读）。
// 覆盖面语义（诚实空态）：hono-api `api_request_logs` 仅落库慢（默认 ≥30s，
// REQUEST_TRACE_SLOW_MS 可配）或客户端中止的请求——普通请求还原走服务端
// stdout JSON 日志按 ID grep。

/** trace 事件（trace_json 解析后正常态 events 成员） */
export interface TraceEvent {
  atMs: number
  stage: string
  meta?: unknown
}

/** trace 双形态（契约精化 R-2）：正常态 / 截断包装对象（truncated===true 判据） */
export type RequestTrace = {
  abortedAtMs?: number
  stage: string
  events: TraceEvent[]
} | {
  truncated: true
  originalLength: number
  preview: string
} | null

/** 落库整行（snake_case 原始字段，契约 §3 字段表） */
export interface RequestLogRow {
  id: string
  user_id: string | null
  api_key_id: string | null
  method: string
  path: string
  status: number | null
  stage: string | null
  aborted: number // 0|1 整型（非布尔）
  started_at: string
  finished_at: string | null
  duration_ms: number | null
  created_at: string
  updated_at: string
  trace: RequestTrace
}

export interface RequestLogResponse {
  requestLog: RequestLogRow
}

export function isTruncatedTrace(trace: RequestTrace | undefined): trace is { truncated: true; originalLength: number; preview: string } {
  return !!trace && (trace as { truncated?: boolean }).truncated === true
}

/** 按 requestId 检索（未命中由调用方按 404 呈现诚实空态提示） */
export function getRequestLogById(requestId: string): Promise<RequestLogResponse> {
  const trimmed = requestId.trim()
  return apiRequest<RequestLogResponse>(`/admin/request-logs/${encodeURIComponent(trimmed)}`)
}

// ---------------------------------------------------------------------------
// CESH-143 / CESH-141：多维全景聚合查询（requestId / public-chat-turn:* / taskId）。
// 返回 request（含 trace + timeline）、executionTraces（traces / turnRuns）与 tasks。
// ---------------------------------------------------------------------------

export type TraceLookupMatch = 'requestId' | 'turnId' | 'taskId'

export interface LookupTrace {
  abortedAtMs?: number
  stage?: string
  events?: TraceEvent[]
  error?: TraceErrorSnapshot | null
  truncated?: boolean
  originalLength?: number
  preview?: string
}

export interface LookupRequestRecord {
  id: string
  user_id: string | null
  api_key_id: string | null
  method: string
  path: string
  status: number | null
  stage: string | null
  aborted: number
  started_at: string
  finished_at: string | null
  duration_ms: number | null
  created_at: string
  updated_at: string
  trace: LookupTrace | null
  timeline: TraceEvent[]
}

export interface TraceErrorSnapshot {
  code?: string | null
  message?: string
  status?: number
  stack?: string | null
}

export type LookupRecord = Record<string, unknown>

export interface TraceLookupResponse {
  matchedBy: TraceLookupMatch
  query: string
  request: LookupRequestRecord | null
  executionTraces: {
    traces: LookupRecord[]
    turnRuns: LookupRecord[]
  }
  tasks: LookupRecord[]
}

export function lookupTraceAggregate(query: string): Promise<TraceLookupResponse> {
  const trimmed = query.trim()
  return apiRequest<TraceLookupResponse>('/admin/request-logs/lookup', { query: { q: trimmed } })
}
