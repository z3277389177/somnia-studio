<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { listAuditLogs, listContentModerationCases, type AuditLogItem } from '@/api/commercial'
import { listAdminSessions, revokeAdminSession, type AdminSessionItem } from '@/api/system'
import { formatDateTime, formatJson } from '@/utils/format'

const activeTab = ref<'audit' | 'sessions' | 'moderation'>('audit')
const loading = ref(false)
const logs = ref<AuditLogItem[]>([])
const sessions = ref<AdminSessionItem[]>([])
const moderation = ref<Array<Record<string, unknown>>>([])
const filters = reactive({ action: '', objectId: '' })
const sessionUserId = ref('')

async function loadAudit() {
  loading.value = true
  try {
    const res = await listAuditLogs({ action: filters.action.trim() || undefined, objectId: filters.objectId.trim() || undefined, limit: 100 })
    logs.value = res.items || []
  } catch (err) { ElMessage.error(err instanceof Error ? err.message : '加载操作日志失败') } finally { loading.value = false }
}

async function loadSessions() {
  loading.value = true
  try {
    const res = await listAdminSessions({ userId: sessionUserId.value.trim() || undefined, activeOnly: true, limit: 100 })
    sessions.value = res.items || []
  } catch (err) { ElMessage.error(err instanceof Error ? err.message : '加载会话失败') } finally { loading.value = false }
}

async function loadModeration() {
  loading.value = true
  try {
    const res = await listContentModerationCases()
    moderation.value = res.items || []
  } catch (err) { ElMessage.error(err instanceof Error ? err.message : '加载下架记录失败') } finally { loading.value = false }
}

async function revokeSession(row: AdminSessionItem) {
  try {
    await ElMessageBox.confirm(`确认踢下线会话 ${row.id}？`, '强制下线', { type: 'warning' })
    await revokeAdminSession(row.id)
    ElMessage.success('已撤销会话')
    await loadSessions()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err instanceof Error ? err.message : '撤销失败')
  }
}

function switchTab() {
  if (activeTab.value === 'audit') void loadAudit()
  else if (activeTab.value === 'sessions') void loadSessions()
  else void loadModeration()
}

onMounted(loadAudit)
</script>

<template>
  <div class="page-stack">
    <el-tabs v-model="activeTab" @tab-change="switchTab">
      <el-tab-pane label="操作日志" name="audit">
        <div class="page-stack">
          <div class="page-toolbar">
            <div class="page-toolbar-group">
              <el-input v-model="filters.action" size="small" placeholder="动作（如 refund.submit）" style="width: 190px" @keyup.enter="loadAudit" />
              <el-input v-model="filters.objectId" size="small" placeholder="对象 ID" style="width: 190px" @keyup.enter="loadAudit" />
              <el-button size="small" type="primary" @click="loadAudit">查询</el-button>
              <el-button size="small" :icon="Refresh" @click="loadAudit">刷新</el-button>
            </div>
          </div>
          <div class="surface-card" v-loading="loading">
            <el-table :data="logs" stripe>
              <el-table-column label="时间" width="170"><template #default="{ row }">{{ formatDateTime(row.occurred_at) }}</template></el-table-column>
              <el-table-column prop="action" label="动作" width="180" />
              <el-table-column label="对象" min-width="200"><template #default="{ row }"><div class="mono-text">{{ row.object_type }} / {{ row.object_id }}</div></template></el-table-column>
              <el-table-column prop="reason" label="原因" min-width="180" show-overflow-tooltip />
              <el-table-column prop="result" label="结果" width="100" />
              <el-table-column label="变更" min-width="320">
                <template #default="{ row }">
                  <pre class="json-viewer">{{ formatJson({ before: row.before_safe, after: row.after_safe }) }}</pre>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="登录会话" name="sessions">
        <div class="page-stack">
          <div class="page-toolbar">
            <div class="page-toolbar-group">
              <el-input v-model="sessionUserId" size="small" placeholder="用户 ID" style="width: 190px" @keyup.enter="loadSessions" />
              <el-button size="small" type="primary" @click="loadSessions">查询</el-button>
              <el-button size="small" :icon="Refresh" @click="loadSessions">刷新</el-button>
            </div>
          </div>
          <div class="surface-card" v-loading="loading">
            <el-table :data="sessions" stripe>
              <el-table-column prop="id" label="会话 ID" min-width="210" />
              <el-table-column prop="userId" label="用户" width="150" />
              <el-table-column prop="deviceLabel" label="设备" min-width="160" show-overflow-tooltip />
              <el-table-column label="创建时间" width="170"><template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template></el-table-column>
              <el-table-column label="最近活跃" width="170"><template #default="{ row }">{{ formatDateTime(row.lastSeenAt) }}</template></el-table-column>
              <el-table-column label="操作" width="100"><template #default="{ row }"><el-button link size="small" type="danger" @click="revokeSession(row)">踢下线</el-button></template></el-table-column>
            </el-table>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="下架记录" name="moderation">
        <div class="page-stack">
          <div class="surface-card" v-loading="loading">
            <el-table :data="moderation" stripe>
              <el-table-column prop="id" label="案件 ID" min-width="200" />
              <el-table-column prop="objectType" label="类型" width="100" />
              <el-table-column prop="objectId" label="对象" min-width="180" />
              <el-table-column prop="state" label="状态" width="110" />
              <el-table-column prop="publicReason" label="原因" min-width="180" show-overflow-tooltip />
              <el-table-column label="更新时间" width="170"><template #default="{ row }">{{ formatDateTime(String(row.updatedAt || '')) }}</template></el-table-column>
            </el-table>
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>
