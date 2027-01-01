<script setup lang="ts">
// CESH-141：全链路追踪全景还原。输入 requestId / public-chat-turn:*（turnId）/ taskId，
// 对接 GET /admin/request-logs/lookup 分块展示：请求概况与异常 → 阶段 / SQL / 第三方外调
// 时间线 → 小T 工具调用与判决详情 → 关联生成任务状态。
import { computed, ref } from 'vue'
import { Search } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import {
  lookupTraceAggregate,
  type LookupRecord,
  type TraceErrorSnapshot,
  type TraceLookupMatch,
  type TraceLookupResponse,
} from '@/api/observability'
import { formatDateTime, formatDurationMs, formatJson } from '@/utils/format'

const queryInput = ref('')
const loading = ref(false)
const searched = ref(false)
const notFound = ref(false)
const notFoundMessage = ref('')
const result = ref<TraceLookupResponse | null>(null)

const request = computed(() => result.value?.request ?? null)
const timeline = computed(() => {
  const req = request.value
  if (!req) return []
  if (Array.isArray(req.timeline) && req.timeline.length) return req.timeline
  if (req.trace && !req.trace.truncated && Array.isArray(req.trace.events)) return req.trace.events
  return []
})
const traceTruncated = computed(() => Boolean(request.value?.trace?.truncated))
const traceTruncatedPreview = computed(() => request.value?.trace?.preview || '')
const traceError = computed<TraceErrorSnapshot | null>(() => {
  const req = request.value
  if (!req) return null
  if (req.trace?.error) return req.trace.error
  const event = timeline.value.find((item) => item.stage === 'request:error')
  const meta = event?.meta
  return meta && typeof meta === 'object' ? meta as TraceErrorSnapshot : null
})
const timelineStats = computed(() => {
  const events = timeline.value
  const count = (predicate: (stage: string) => boolean) =>
    events.filter((item) => predicate(String(item.stage || ''))).length
  return {
    total: events.length,
    sql: count((stage) => stage === 'db:slow' || stage === 'db:error'),
    outbound: count((stage) => stage === 'outbound:call' || stage === 'outbound:error'),
    errors: count((stage) => stage === 'request:error' || stage === 'outbound:error' || stage === 'db:error'),
  }
})
const traces = computed(() => result.value?.executionTraces.traces ?? [])
const turnRuns = computed(() => result.value?.executionTraces.turnRuns ?? [])
const tasks = computed(() => result.value?.tasks ?? [])

const matchedLabel = computed(() => {
  const map: Record<TraceLookupMatch, string> = {
    requestId: '按 requestId 命中',
    turnId: '按回合 ID 命中',
    taskId: '按任务 ID 命中',
  }
  return result.value ? map[result.value.matchedBy] ?? result.value.matchedBy : ''
})

async function handleSearch() {
  const trimmed = queryInput.value.trim()
  if (!trimmed) {
    ElMessage.warning('请输入 requestId / public-chat-turn:* / taskId')
    return
  }
  if (trimmed.length > 256) {
    ElMessage.warning('查询 ID 过长（上限 256）')
    return
  }
  loading.value = true
  notFound.value = false
  notFoundMessage.value = ''
  result.value = null
  try {
    result.value = await lookupTraceAggregate(trimmed)
    searched.value = true
  } catch (err) {
    searched.value = true
    const status = (err as { status?: number }).status
    if (status === 404) {
      notFound.value = true
      notFoundMessage.value = err instanceof Error ? err.message : '未找到关联追踪记录'
    } else {
      ElMessage.error(err instanceof Error ? err.message : '查询失败')
    }
  } finally {
    loading.value = false
  }
}

function statusTagType(status: number | null): 'success' | 'warning' | 'danger' | 'info' {
  if (status == null) return 'info'
  if (status >= 500) return 'danger'
  if (status >= 400) return 'warning'
  if (status >= 200 && status < 400) return 'success'
  return 'info'
}

function stageCategory(stage: unknown): 'SQL' | '外调' | '异常' | '阶段' {
  const value = String(stage || '')
  if (value.startsWith('db:')) return 'SQL'
  if (value.startsWith('outbound:')) return '外调'
  if (value === 'request:error') return '异常'
  return '阶段'
}

function stageTagType(stage: unknown): 'danger' | 'warning' | 'primary' | 'info' | 'success' {
  const value = String(stage || '')
  if (value === 'db:slow') return 'warning'
  if (value === 'db:error' || value === 'outbound:error' || value === 'request:error') return 'danger'
  if (value === 'outbound:call') return 'primary'
  if (value === 'request:start' || value === 'request:finish') return 'success'
  return 'info'
}

function recordText(row: LookupRecord, key: string): string {
  const value = row[key]
  if (value === null || value === undefined || value === '') return '—'
  return String(value)
}

function recordNumber(row: LookupRecord, key: string): number | null {
  const value = row[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => String(item)).filter((item) => item.length > 0)
}

function toolCallRows(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
}

function verdictTagType(verdict: unknown): 'success' | 'warning' | 'danger' | 'info' {
  const value = String(verdict || '')
  if (value === 'satisfied') return 'success'
  if (value === 'partial') return 'warning'
  if (value === 'failed') return 'danger'
  return 'info'
}

function taskStatusTagType(status: unknown): 'success' | 'warning' | 'danger' | 'info' {
  const value = String(status || '').toLowerCase()
  if (['succeeded', 'success', 'completed', 'done'].includes(value)) return 'success'
  if (['failed', 'error', 'cancelled', 'canceled'].includes(value)) return 'danger'
  if (['running', 'processing', 'queued', 'pending'].includes(value)) return 'warning'
  return 'info'
}
</script>

<template>
  <div class="page-stack">
    <div class="surface-card">
      <div class="section-header">
        <div class="section-title">全链路追踪还原</div>
      </div>
      <div class="section-body">
        <div class="page-toolbar-group">
          <el-input
            v-model="queryInput"
            placeholder="输入 requestId / public-chat-turn:* / taskId"
            clearable
            maxlength="256"
            class="lookup-input"
            @keyup.enter="handleSearch"
          />
          <el-button type="primary" :icon="Search" :loading="loading" @click="handleSearch">查询</el-button>
        </div>
      </div>
    </div>

    <div v-if="searched && notFound" class="surface-card">
      <el-empty :description="notFoundMessage || '未找到关联追踪记录'">
        <template #description>
          <div class="empty-desc">
            <p>{{ notFoundMessage || '未找到与该 ID 关联的任何追踪记录' }}</p>
            <p>支持输入 <code>requestId</code>（如前端一键复制的追踪码）、<code>public-chat-turn:*</code>（小T 回合 ID）或 <code>taskId</code>。</p>
          </div>
        </template>
      </el-empty>
    </div>

    <template v-if="result">
      <div class="lookup-summary">
        <el-tag type="primary" effect="plain" size="small">{{ matchedLabel }}</el-tag>
        <span class="mono-text">{{ result.query }}</span>
      </div>

      <!-- 1. 请求概况与异常 -->
      <div class="surface-card">
        <div class="section-header">
          <div class="section-title">请求概况与异常</div>
          <div class="page-toolbar-group">
            <el-tag v-if="traceError" type="danger" size="small">异常</el-tag>
            <el-tag v-else-if="request" type="success" size="small">无异常快照</el-tag>
          </div>
        </div>
        <div class="section-body">
          <template v-if="request">
            <el-descriptions :column="3" border>
              <el-descriptions-item label="追踪码" :span="2">
                <span class="mono-text">{{ request.id }}</span>
              </el-descriptions-item>
              <el-descriptions-item label="Status">
                <el-tag :type="statusTagType(request.status)" size="small">{{ request.status ?? '—' }}</el-tag>
              </el-descriptions-item>
              <el-descriptions-item label="Method">
                <el-tag size="small">{{ request.method }}</el-tag>
              </el-descriptions-item>
              <el-descriptions-item label="Path" :span="2">
                <span class="mono-text">{{ request.path }}</span>
              </el-descriptions-item>
              <el-descriptions-item label="耗时">
                <span class="tabular-nums">{{ formatDurationMs(request.duration_ms) }}</span>
              </el-descriptions-item>
              <el-descriptions-item label="客户端中止">
                <el-tag :type="request.aborted === 1 ? 'danger' : 'info'" size="small">
                  {{ request.aborted === 1 ? '是' : '否' }}
                </el-tag>
              </el-descriptions-item>
              <el-descriptions-item label="最终阶段">
                <span class="mono-text">{{ request.stage || '—' }}</span>
              </el-descriptions-item>
              <el-descriptions-item label="用户">
                <span class="mono-text">{{ request.user_id || '—' }}</span>
              </el-descriptions-item>
              <el-descriptions-item label="API Key">
                <span class="mono-text">{{ request.api_key_id || '—' }}</span>
              </el-descriptions-item>
              <el-descriptions-item label="开始时间">
                <span class="tabular-nums">{{ formatDateTime(request.started_at) }}</span>
              </el-descriptions-item>
              <el-descriptions-item label="结束时间">
                <span class="tabular-nums">{{ formatDateTime(request.finished_at) }}</span>
              </el-descriptions-item>
              <el-descriptions-item label="落库时间">
                <span class="tabular-nums">{{ formatDateTime(request.created_at) }}</span>
              </el-descriptions-item>
            </el-descriptions>

            <div v-if="traceError" class="error-panel">
              <div class="error-panel__head">
                <el-tag type="danger" size="small" effect="dark">{{ traceError.code || 'error' }}</el-tag>
                <span v-if="traceError.status" class="tabular-nums">HTTP {{ traceError.status }}</span>
              </div>
              <p class="error-panel__message">{{ traceError.message || '—' }}</p>
              <pre v-if="traceError.stack" class="trace-json">{{ traceError.stack }}</pre>
            </div>
          </template>
          <el-empty v-else description="该 ID 未关联落库请求记录（可能仅命中执行 trace / 任务）" />
        </div>
      </div>

      <!-- 2. 阶段 / SQL / 第三方外调时间线 -->
      <div class="surface-card">
        <div class="section-header">
          <div class="section-title">阶段 / SQL / 第三方外调时间线</div>
          <div class="page-toolbar-group">
            <el-tag size="small" effect="plain">事件 {{ timelineStats.total }}</el-tag>
            <el-tag size="small" effect="plain" :type="timelineStats.sql ? 'warning' : 'info'">SQL 慢/错 {{ timelineStats.sql }}</el-tag>
            <el-tag size="small" effect="plain" :type="timelineStats.outbound ? 'primary' : 'info'">外调 {{ timelineStats.outbound }}</el-tag>
            <el-tag size="small" effect="plain" :type="timelineStats.errors ? 'danger' : 'info'">异常 {{ timelineStats.errors }}</el-tag>
          </div>
        </div>
        <div class="section-body">
          <el-alert
            v-if="traceTruncated"
            type="warning"
            :closable="false"
            show-icon
            title="trace 已截断（原始序列化超限），仅展示前缀预览"
          />
          <pre v-if="traceTruncated" class="trace-json">{{ traceTruncatedPreview }}</pre>
          <el-table v-else :data="timeline" stripe>
            <el-table-column label="#" width="56">
              <template #default="{ $index }"><span class="tabular-nums">{{ $index + 1 }}</span></template>
            </el-table-column>
            <el-table-column label="相对时刻" width="110">
              <template #default="{ row }">
                <span class="tabular-nums">{{ formatDurationMs(row.atMs) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="类别" width="78">
              <template #default="{ row }">
                <el-tag :type="stageTagType(row.stage)" size="small" effect="plain">{{ stageCategory(row.stage) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="阶段" width="220">
              <template #default="{ row }">
                <span class="mono-text">{{ row.stage }}</span>
              </template>
            </el-table-column>
            <el-table-column label="详情">
              <template #default="{ row }">
                <span v-if="row.meta === undefined || row.meta === null">—</span>
                <pre v-else class="trace-json">{{ formatJson(row.meta) }}</pre>
              </template>
            </el-table-column>
          </el-table>
          <el-empty v-if="!traceTruncated && timeline.length === 0" description="暂无阶段 / SQL / 外调事件" />
        </div>
      </div>

      <!-- 3. 小T 工具调用与判决详情 -->
      <div class="surface-card">
        <div class="section-header">
          <div class="section-title">小T 工具调用与判决详情</div>
          <div class="page-toolbar-group">
            <el-tag size="small" effect="plain">回合运行 {{ turnRuns.length }}</el-tag>
            <el-tag size="small" effect="plain">执行 trace {{ traces.length }}</el-tag>
          </div>
        </div>
        <div class="section-body">
          <template v-if="turnRuns.length">
            <div v-for="(run, index) in turnRuns" :key="`turn-${recordText(run, 'id')}-${index}`" class="detail-block">
              <div class="detail-block__head">
                <span class="detail-block__title">回合运行</span>
                <el-tag :type="verdictTagType(run.turn_verdict)" size="small">{{ recordText(run, 'turn_verdict') }}</el-tag>
                <el-tag v-if="run.run_outcome" size="small" effect="plain">{{ recordText(run, 'run_outcome') }}</el-tag>
                <span class="mono-text detail-block__id">{{ recordText(run, 'request_id') }}</span>
              </div>
              <el-descriptions :column="3" border size="small">
                <el-descriptions-item label="运行 ID"><span class="mono-text">{{ recordText(run, 'id') }}</span></el-descriptions-item>
                <el-descriptions-item label="会话"><span class="mono-text">{{ recordText(run, 'session_key') }}</span></el-descriptions-item>
                <el-descriptions-item label="请求类型">{{ recordText(run, 'request_kind') }}</el-descriptions-item>
                <el-descriptions-item label="工作流">{{ recordText(run, 'workflow_key') }}</el-descriptions-item>
                <el-descriptions-item label="耗时">
                  <span class="tabular-nums">{{ formatDurationMs(recordNumber(run, 'run_ms')) }}</span>
                </el-descriptions-item>
                <el-descriptions-item label="资产数 / 画布写入">
                  <span class="tabular-nums">{{ recordText(run, 'asset_count') }} / {{ recordText(run, 'canvas_write') }}</span>
                </el-descriptions-item>
                <el-descriptions-item label="创建时间">
                  <span class="tabular-nums">{{ formatDateTime(recordText(run, 'created_at')) }}</span>
                </el-descriptions-item>
                <el-descriptions-item label="判决原因" :span="2">
                  <template v-if="stringList(run.turnVerdictReasons).length">
                    <el-tag v-for="reason in stringList(run.turnVerdictReasons)" :key="reason" size="small" effect="plain" class="chip-gap">
                      {{ reason }}
                    </el-tag>
                  </template>
                  <span v-else>—</span>
                </el-descriptions-item>
                <el-descriptions-item label="诊断标记" :span="3">
                  <template v-if="stringList(run.diagnosticFlags).length">
                    <el-tag v-for="flag in stringList(run.diagnosticFlags)" :key="flag" size="small" type="warning" effect="plain" class="chip-gap">
                      {{ flag }}
                    </el-tag>
                  </template>
                  <span v-else>—</span>
                </el-descriptions-item>
              </el-descriptions>
              <div class="detail-json-grid">
                <div v-if="run.toolStatusSummary">
                  <div class="detail-json-label">工具状态摘要</div>
                  <pre class="trace-json">{{ formatJson(run.toolStatusSummary) }}</pre>
                </div>
                <div v-if="run.agentDecision">
                  <div class="detail-json-label">Agent 判决</div>
                  <pre class="trace-json">{{ formatJson(run.agentDecision) }}</pre>
                </div>
              </div>
            </div>
          </template>

          <template v-if="traces.length">
            <div v-for="(trace, index) in traces" :key="`trace-${recordText(trace, 'id')}-${index}`" class="detail-block">
              <div class="detail-block__head">
                <span class="detail-block__title">执行 trace</span>
                <el-tag :type="taskStatusTagType(trace.status)" size="small">{{ recordText(trace, 'status') }}</el-tag>
                <span class="mono-text detail-block__id">{{ recordText(trace, 'id') }}</span>
              </div>
              <el-descriptions :column="3" border size="small">
                <el-descriptions-item label="Task ID"><span class="mono-text">{{ recordText(trace, 'task_id') }}</span></el-descriptions-item>
                <el-descriptions-item label="逻辑任务"><span class="mono-text">{{ recordText(trace, 'logical_task_id') }}</span></el-descriptions-item>
                <el-descriptions-item label="根 Trace"><span class="mono-text">{{ recordText(trace, 'root_trace_id') }}</span></el-descriptions-item>
                <el-descriptions-item label="请求类型">{{ recordText(trace, 'request_kind') }}</el-descriptions-item>
                <el-descriptions-item label="开始时间">
                  <span class="tabular-nums">{{ formatDateTime(recordText(trace, 'started_at')) }}</span>
                </el-descriptions-item>
                <el-descriptions-item label="结束时间">
                  <span class="tabular-nums">{{ formatDateTime(recordText(trace, 'finished_at')) }}</span>
                </el-descriptions-item>
                <el-descriptions-item label="输入摘要" :span="3">{{ recordText(trace, 'input_summary') }}</el-descriptions-item>
                <el-descriptions-item v-if="trace.error_code || trace.error_detail" label="错误" :span="3">
                  <span class="error-inline">{{ recordText(trace, 'error_code') }}</span>
                  <span class="error-inline__detail">{{ recordText(trace, 'error_detail') }}</span>
                </el-descriptions-item>
              </el-descriptions>
              <div v-if="toolCallRows(trace.toolCalls).length" class="detail-tool-calls">
                <div class="detail-json-label">工具调用</div>
                <el-table :data="toolCallRows(trace.toolCalls)" size="small" border>
                  <el-table-column label="#" width="52">
                    <template #default="{ $index }"><span class="tabular-nums">{{ $index + 1 }}</span></template>
                  </el-table-column>
                  <el-table-column label="工具">
                    <template #default="{ row }"><span class="mono-text">{{ recordText(row, 'name') }}</span></template>
                  </el-table-column>
                  <el-table-column label="状态" width="120">
                    <template #default="{ row }">
                      <el-tag :type="taskStatusTagType(row.status)" size="small" effect="plain">{{ recordText(row, 'status') }}</el-tag>
                    </template>
                  </el-table-column>
                  <el-table-column label="详情">
                    <template #default="{ row }">
                      <pre v-if="row" class="trace-json">{{ formatJson(row) }}</pre>
                    </template>
                  </el-table-column>
                </el-table>
              </div>
              <div class="detail-json-grid">
                <div v-if="trace.decisionLog">
                  <div class="detail-json-label">决策日志</div>
                  <pre class="trace-json">{{ formatJson(trace.decisionLog) }}</pre>
                </div>
                <div v-if="trace.meta">
                  <div class="detail-json-label">Meta</div>
                  <pre class="trace-json">{{ formatJson(trace.meta) }}</pre>
                </div>
              </div>
            </div>
          </template>

          <el-empty
            v-if="turnRuns.length === 0 && traces.length === 0"
            description="未找到关联的小T 回合运行或执行 trace"
          />
        </div>
      </div>

      <!-- 4. 关联生成任务状态 -->
      <div class="surface-card">
        <div class="section-header">
          <div class="section-title">关联生成任务状态</div>
          <div class="page-toolbar-group">
            <el-tag size="small" effect="plain">任务记录 {{ tasks.length }}</el-tag>
          </div>
        </div>
        <div class="section-body">
          <el-table v-if="tasks.length" :data="tasks" stripe>
            <el-table-column type="expand">
              <template #default="{ row }">
                <div class="task-expand">
                  <div v-if="row.data !== undefined && row.data !== null">
                    <div class="detail-json-label">data</div>
                    <pre class="trace-json">{{ formatJson(row.data) }}</pre>
                  </div>
                  <div v-if="row.result !== undefined && row.result !== null">
                    <div class="detail-json-label">result</div>
                    <pre class="trace-json">{{ formatJson(row.result) }}</pre>
                  </div>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="来源" width="130">
              <template #default="{ row }">
                <el-tag size="small" effect="plain">{{ recordText(row, 'source') }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="Task ID" min-width="200">
              <template #default="{ row }"><span class="mono-text">{{ recordText(row, 'task_id') }}</span></template>
            </el-table-column>
            <el-table-column label="Provider / Vendor" width="150">
              <template #default="{ row }">{{ recordText(row, 'provider') !== '—' ? recordText(row, 'provider') : recordText(row, 'vendor') }}</template>
            </el-table-column>
            <el-table-column label="类型" width="130">
              <template #default="{ row }">{{ recordText(row, 'kind') }}</template>
            </el-table-column>
            <el-table-column label="状态" width="110">
              <template #default="{ row }">
                <el-tag :type="taskStatusTagType(row.status)" size="small">{{ recordText(row, 'status') }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="更新时间" width="170">
              <template #default="{ row }">
                <span class="tabular-nums">{{ formatDateTime(recordText(row, 'updated_at')) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="完成时间" width="170">
              <template #default="{ row }">
                <span class="tabular-nums">{{ formatDateTime(recordText(row, 'completed_at')) }}</span>
              </template>
            </el-table-column>
          </el-table>
          <el-empty v-else description="未找到关联的生成任务" />
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.lookup-input {
  width: 460px;
  max-width: 100%;
}

.lookup-summary {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 2px;
}

.empty-desc {
  text-align: left;
  font-size: 13px;
  line-height: 1.8;
  color: var(--text-secondary);
}

.empty-desc code {
  background: #f1f5f9;
  padding: 0 4px;
  border-radius: 4px;
}

.trace-json {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 280px;
  overflow: auto;
}

.error-panel {
  margin-top: 12px;
  padding: 12px 14px;
  border: 1px solid rgba(239, 68, 68, 0.3);
  border-radius: 8px;
  background: rgba(239, 68, 68, 0.06);
}

.error-panel__head {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
}

.error-panel__message {
  margin: 8px 0 0;
  font-size: 13px;
  font-weight: 500;
  word-break: break-word;
}

.error-panel .trace-json {
  margin-top: 8px;
}

.detail-block {
  padding: 12px 0;
  border-bottom: 1px solid var(--border-color, #e5e7eb);
}

.detail-block:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.detail-block__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.detail-block__title {
  font-size: 13px;
  font-weight: 600;
}

.detail-block__id {
  font-size: 12px;
  word-break: break-all;
}

.detail-json-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 10px;
  margin-top: 10px;
}

.detail-json-label {
  margin-bottom: 4px;
  font-size: 12px;
  color: var(--text-secondary, #6b7280);
}

.detail-tool-calls {
  margin-top: 10px;
}

.chip-gap {
  margin-right: 6px;
  margin-bottom: 4px;
}

.error-inline {
  font-family: var(--font-mono, monospace);
  font-size: 12px;
  color: #dc2626;
}

.error-inline__detail {
  margin-left: 8px;
  font-size: 12px;
}

.task-expand {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 4px 12px 8px;
}
</style>
