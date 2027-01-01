<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { listPlatformTaskLogs, type VendorCallLogItem } from '@/api/users'
import { formatDateTime, formatDurationMs, formatJson } from '@/utils/format'

const logLoading = ref(false)
const logItems = ref<VendorCallLogItem[]>([])
const logTotal = ref(0)
const logFilter = reactive({
  status: '',
  taskKind: '',
  vendor: '',
  userId: '',
  taskId: '',
  page: 1,
  pageSize: 20,
})
const detailDrawer = ref(false)
const activeLog = ref<VendorCallLogItem | null>(null)

async function loadPlatformLogs() {
  logLoading.value = true
  try {
    const res = await listPlatformTaskLogs({
      status: logFilter.status || undefined,
      taskKind: logFilter.taskKind || undefined,
      vendor: logFilter.vendor.trim() || undefined,
      userId: logFilter.userId.trim() || undefined,
      taskId: logFilter.taskId.trim() || undefined,
      page: logFilter.page,
      pageSize: logFilter.pageSize,
    })
    logItems.value = res.items || []
    logTotal.value = res.total || 0
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载任务日志失败')
  } finally {
    logLoading.value = false
  }
}

function statusTagType(status: string): 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'completed' || status === 'succeeded') return 'success'
  if (status === 'failed') return 'danger'
  if (status === 'processing' || status === 'running' || status === 'queued') return 'warning'
  return 'info'
}

function openLogDetail(item: VendorCallLogItem) {
  activeLog.value = item
  detailDrawer.value = true
}

onMounted(loadPlatformLogs)
</script>

<template>
  <div class="page-stack">
    <div class="surface-card" v-loading="logLoading">
      <div class="section-header">
        <div class="page-toolbar-group">
          <el-select v-model="logFilter.status" clearable placeholder="状态" size="small" style="width: 110px">
            <el-option label="运行中" value="running" />
            <el-option label="成功" value="succeeded" />
            <el-option label="失败" value="failed" />
          </el-select>
          <el-select v-model="logFilter.taskKind" clearable placeholder="任务类型" size="small" style="width: 140px">
            <el-option label="chat" value="chat" />
            <el-option label="prompt_refine" value="prompt_refine" />
            <el-option label="text_to_image" value="text_to_image" />
            <el-option label="image_edit" value="image_edit" />
            <el-option label="text_to_video" value="text_to_video" />
            <el-option label="image_to_video" value="image_to_video" />
          </el-select>
          <el-input v-model="logFilter.vendor" clearable size="small" placeholder="Vendor" style="width: 120px" />
          <el-input v-model="logFilter.taskId" clearable size="small" placeholder="Task ID" style="width: 160px" />
          <el-input v-model="logFilter.userId" clearable size="small" placeholder="User ID" style="width: 150px" />
          <el-button type="primary" size="small" @click="logFilter.page = 1; loadPlatformLogs()">查询</el-button>
        </div>
      </div>

      <div class="section-body">
        <el-table :data="logItems" stripe>
          <el-table-column prop="vendor" label="Vendor" width="120" />
          <el-table-column prop="taskKind" label="类型" width="130" />
          <el-table-column label="状态" width="100">
            <template #default="{ row }">
              <el-tag :type="statusTagType(row.status)" size="small">{{ row.status }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="用户" width="150" show-overflow-tooltip>
            <template #default="{ row }">{{ row.userLogin || row.userId }}</template>
          </el-table-column>
          <el-table-column label="Task ID" min-width="170" show-overflow-tooltip>
            <template #default="{ row }"><span class="mono-text">{{ row.taskId }}</span></template>
          </el-table-column>
          <el-table-column label="耗时" width="90" align="right">
            <template #default="{ row }"><span class="tabular-nums">{{ formatDurationMs(row.durationMs) }}</span></template>
          </el-table-column>
          <el-table-column label="错误" min-width="160" show-overflow-tooltip>
            <template #default="{ row }">
              <span style="color: #ef4444">{{ row.errorMessage || '—' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="时间" width="165">
            <template #default="{ row }"><span class="tabular-nums">{{ formatDateTime(row.createdAt) }}</span></template>
          </el-table-column>
          <el-table-column label="详情" width="76" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" size="small" @click="openLogDetail(row)">查看</el-button>
            </template>
          </el-table-column>
        </el-table>

        <div style="margin-top: 14px; display: flex; justify-content: flex-end">
          <el-pagination
            v-model:current-page="logFilter.page"
            v-model:page-size="logFilter.pageSize"
            :total="logTotal"
            :page-sizes="[20, 50, 100]"
            layout="total, sizes, prev, pager, next"
            @change="loadPlatformLogs"
          />
        </div>
      </div>
    </div>

    <el-drawer v-model="detailDrawer" title="调用详情" size="560px">
      <div v-if="activeLog" class="page-stack">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="Vendor">{{ activeLog.vendor }}</el-descriptions-item>
          <el-descriptions-item label="状态">{{ activeLog.status }}</el-descriptions-item>
          <el-descriptions-item label="任务类型">{{ activeLog.taskKind || '—' }}</el-descriptions-item>
          <el-descriptions-item label="耗时">{{ formatDurationMs(activeLog.durationMs) }}</el-descriptions-item>
          <el-descriptions-item label="Task ID" :span="2">{{ activeLog.taskId }}</el-descriptions-item>
          <el-descriptions-item v-if="activeLog.errorMessage" label="错误" :span="2">
            <span style="color: #ef4444">{{ activeLog.errorMessage }}</span>
          </el-descriptions-item>
        </el-descriptions>

        <div>
          <div style="font-weight: 600; margin-bottom: 6px; font-size: 13px">请求体</div>
          <pre class="json-viewer">{{ formatJson(activeLog.requestPayload) }}</pre>
        </div>
        <div>
          <div style="font-weight: 600; margin-bottom: 6px; font-size: 13px">上游响应</div>
          <pre class="json-viewer">{{ formatJson(activeLog.upstreamResponse) }}</pre>
        </div>
      </div>
    </el-drawer>
  </div>
</template>
