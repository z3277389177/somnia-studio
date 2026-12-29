<script setup lang="ts">
// EXP-84 P0-2：请求追踪（按 requestId 检索落库行 + trace 阶段时间线）。
// 空态诚实提示（契约 §3 覆盖面语义 / RISK-D5）：api_request_logs 仅落库慢
// （默认 ≥30s，REQUEST_TRACE_SLOW_MS 可配）或客户端中止的请求。
import { computed, ref } from 'vue'
import { Search } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import {
  getRequestLogById,
  isTruncatedTrace,
  type RequestLogRow,
} from '@/api/observability'
import { formatDateTime, formatDurationMs, formatJson } from '@/utils/format'

const requestIdInput = ref('')
const loading = ref(false)
const searched = ref(false)
const notFound = ref(false)
const logRow = ref<RequestLogRow | null>(null)

const traceEvents = computed(() => {
  const trace = logRow.value?.trace
  if (!trace || isTruncatedTrace(trace)) return []
  return trace.events || []
})

const traceTruncated = computed(() => isTruncatedTrace(logRow.value?.trace ?? null))

const truncatedInfo = computed(() => {
  const trace = logRow.value?.trace
  if (!isTruncatedTrace(trace)) return null
  return trace
})

const truncatedDescription = computed(() => {
  if (!truncatedInfo.value) return ''
  return 'trace_json 序列化超限（原始 ' + truncatedInfo.value.originalLength.toLocaleString() + ' 字符），仅展示前 18000 字符预览。'
})

async function handleSearch() {
  const trimmed = requestIdInput.value.trim()
  if (!trimmed) {
    ElMessage.warning('请输入 requestId')
    return
  }
  if (trimmed.length > 128) {
    // 与服务端 R-1 口径一致：超 128 必然无记录，直接按未命中呈现
    searched.value = true
    notFound.value = true
    logRow.value = null
    return
  }
  loading.value = true
  notFound.value = false
  logRow.value = null
  try {
    const res = await getRequestLogById(trimmed)
    logRow.value = res.requestLog
    searched.value = true
  } catch (err) {
    const status = (err as { status?: number }).status
    if (status === 404) {
      searched.value = true
      notFound.value = true
    } else {
      searched.value = true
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
</script>

<template>
  <div class="page-stack">
    <div class="surface-card">
      <div class="section-header">
        <div class="section-title">按 requestId 检索落库请求</div>
      </div>
      <div class="section-body">
        <div class="page-toolbar-group">
          <el-input
            v-model="requestIdInput"
            placeholder="输入 requestId（如 fe_… / 请求头 X-Trace-ID 返回值）"
            clearable
            class="rid-input"
            @keyup.enter="handleSearch"
          />
          <el-button type="primary" :icon="Search" :loading="loading" @click="handleSearch">查询</el-button>
        </div>
        <el-alert
          type="info"
          :closable="false"
          show-icon
          title="覆盖面说明（诚实空态）"
          description="api_request_logs 仅落库「慢（默认 ≥30 秒，REQUEST_TRACE_SLOW_MS 可配）或客户端中止」的请求；普通快请求不落库——按 ID 还原普通请求请走服务端 stdout JSON 日志按 ID grep（app_error / http_debug / request_trace / muse2api 日志行均已携带请求 ID）。"
          class="coverage-note"
        />
      </div>
    </div>

    <div v-if="searched && notFound" class="surface-card">
      <el-empty description="未找到该 requestId">
        <template #description>
          <div class="empty-desc">
            <p>未找到该 requestId——「api_request_logs」仅落库慢（默认 ≥30s，<code>REQUEST_TRACE_SLOW_MS</code> 可配）或客户端中止的请求。</p>
            <p>普通请求的还原走服务端 stdout JSON 日志按 ID grep（hono-api：<code>app_error</code> / <code>http_debug</code> / <code>request_trace</code>；muse2api：出站与异常行）。</p>
          </div>
        </template>
      </el-empty>
    </div>

    <template v-if="logRow">
      <div class="surface-card">
        <div class="section-header">
          <div class="section-title">请求记录</div>
          <div class="page-toolbar-group">
            <span class="mono-text">{{ logRow.id }}</span>
          </div>
        </div>
        <div class="section-body">
          <el-descriptions :column="3" border>
            <el-descriptions-item label="Method">
              <el-tag size="small">{{ logRow.method }}</el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="Path" :span="2">
              <span class="mono-text">{{ logRow.path }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="Status">
              <el-tag :type="statusTagType(logRow.status)" size="small">{{ logRow.status ?? '—' }}</el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="耗时">
              <span class="tabular-nums">{{ formatDurationMs(logRow.duration_ms) }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="客户端中止">
              <el-tag :type="logRow.aborted === 1 ? 'danger' : 'info'" size="small">
                {{ logRow.aborted === 1 ? '是' : '否' }}
              </el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="最终阶段">
              {{ logRow.stage || '—' }}
            </el-descriptions-item>
            <el-descriptions-item label="用户">
              <span class="mono-text">{{ logRow.user_id || '—' }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="API Key">
              <span class="mono-text">{{ logRow.api_key_id || '—' }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="开始时间">
              <span class="tabular-nums">{{ formatDateTime(logRow.started_at) }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="结束时间">
              <span class="tabular-nums">{{ formatDateTime(logRow.finished_at) }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="落库时间">
              <span class="tabular-nums">{{ formatDateTime(logRow.created_at) }}</span>
            </el-descriptions-item>
          </el-descriptions>
        </div>
      </div>

      <div class="surface-card">
        <div class="section-header">
          <div class="section-title">trace 阶段时间线</div>
        </div>
        <div class="section-body">
          <el-alert
            v-if="truncatedInfo"
            type="warning"
            :closable="false"
            show-icon
            title="trace 已截断"
            :description="truncatedDescription"
          />
          <pre v-if="truncatedInfo" class="trace-json">{{ truncatedInfo.preview }}</pre>
          <el-table v-else :data="traceEvents" stripe>
            <el-table-column label="#" width="60">
              <template #default="{ $index }"><span class="tabular-nums">{{ $index + 1 }}</span></template>
            </el-table-column>
            <el-table-column label="相对时刻" width="120">
              <template #default="{ row }">
                <span class="tabular-nums">{{ formatDurationMs(row.atMs) }}</span>
              </template>
            </el-table-column>
            <el-table-column prop="stage" label="阶段" width="220">
              <template #default="{ row }"><span class="mono-text">{{ row.stage }}</span></template>
            </el-table-column>
            <el-table-column label="meta">
              <template #default="{ row }">
                <span v-if="row.meta === undefined || row.meta === null">—</span>
                <pre v-else class="trace-json">{{ formatJson(row.meta) }}</pre>
              </template>
            </el-table-column>
          </el-table>
          <el-empty
            v-if="!traceTruncated && traceEvents.length === 0"
            description="该记录无 trace 事件（trace_json 为空或不可解析）"
          />
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.rid-input {
  width: 420px;
  max-width: 100%;
}

.coverage-note {
  margin-top: 12px;
}

.empty-desc {
  text-align: left;
  font-size: 13px;
  line-height: 1.8;
  color: var(--text-secondary);
}

.empty-desc code {
  background: var(--surface-hover, rgba(128, 128, 128, 0.12));
  padding: 0 4px;
  border-radius: 4px;
}

.trace-json {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 320px;
  overflow: auto;
}
</style>
