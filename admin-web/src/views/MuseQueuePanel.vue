<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Delete, Refresh } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  clearMuseTasks,
  deleteMuseTask,
  getMuseGenerationQueue,
  listMuseTasks,
  updateMuseGenerationQueue,
  type MuseTaskItem,
} from '@/api/musePool'
import { formatDateTime } from '@/utils/format'

const museLoading = ref(false)
const museError = ref<string | null>(null)
const queueTimeout = ref<number>(3600)
const savingQueue = ref(false)
const museTasks = ref<MuseTaskItem[]>([])
const museStatusFilter = ref<string>('all')

const filteredMuseTasks = computed(() => {
  if (museStatusFilter.value === 'all') return museTasks.value
  return museTasks.value.filter((t) => t.status === museStatusFilter.value)
})

function statusTagType(status: string): 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'completed' || status === 'succeeded') return 'success'
  if (status === 'failed') return 'danger'
  if (status === 'processing' || status === 'running' || status === 'queued') return 'warning'
  return 'info'
}

async function loadMuseQueue() {
  museLoading.value = true
  museError.value = null
  try {
    const [qRes, tRes] = await Promise.all([
      getMuseGenerationQueue(),
      listMuseTasks(100),
    ])
    queueTimeout.value = qRes.queue_timeout
    museTasks.value = tRes.tasks || []
  } catch (err) {
    museError.value = err instanceof Error ? err.message : '加载 Muse 队列失败'
  } finally {
    museLoading.value = false
  }
}

async function handleSaveQueueTimeout() {
  savingQueue.value = true
  try {
    const res = await updateMuseGenerationQueue(queueTimeout.value)
    queueTimeout.value = res.queue_timeout
    ElMessage.success('队列超时配置已更新')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    savingQueue.value = false
  }
}

async function handleDeleteMuseTask(tid: string) {
  try {
    await deleteMuseTask(tid)
    ElMessage.success('任务已删除')
    await loadMuseQueue()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '删除失败')
  }
}

async function handleClearMuseTasks() {
  try {
    await ElMessageBox.confirm('确认清空全部 Muse 任务记录？', '清理任务', { type: 'warning' })
    const res = await clearMuseTasks(0)
    ElMessage.success(`已清理 ${res.removed} 条任务记录`)
    await loadMuseQueue()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err instanceof Error ? err.message : '清理失败')
  }
}

onMounted(loadMuseQueue)
</script>

<template>
  <div class="page-stack" v-loading="museLoading">
    <el-alert v-if="museError" :title="museError" type="warning" show-icon :closable="false" />

    <div class="surface-card">
      <div class="section-header">
        <div class="section-title">Muse 生成队列</div>
        <div class="page-toolbar-group">
          <el-input-number v-model="queueTimeout" :min="0" :max="86400" :step="60" />
          <span style="font-size: 13px; color: var(--text-secondary)">秒</span>
          <el-button type="primary" :loading="savingQueue" @click="handleSaveQueueTimeout">保存配置</el-button>
        </div>
      </div>
    </div>

    <div class="surface-card">
      <div class="section-header">
        <div class="page-toolbar-group">
          <el-radio-group v-model="museStatusFilter" size="small">
            <el-radio-button value="all">全部</el-radio-button>
            <el-radio-button value="queued">排队中</el-radio-button>
            <el-radio-button value="processing">执行中</el-radio-button>
            <el-radio-button value="completed">已完成</el-radio-button>
            <el-radio-button value="failed">失败</el-radio-button>
          </el-radio-group>
        </div>
        <div class="page-toolbar-group">
          <el-button type="danger" plain :icon="Delete" @click="handleClearMuseTasks">清空历史</el-button>
          <el-button :icon="Refresh" @click="loadMuseQueue">刷新</el-button>
        </div>
      </div>

      <div class="section-body">
        <el-table :data="filteredMuseTasks" stripe>
          <el-table-column prop="id" label="任务 ID" width="180" show-overflow-tooltip>
            <template #default="{ row }"><span class="mono-text">{{ row.id }}</span></template>
          </el-table-column>
          <el-table-column prop="kind" label="类型" width="90" />
          <el-table-column label="状态" width="100">
            <template #default="{ row }">
              <el-tag :type="statusTagType(row.status)" size="small">{{ row.status }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="account" label="执行账号" width="140" show-overflow-tooltip />
          <el-table-column prop="prompt" label="Prompt" min-width="220" show-overflow-tooltip />
          <el-table-column label="错误" min-width="180" show-overflow-tooltip>
            <template #default="{ row }">
              <span style="color: #ef4444">{{ row.error || row.last_error || '—' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="创建时间" width="165">
            <template #default="{ row }"><span class="tabular-nums">{{ formatDateTime(row.created_at) }}</span></template>
          </el-table-column>
          <el-table-column label="操作" width="80" fixed="right">
            <template #default="{ row }">
              <el-button link type="danger" size="small" @click="handleDeleteMuseTask(row.id)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </div>
  </div>
</template>
