<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { Connection, CopyDocument, Plus, Refresh, Search } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  clearMuseAccountCooldown,
  createMuseExtensionToken,
  deleteMuseAccount,
  downloadMuseExtensionZip,
  fetchMuseAccountQuota,
  fetchMusePoolQuota,
  getMuseKeepaliveStatus,
  getMusePoolStatus,
  importMuseAccounts,
  patchMuseAccount,
  reloginMuseAccount,
  testMuseAccount,
  testMuseAccountProxy,
  triggerMuseAccountKeepalive,
  triggerMuseAllKeepalive,
  updateMuseAccountCookies,
  type MuseAccount,
  type MuseExtensionToken,
  type MuseKeepaliveStatus,
  type MuseNodeInfo,
  type MusePoolStatusResponse,
} from '@/api/musePool'
import { formatDateTime, formatNumber, formatSecondsLeft } from '@/utils/format'

const loading = ref(false)
const actionBusy = ref<string | null>(null)
const selectedNodeId = ref<string>('')
const nodes = ref<MuseNodeInfo[]>([])
const poolStatus = ref<MusePoolStatusResponse | null>(null)
const keepalive = ref<MuseKeepaliveStatus | null>(null)
const loadError = ref<string | null>(null)

const filterStatus = ref<'all' | 'healthy' | 'cooldown' | 'error' | 'disabled'>('all')
const keyword = ref('')

// 导号弹窗
const importVisible = ref(false)
const importMode = ref<'header' | 'json' | 'batch'>('header')
const importForm = reactive({
  label: '',
  cookieHeader: '',
  cookiesJson: '',
  batchText: '',
  proxyServer: '',
  proxyUsername: '',
  proxyPassword: '',
})

// 编辑/代理弹窗
const editVisible = ref(false)
const editTarget = ref<MuseAccount | null>(null)
const editForm = reactive({
  label: '',
  enabled: true,
  proxyServer: '',
  proxyUsername: '',
  proxyPassword: '',
  clearProxy: false,
})

// 更新 Cookie 弹窗
const cookieVisible = ref(false)
const cookieTarget = ref<MuseAccount | null>(null)
const cookieHeaderInput = ref('')

// 浏览器扩展导入弹窗（CESH-110）
const extVisible = ref(false)
const extBusy = ref<'download' | 'token' | null>(null)
const extToken = ref<MuseExtensionToken | null>(null)
const extRemaining = ref(0)
let extTimer: ReturnType<typeof setInterval> | null = null

function clearExtCountdown() {
  if (extTimer) clearInterval(extTimer)
  extTimer = null
}

function startExtCountdown(expiresAt: string) {
  clearExtCountdown()
  const tick = () => {
    extRemaining.value = Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000))
  }
  tick()
  extTimer = setInterval(tick, 1000)
}

const extCountdownText = computed(() => {
  const m = Math.floor(extRemaining.value / 60)
  const s = extRemaining.value % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
})

async function handleDownloadExtension() {
  extBusy.value = 'download'
  try {
    await downloadMuseExtensionZip()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '下载失败')
  } finally {
    extBusy.value = null
  }
}

async function handleGenerateExtToken() {
  extBusy.value = 'token'
  try {
    extToken.value = await createMuseExtensionToken()
    startExtCountdown(extToken.value.expiresAt)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '生成连接码失败')
  } finally {
    extBusy.value = null
  }
}

async function copyExtCode() {
  if (!extToken.value) return
  try {
    await navigator.clipboard.writeText(extToken.value.connectCode)
    ElMessage.success('连接码已复制')
  } catch {
    ElMessage.warning('复制失败，请手动选择复制')
  }
}

const accounts = computed(() => poolStatus.value?.accounts || [])

const runtimeTag = computed<{ type: 'success' | 'info' | 'warning'; text: string }>(() => {
  const s = poolStatus.value
  const mode = (s?.transport || '').trim().toLowerCase()
  if (mode === 'noise') {
    if (s?.noise_available === false) return { type: 'warning', text: 'Noise 纯协议不可用' }
    return { type: 'success', text: s?.rust_worker ? 'Noise 纯协议 · Rust' : 'Noise 纯协议' }
  }
  if (mode === 'browser') {
    return s?.browser_running
      ? { type: 'success', text: 'CDP 浏览器在线' }
      : { type: 'info', text: 'CDP 浏览器待机' }
  }
  if (s?.browser_running) return { type: 'success', text: 'CDP 浏览器在线' }
  return { type: 'info', text: 'CDP 浏览器待机' }
})

function hasVideoCooldown(acc: MuseAccount): boolean {
  return (acc.video_cooldown_left ?? 0) > 0
}

function hasBreakerCooldown(acc: MuseAccount): boolean {
  return (acc.cooldown_left ?? 0) > 0
}

const summary = computed(() => {
  const list = accounts.value
  const s = poolStatus.value?.stats
  const cooldown = list.filter((a) => hasVideoCooldown(a) || hasBreakerCooldown(a)).length
  return {
    total: s?.total ?? list.length,
    healthy: s?.healthy ?? list.filter((a) => a.enabled && a.ok === true).length,
    cooldown,
    abnormal: (s?.error ?? 0) + (s?.expired ?? 0),
    disabled: s?.disabled ?? list.filter((a) => !a.enabled).length,
  }
})

const filteredAccounts = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return accounts.value.filter((acc) => {
    if (filterStatus.value === 'healthy' && !(acc.enabled && acc.ok === true && !hasVideoCooldown(acc) && !hasBreakerCooldown(acc))) {
      return false
    }
    if (filterStatus.value === 'cooldown' && !hasVideoCooldown(acc) && !hasBreakerCooldown(acc)) {
      return false
    }
    if (filterStatus.value === 'error' && acc.ok !== false && acc.essential_ok !== false) {
      return false
    }
    if (filterStatus.value === 'disabled' && acc.enabled) {
      return false
    }
    if (!q) return true
    return (
      acc.id.toLowerCase().includes(q)
      || (acc.label || '').toLowerCase().includes(q)
      || (acc.proxy?.server || '').toLowerCase().includes(q)
      || (acc.note || '').toLowerCase().includes(q)
    )
  })
})

function accountStateTag(acc: MuseAccount): { type: 'success' | 'warning' | 'danger' | 'info'; text: string } {
  if (!acc.enabled) return { type: 'info', text: '已停用' }
  if (hasBreakerCooldown(acc)) return { type: 'warning', text: '熔断冷却' }
  if (hasVideoCooldown(acc)) return { type: 'warning', text: '视频冷却' }
  if (acc.ok === false || acc.essential_ok === false) return { type: 'danger', text: '异常' }
  if (acc.ok === true) return { type: 'success', text: '可用' }
  return { type: 'info', text: '待检测' }
}

async function loadData() {
  loading.value = true
  loadError.value = null
  const nid = selectedNodeId.value || undefined
  try {
    const [statusRes, keepaliveRes] = await Promise.all([
      getMusePoolStatus(nid),
      getMuseKeepaliveStatus(nid).catch(() => null),
    ])
    poolStatus.value = statusRes
    keepalive.value = keepaliveRes
    if (statusRes.nodes?.length) {
      nodes.value = statusRes.nodes
      if (!selectedNodeId.value) {
        const def = statusRes.nodes.find((n) => n.default) || statusRes.nodes[0]
        if (def) selectedNodeId.value = def.id
      }
    }
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '无法加载 Muse 号池状态'
  } finally {
    loading.value = false
  }
}

async function handleToggleEnabled(acc: MuseAccount, enabled: boolean) {
  actionBusy.value = `toggle:${acc.id}`
  try {
    await patchMuseAccount(acc.id, { enabled }, selectedNodeId.value || undefined)
    ElMessage.success(enabled ? '账号已启用' : '账号已停用')
    await loadData()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '切换失败')
  } finally {
    actionBusy.value = null
  }
}

async function handleImport() {
  const payload: {
    label?: string
    cookies?: Record<string, string>
    cookie_header?: string
    batch?: string
    proxy?: { server: string; username?: string; password?: string } | null
  } = {}

  if (importForm.label.trim()) payload.label = importForm.label.trim()
  if (importMode.value === 'header') {
    if (!importForm.cookieHeader.trim()) return ElMessage.warning('请输入 Cookie Header')
    payload.cookie_header = importForm.cookieHeader.trim()
  } else if (importMode.value === 'json') {
    try {
      payload.cookies = JSON.parse(importForm.cookiesJson)
    } catch {
      return ElMessage.warning('Cookies JSON 格式无效')
    }
  } else {
    if (!importForm.batchText.trim()) return ElMessage.warning('请输入批量导号内容')
    payload.batch = importForm.batchText.trim()
  }

  if (importForm.proxyServer.trim()) {
    payload.proxy = {
      server: importForm.proxyServer.trim(),
      username: importForm.proxyUsername.trim() || undefined,
      password: importForm.proxyPassword.trim() || undefined,
    }
  }

  actionBusy.value = 'import'
  try {
    const res = await importMuseAccounts(payload, selectedNodeId.value || undefined)
    ElMessage.success(`成功导入 ${res.count} 个账号${res.warning ? `（${res.warning}）` : ''}`)
    importVisible.value = false
    importForm.label = ''
    importForm.cookieHeader = ''
    importForm.cookiesJson = ''
    importForm.batchText = ''
    importForm.proxyServer = ''
    importForm.proxyUsername = ''
    importForm.proxyPassword = ''
    await loadData()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '导入失败')
  } finally {
    actionBusy.value = null
  }
}

function openEdit(acc: MuseAccount) {
  editTarget.value = acc
  editForm.label = acc.label || ''
  editForm.enabled = acc.enabled
  editForm.proxyServer = acc.proxy?.server || ''
  editForm.proxyUsername = acc.proxy?.username || ''
  editForm.proxyPassword = ''
  editForm.clearProxy = false
  editVisible.value = true
}

async function handleSaveEdit() {
  if (!editTarget.value) return
  actionBusy.value = `edit:${editTarget.value.id}`
  try {
    const body: { label?: string; enabled?: boolean; proxy?: { server: string; username?: string; password?: string | null } | null } = {
      label: editForm.label.trim(),
      enabled: editForm.enabled,
    }
    if (editForm.clearProxy) {
      body.proxy = null
    } else if (editForm.proxyServer.trim()) {
      body.proxy = {
        server: editForm.proxyServer.trim(),
        username: editForm.proxyUsername.trim() || undefined,
        ...(editForm.proxyPassword ? { password: editForm.proxyPassword } : {}),
      }
    }
    await patchMuseAccount(editTarget.value.id, body, selectedNodeId.value || undefined)
    ElMessage.success('账号配置已保存')
    editVisible.value = false
    await loadData()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    actionBusy.value = null
  }
}

function openCookieDialog(acc: MuseAccount) {
  cookieTarget.value = acc
  cookieHeaderInput.value = ''
  cookieVisible.value = true
}

async function handleSaveCookies() {
  if (!cookieTarget.value || !cookieHeaderInput.value.trim()) {
    return ElMessage.warning('请输入新的 Cookie')
  }
  actionBusy.value = `cookie:${cookieTarget.value.id}`
  try {
    await updateMuseAccountCookies(
      cookieTarget.value.id,
      { cookie_header: cookieHeaderInput.value.trim() },
      selectedNodeId.value || undefined,
    )
    ElMessage.success('Cookie 已更新')
    cookieVisible.value = false
    await loadData()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新 Cookie 失败')
  } finally {
    actionBusy.value = null
  }
}

async function runAccountAction(key: string, fn: () => Promise<unknown>, successText: string) {
  actionBusy.value = key
  try {
    await fn()
    ElMessage.success(successText)
    await loadData()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败')
  } finally {
    actionBusy.value = null
  }
}

async function handleTestAccount(acc: MuseAccount) {
  actionBusy.value = `test:${acc.id}`
  try {
    const res = await testMuseAccount(acc.id, selectedNodeId.value || undefined)
    if (res.ok) ElMessage.success(res.message || '账号可用性检测通过')
    else ElMessage.warning(res.message || '账号检测异常')
    await loadData()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '检测失败')
  } finally {
    actionBusy.value = null
  }
}

async function handleTestProxy(acc: MuseAccount) {
  actionBusy.value = `proxy:${acc.id}`
  try {
    const res = await testMuseAccountProxy(acc.id, undefined, selectedNodeId.value || undefined)
    if (res.ok) {
      ElMessage.success(`代理连通正常${res.exit_ip ? ` · 出口 ${res.exit_ip}` : ''}`)
    } else {
      ElMessage.warning(res.message || '代理测试未通过')
    }
    await loadData()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '代理测试失败')
  } finally {
    actionBusy.value = null
  }
}

async function handleTestDraftProxy() {
  if (!editTarget.value || !editForm.proxyServer.trim()) {
    return ElMessage.warning('请先填写代理地址')
  }
  actionBusy.value = 'test-draft-proxy'
  try {
    const res = await testMuseAccountProxy(
      editTarget.value.id,
      {
        server: editForm.proxyServer.trim(),
        username: editForm.proxyUsername.trim() || undefined,
        ...(editForm.proxyPassword ? { password: editForm.proxyPassword } : {}),
      },
      selectedNodeId.value || undefined,
    )
    if (res.ok) {
      ElMessage.success(`代理连通正常${res.exit_ip ? ` · 出口 ${res.exit_ip}` : ''}`)
    } else {
      ElMessage.warning(res.message || '代理测试未通过')
    }
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '代理测试失败')
  } finally {
    actionBusy.value = null
  }
}

async function handleDelete(acc: MuseAccount) {
  try {
    await ElMessageBox.confirm(`确认删除账号「${acc.label || acc.id}」？`, '删除账号', { type: 'warning' })
  } catch {
    return
  }
  await runAccountAction(
    `del:${acc.id}`,
    () => deleteMuseAccount(acc.id, selectedNodeId.value || undefined),
    '账号已删除',
  )
}

onMounted(loadData)
onBeforeUnmount(clearExtCountdown)
</script>

<template>
  <div class="page-stack" v-loading="loading">
    <!-- 顶部操作栏 -->
    <div class="page-toolbar">
      <div class="page-toolbar-group">
        <el-select
          v-if="nodes.length > 1"
          v-model="selectedNodeId"
          style="width: 190px"
          placeholder="选择节点"
          @change="loadData"
        >
          <el-option v-for="n in nodes" :key="n.id" :label="n.name || n.id" :value="n.id" />
        </el-select>
        <el-tag :type="runtimeTag.type">
          {{ runtimeTag.text }}
        </el-tag>
        <el-tag v-if="keepalive" :type="keepalive.running ? 'warning' : 'info'" effect="plain">
          保活：{{ keepalive.running ? '执行中' : `上次 ${formatDateTime(keepalive.last_run)}` }}
        </el-tag>
      </div>

      <div class="page-toolbar-group">
        <el-button
          :loading="actionBusy === 'all-keepalive'"
          @click="runAccountAction('all-keepalive', () => triggerMuseAllKeepalive(true, selectedNodeId || undefined), '已触发全量保活')"
        >
          全量保活
        </el-button>
        <el-button
          :loading="actionBusy === 'pool-quota'"
          @click="runAccountAction('pool-quota', () => fetchMusePoolQuota(selectedNodeId || undefined), '已刷新额度')"
        >
          探测额度
        </el-button>
        <el-button type="primary" :icon="Plus" @click="importVisible = true">导入账号</el-button>
        <el-button :icon="Connection" @click="extVisible = true">扩展导入</el-button>
        <el-button :icon="Refresh" @click="loadData">刷新</el-button>
      </div>
    </div>

    <el-alert v-if="loadError" :title="loadError" type="error" show-icon :closable="false" />

    <!-- 号池水位统计 -->
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-card__label">总账号</div>
        <div class="kpi-card__value">{{ formatNumber(summary.total) }}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">可用健康</div>
        <div class="kpi-card__value" style="color: #10b981">{{ formatNumber(summary.healthy) }}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">冷却中</div>
        <div class="kpi-card__value" style="color: #f59e0b">{{ formatNumber(summary.cooldown) }}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">异常 / 过期</div>
        <div class="kpi-card__value" style="color: #ef4444">{{ formatNumber(summary.abnormal) }}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">已停用</div>
        <div class="kpi-card__value" style="color: #64748b">{{ formatNumber(summary.disabled) }}</div>
      </div>
    </div>

    <!-- 账号表格 -->
    <div class="surface-card">
      <div class="section-header">
        <div class="page-toolbar-group">
          <el-radio-group v-model="filterStatus" size="small">
            <el-radio-button value="all">全部</el-radio-button>
            <el-radio-button value="healthy">可用</el-radio-button>
            <el-radio-button value="cooldown">冷却中</el-radio-button>
            <el-radio-button value="error">异常</el-radio-button>
            <el-radio-button value="disabled">已停用</el-radio-button>
          </el-radio-group>
          <el-input
            v-model="keyword"
            size="small"
            clearable
            placeholder="搜索标签 / ID / 代理"
            :prefix-icon="Search"
            style="width: 220px"
          />
        </div>
        <div v-if="keepalive?.next_run" class="mono-text" style="color: var(--text-muted)">
          下次保活：{{ formatDateTime(keepalive.next_run) }}
        </div>
      </div>

      <div class="section-body">
        <el-table :data="filteredAccounts" stripe style="width: 100%">
          <el-table-column label="账号" min-width="140">
            <template #default="{ row }">
              <div style="font-weight: 600">{{ row.label || row.id }}</div>
              <div class="mono-text" style="color: var(--text-muted)">{{ row.id }}</div>
            </template>
          </el-table-column>

          <el-table-column label="状态" width="90">
            <template #default="{ row }">
              <el-tag :type="accountStateTag(row).type" size="small">
                {{ accountStateTag(row).text }}
              </el-tag>
            </template>
          </el-table-column>

          <el-table-column label="启停" width="68">
            <template #default="{ row }">
              <el-switch
                :model-value="row.enabled"
                :loading="actionBusy === `toggle:${row.id}`"
                @change="(v: string | number | boolean) => handleToggleEnabled(row, Boolean(v))"
              />
            </template>
          </el-table-column>

          <el-table-column label="代理" min-width="104">
            <template #default="{ row }">
              <template v-if="row.proxy?.server">
                <div class="mono-text">{{ row.proxy.server }}</div>
                <div v-if="row.proxy_status?.exit_ip" class="mono-text" style="color: #10b981">
                  出口 {{ row.proxy_status.exit_ip }}
                </div>
              </template>
              <span v-else style="color: var(--text-muted)">直连</span>
            </template>
          </el-table-column>

          <el-table-column label="额度" min-width="120">
            <template #default="{ row }">
              <template v-if="row.quota?.found">
                <div class="tabular-nums">
                  <el-tag size="small" effect="plain">{{ row.quota.plan || 'Plan' }}</el-tag>
                  <span style="margin-left: 6px">周用 {{ row.quota.weekly_used_pct ?? 0 }}%</span>
                </div>
                <div v-if="row.quota.extra_left" class="mono-text" style="color: var(--text-muted)">
                  额外剩余 {{ row.quota.extra_left }}
                </div>
                <div v-if="row.quota.weekly_reset_at || row.quota.weekly_reset" class="mono-text" style="color: var(--text-muted)">
                  重置 {{ row.quota.weekly_reset_at ? formatDateTime(row.quota.weekly_reset_at) : row.quota.weekly_reset }}
                </div>
              </template>
              <span v-else style="color: var(--text-muted)">—</span>
            </template>
          </el-table-column>

          <el-table-column label="视频冷却" width="96">
            <template #default="{ row }">
              <span v-if="row.video_cooldown_left && row.video_cooldown_left > 0" class="tabular-nums" style="color: #f59e0b; font-weight: 600">
                {{ formatSecondsLeft(row.video_cooldown_left) }}
              </span>
              <span v-else class="tabular-nums" style="color: var(--text-muted)">
                24h: {{ row.video_24h_count ?? 0 }}<template v-if="typeof row.video_24h_sec === 'number'"> · {{ row.video_24h_sec }}s</template>
              </span>
              <div v-if="typeof row.video_7d_count === 'number'" class="mono-text" style="color: var(--text-muted)">
                7d: {{ row.video_7d_count }} · {{ row.video_7d_sec ?? 0 }}s
              </div>
            </template>
          </el-table-column>

          <el-table-column label="熔断" width="160">
            <template #default="{ row }">
              <template v-if="row.consecutive_failures || hasBreakerCooldown(row) || row.probe_result">
                <div
                  v-if="row.cooldown_left && row.cooldown_left > 0"
                  class="tabular-nums"
                  style="color: #ef4444; font-weight: 600"
                >
                  冷却 {{ formatSecondsLeft(row.cooldown_left) }}
                </div>
                <div v-else-if="row.consecutive_failures" class="tabular-nums" style="color: #f59e0b">
                  连续失败 {{ row.consecutive_failures }}
                </div>
                <div
                  v-if="row.cooldown_reason"
                  class="mono-text"
                  style="color: var(--text-muted); white-space: normal; word-break: break-word; line-height: 1.4"
                  :title="row.cooldown_reason"
                >
                  {{ row.cooldown_reason }}
                </div>
                <div
                  v-if="row.probe_result"
                  class="mono-text"
                  style="color: var(--text-muted)"
                  :title="formatDateTime(row.last_probe_at)"
                >
                  探针 {{ row.probe_result }}
                </div>
              </template>
              <span v-else style="color: var(--text-muted)">—</span>
            </template>
          </el-table-column>

          <el-table-column label="Cookie / 过期" min-width="120">
            <template #default="{ row }">
              <div class="tabular-nums">{{ row.cookie_count ?? 0 }} 条 · {{ row.one_tap_ready ? 'One-Tap' : '常规' }}</div>
              <div class="mono-text" style="color: var(--text-muted)">{{ formatDateTime(row.expires_at) }}</div>
            </template>
          </el-table-column>

          <el-table-column label="使用" width="56" align="right">
            <template #default="{ row }">
              <span class="tabular-nums">{{ formatNumber(row.use_count ?? 0) }}</span>
            </template>
          </el-table-column>

          <el-table-column label="操作" width="172" fixed="right">
            <template #default="{ row }">
              <el-space wrap :size="4">
                <el-button size="small" link type="primary" :loading="actionBusy === `test:${row.id}`" @click="handleTestAccount(row)">
                  测活
                </el-button>
                <el-button size="small" link type="primary" :loading="actionBusy === `proxy:${row.id}`" @click="handleTestProxy(row)">
                  测代理
                </el-button>
                <el-button
                  size="small"
                  link
                  type="primary"
                  :loading="actionBusy === `quota:${row.id}`"
                  @click="runAccountAction(`quota:${row.id}`, () => fetchMuseAccountQuota(row.id, selectedNodeId || undefined), '额度已刷新')"
                >
                  查额度
                </el-button>
                <el-button
                  v-if="hasVideoCooldown(row) || hasBreakerCooldown(row)"
                  size="small"
                  link
                  type="warning"
                  :loading="actionBusy === `cd:${row.id}`"
                  @click="runAccountAction(`cd:${row.id}`, () => clearMuseAccountCooldown(row.id, selectedNodeId || undefined), '已清除冷却')"
                >
                  清冷却
                </el-button>
                <el-dropdown trigger="click">
                  <el-button size="small" link>更多</el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item @click="openEdit(row)">编辑 / 代理配置</el-dropdown-item>
                      <el-dropdown-item @click="openCookieDialog(row)">更新 Cookie</el-dropdown-item>
                      <el-dropdown-item @click="runAccountAction(`ka:${row.id}`, () => triggerMuseAccountKeepalive(row.id, selectedNodeId || undefined), '已执行单号保活')">
                        单号保活
                      </el-dropdown-item>
                      <el-dropdown-item @click="runAccountAction(`relogin:${row.id}`, () => reloginMuseAccount(row.id, selectedNodeId || undefined), '已执行重新登录检测')">
                        重新登录
                      </el-dropdown-item>
                      <el-dropdown-item divided @click="handleDelete(row)">
                        <span style="color: #ef4444">删除账号</span>
                      </el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </el-space>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </div>

    <!-- 导入账号弹窗 -->
    <el-dialog v-model="importVisible" title="导入 Muse 账号" width="560px">
      <el-form label-position="top">
        <el-form-item label="导入方式">
          <el-radio-group v-model="importMode">
            <el-radio-button value="header">Cookie Header</el-radio-button>
            <el-radio-button value="json">JSON 对象</el-radio-button>
            <el-radio-button value="batch">批量导入</el-radio-button>
          </el-radio-group>
        </el-form-item>

        <el-form-item v-if="importMode !== 'batch'" label="账号标签">
          <el-input v-model="importForm.label" placeholder="如 muse-us-01" />
        </el-form-item>

        <el-form-item v-if="importMode === 'header'" label="Cookie Header">
          <el-input v-model="importForm.cookieHeader" type="textarea" :rows="4" placeholder="k1=v1; k2=v2" />
        </el-form-item>
        <el-form-item v-else-if="importMode === 'json'" label="Cookies JSON">
          <el-input v-model="importForm.cookiesJson" type="textarea" :rows="4" placeholder='{"name": "value"}' />
        </el-form-item>
        <el-form-item v-else label="批量内容">
          <el-input v-model="importForm.batchText" type="textarea" :rows="5" placeholder="每行一条：标签 | Cookie 字符串（标签可省略）" />
        </el-form-item>

        <el-divider content-position="left">代理配置（可选）</el-divider>
        <el-form-item label="代理地址">
          <el-input v-model="importForm.proxyServer" placeholder="http://host:port 或 socks5://host:port" />
        </el-form-item>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
          <el-form-item label="代理用户名">
            <el-input v-model="importForm.proxyUsername" />
          </el-form-item>
          <el-form-item label="代理密码">
            <el-input v-model="importForm.proxyPassword" type="password" show-password />
          </el-form-item>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="importVisible = false">取消</el-button>
        <el-button type="primary" :loading="actionBusy === 'import'" @click="handleImport">确认导入</el-button>
      </template>
    </el-dialog>

    <!-- 编辑账号弹窗 -->
    <el-dialog v-model="editVisible" title="编辑账号与代理" width="480px">
      <el-form label-position="top">
        <el-form-item label="标签">
          <el-input v-model="editForm.label" />
        </el-form-item>
        <el-form-item label="启用状态">
          <el-switch v-model="editForm.enabled" />
        </el-form-item>
        <el-form-item label="清空代理">
          <el-switch v-model="editForm.clearProxy" />
        </el-form-item>
        <template v-if="!editForm.clearProxy">
          <el-form-item label="代理地址">
            <el-input v-model="editForm.proxyServer" placeholder="http://host:port 或 socks5://host:port" />
          </el-form-item>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
            <el-form-item label="代理用户名">
              <el-input v-model="editForm.proxyUsername" />
            </el-form-item>
            <el-form-item label="新代理密码">
              <el-input v-model="editForm.proxyPassword" type="password" show-password placeholder="留空不改" />
            </el-form-item>
          </div>
        </template>
      </el-form>
      <template #footer>
        <el-button
          v-if="!editForm.clearProxy && editForm.proxyServer.trim()"
          :loading="actionBusy === 'test-draft-proxy'"
          @click="handleTestDraftProxy"
        >
          测试代理
        </el-button>
        <el-button @click="editVisible = false">取消</el-button>
        <el-button type="primary" :loading="Boolean(actionBusy?.startsWith('edit:'))" @click="handleSaveEdit">保存</el-button>
      </template>
    </el-dialog>

    <!-- 更新 Cookie 弹窗 -->
    <el-dialog v-model="cookieVisible" title="更新账号 Cookie" width="520px">
      <el-form label-position="top">
        <el-form-item label="新 Cookie Header">
          <el-input v-model="cookieHeaderInput" type="textarea" :rows="5" placeholder="粘贴最新 Cookie Header" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="cookieVisible = false">取消</el-button>
        <el-button type="primary" :loading="Boolean(actionBusy?.startsWith('cookie:'))" @click="handleSaveCookies">更新</el-button>
      </template>
    </el-dialog>

    <!-- 浏览器扩展导入弹窗 -->
    <el-dialog v-model="extVisible" title="浏览器扩展导入" width="520px" @closed="clearExtCountdown(); loadData()">
      <div class="ext-section">
        <div class="ext-section__title">安装扩展</div>
        <el-button :loading="extBusy === 'download'" @click="handleDownloadExtension">下载扩展 ZIP</el-button>
        <ol class="ext-steps">
          <li>解压到固定目录</li>
          <li>打开 <code>chrome://extensions</code>，开启「开发者模式」</li>
          <li>点「加载已解压的扩展程序」，选中解压目录</li>
        </ol>
      </div>

      <el-divider />

      <div class="ext-section">
        <div class="ext-section__title">一键连接码</div>
        <el-button v-if="!extToken || extRemaining <= 0" type="primary" :loading="extBusy === 'token'" @click="handleGenerateExtToken">
          {{ extToken ? '重新生成' : '生成连接码' }}
        </el-button>
        <template v-if="extToken && extRemaining > 0">
          <el-input :model-value="extToken.connectCode" readonly>
            <template #append>
              <el-button :icon="CopyDocument" @click="copyExtCode">复制</el-button>
            </template>
          </el-input>
          <div class="ext-countdown">剩余 {{ extCountdownText }}</div>
        </template>
        <p class="ext-hint">也可用扩展内「一键复制 Cookie」贴到「导入账号」的 Cookie Header。</p>
      </div>
    </el-dialog>
  </div>
</template>

<style scoped>
.ext-section__title {
  font-weight: 600;
  margin-bottom: 10px;
}
.ext-steps {
  margin: 12px 0 0;
  padding-left: 20px;
  color: var(--text-muted);
  line-height: 1.9;
}
.ext-steps code {
  font-family: ui-monospace, Consolas, monospace;
  color: var(--text-primary);
}
.ext-countdown {
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-muted);
}
.ext-hint {
  margin: 14px 0 0;
  font-size: 12px;
  color: var(--text-muted);
}
</style>
