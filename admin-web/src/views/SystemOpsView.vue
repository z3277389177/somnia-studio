<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  listAdminNotifications,
  listAdminSessions,
  revokeAdminSession,
  sendAdminNotification,
  type AdminNotificationItem,
  type AdminSessionItem,
} from '@/api/system'
import { formatDateTime } from '@/utils/format'

const activeTab = ref<'notifications' | 'sessions'>('notifications')
const loading = ref(false)

// 站内通知
const notifications = ref<AdminNotificationItem[]>([])
const sending = ref(false)
const notifyForm = reactive({
  audience: 'all' as 'all' | 'users',
  userIdsText: '',
  type: 'system',
  title: '',
  body: '',
  actionUrl: '',
})

// 活跃会话
const sessions = ref<AdminSessionItem[]>([])
const sessionUserId = ref('')
const activeOnly = ref(true)

async function loadNotifications() {
  loading.value = true
  try {
    const res = await listAdminNotifications(50)
    notifications.value = res.items || []
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载通知列表失败')
  } finally {
    loading.value = false
  }
}

async function handleSendNotification() {
  if (!notifyForm.title.trim() || !notifyForm.body.trim()) {
    return ElMessage.warning('请填写通知标题与正文')
  }
  const userIds = notifyForm.audience === 'users'
    ? notifyForm.userIdsText.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)
    : undefined
  if (notifyForm.audience === 'users' && (!userIds || !userIds.length)) {
    return ElMessage.warning('请输入目标用户 ID')
  }

  sending.value = true
  try {
    const res = await sendAdminNotification({
      audience: notifyForm.audience,
      userIds,
      type: notifyForm.type,
      title: notifyForm.title.trim(),
      body: notifyForm.body.trim(),
      actionUrl: notifyForm.actionUrl.trim() || null,
    })
    ElMessage.success(`已发送 ${res.createdCount} 条通知`)
    notifyForm.title = ''
    notifyForm.body = ''
    notifyForm.actionUrl = ''
    await loadNotifications()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '发送失败')
  } finally {
    sending.value = false
  }
}

async function loadSessions() {
  loading.value = true
  try {
    const res = await listAdminSessions({
      userId: sessionUserId.value.trim() || undefined,
      activeOnly: activeOnly.value,
      limit: 100,
    })
    sessions.value = res.items || []
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载会话列表失败')
  } finally {
    loading.value = false
  }
}

async function handleRevokeSession(row: AdminSessionItem) {
  await ElMessageBox.confirm(`确认强制下线会话 ${row.id}？`, '强制下线', { type: 'warning' })
  try {
    await revokeAdminSession(row.id)
    ElMessage.success('会话已撤销')
    await loadSessions()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败')
  }
}

function handleTabChange() {
  if (activeTab.value === 'notifications') loadNotifications()
  else loadSessions()
}

onMounted(loadNotifications)
</script>

<template>
  <div class="page-stack" v-loading="loading">
    <el-tabs v-model="activeTab" @tab-change="handleTabChange">
      <el-tab-pane label="站内通知推送" name="notifications">
        <div class="page-stack">
          <div class="surface-card">
            <div class="section-header">
              <div class="section-title">发送通知</div>
            </div>
            <div class="section-body" style="max-width: 600px">
              <el-form label-position="top">
                <el-form-item label="目标受众">
                  <el-radio-group v-model="notifyForm.audience">
                    <el-radio-button value="all">全站用户</el-radio-button>
                    <el-radio-button value="users">指定用户 ID</el-radio-button>
                  </el-radio-group>
                </el-form-item>
                <el-form-item v-if="notifyForm.audience === 'users'" label="用户 ID 列表（逗号或换行分隔）">
                  <el-input v-model="notifyForm.userIdsText" type="textarea" :rows="2" />
                </el-form-item>
                <div style="display: grid; grid-template-columns: 160px 1fr; gap: 12px">
                  <el-form-item label="类型">
                    <el-select v-model="notifyForm.type" style="width: 100%">
                      <el-option label="系统公告" value="system" />
                      <el-option label="活动通知" value="promo" />
                      <el-option label="账户提醒" value="account" />
                    </el-select>
                  </el-form-item>
                  <el-form-item label="标题">
                    <el-input v-model="notifyForm.title" />
                  </el-form-item>
                </div>
                <el-form-item label="内容">
                  <el-input v-model="notifyForm.body" type="textarea" :rows="3" />
                </el-form-item>
                <el-form-item label="跳转链接（可选）">
                  <el-input v-model="notifyForm.actionUrl" placeholder="https://... 或 /..." />
                </el-form-item>
                <el-button type="primary" :loading="sending" @click="handleSendNotification">推送通知</el-button>
              </el-form>
            </div>
          </div>

          <div class="surface-card">
            <div class="section-header">
              <div class="section-title">最近推送记录</div>
              <el-button size="small" :icon="Refresh" @click="loadNotifications">刷新</el-button>
            </div>
            <div class="section-body">
              <el-table :data="notifications" stripe>
                <el-table-column prop="title" label="标题" min-width="180" />
                <el-table-column prop="type" label="类型" width="100" />
                <el-table-column label="接收用户" width="150">
                  <template #default="{ row }">{{ row.userName || row.userId }}</template>
                </el-table-column>
                <el-table-column prop="body" label="内容" min-width="220" show-overflow-tooltip />
                <el-table-column label="发送时间" width="165">
                  <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
                </el-table-column>
              </el-table>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="活跃会话治理" name="sessions">
        <div class="surface-card">
          <div class="section-header">
            <div class="page-toolbar-group">
              <el-input v-model="sessionUserId" size="small" clearable placeholder="按 User ID 筛选" style="width: 220px" />
              <el-checkbox v-model="activeOnly" @change="loadSessions">仅看活跃</el-checkbox>
              <el-button type="primary" size="small" @click="loadSessions">查询</el-button>
            </div>
            <el-button size="small" :icon="Refresh" @click="loadSessions">刷新</el-button>
          </div>
          <div class="section-body">
            <el-table :data="sessions" stripe>
              <el-table-column label="用户" width="160">
                <template #default="{ row }">{{ row.userName || row.userId }}</template>
              </el-table-column>
              <el-table-column prop="deviceLabel" label="设备" min-width="180" show-overflow-tooltip />
              <el-table-column label="最近活跃" width="165">
                <template #default="{ row }">{{ formatDateTime(row.lastSeenAt) }}</template>
              </el-table-column>
              <el-table-column label="过期时间" width="165">
                <template #default="{ row }">{{ formatDateTime(row.expiresAt) }}</template>
              </el-table-column>
              <el-table-column label="状态" width="95">
                <template #default="{ row }">
                  <el-tag :type="row.revokedAt ? 'info' : 'success'" size="small">
                    {{ row.revokedAt ? '已注销' : '活跃' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column label="操作" width="95" fixed="right">
                <template #default="{ row }">
                  <el-button v-if="!row.revokedAt" link type="danger" size="small" @click="handleRevokeSession(row)">
                    强制下线
                  </el-button>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>
