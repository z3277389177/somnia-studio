<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import {
  adjustCredits, compensateTask, getTaskTrace, listLedger, previewAction,
  type LedgerItem,
} from '@/api/commercial'
import { formatDateTime, formatNumber } from '@/utils/format'

const loading = ref(false)
const items = ref<LedgerItem[]>([])
const nextCursor = ref<string | null>(null)
const filters = reactive({ beneficiaryId: '', teamId: '', taskId: '', entryType: '', taskKind: '', orderId: '', modelKey: '', from: '', to: '' })
const traceTaskId = ref('')
const trace = ref<Record<string, any> | null>(null)
const traceLoading = ref(false)
const adjustVisible = ref(false)
const adjustForm = reactive({ beneficiaryId: '', direction: 'CREDIT' as 'CREDIT' | 'DEBIT', credits: 100, caseId: '', reason: '' })
const compVisible = ref(false)
const compForm = reactive({ taskId: '', deductLedgerId: '', caseId: '', reason: '' })
const saving = ref(false)

function clean(source: Record<string, string | number | undefined>) {
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value !== '' && value !== undefined))
}

async function loadLedger(cursor?: string) {
  loading.value = true
  try {
    const res = await listLedger(clean({ ...filters, limit: 30, ...(cursor ? { cursor } : {}) }))
    items.value = cursor ? [...items.value, ...res.items] : res.items
    nextCursor.value = res.nextCursor
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载积分总账失败')
  } finally { loading.value = false }
}

async function loadTrace() {
  if (!traceTaskId.value.trim()) return
  traceLoading.value = true
  try {
    trace.value = await getTaskTrace(traceTaskId.value.trim()) as Record<string, any>
  } catch (err) {
    trace.value = null
    ElMessage.error(err instanceof Error ? err.message : '加载任务排查失败')
  } finally { traceLoading.value = false }
}

function openComp(row: Record<string, any>) {
  compForm.taskId = String(trace.value?.taskId || traceTaskId.value.trim())
  compForm.deductLedgerId = String(row.id)
  compForm.caseId = `comp-${Date.now()}`
  compForm.reason = ''
  compVisible.value = true
}

async function submitAdjust() {
  if (!adjustForm.beneficiaryId.trim() || !adjustForm.caseId.trim() || !adjustForm.reason.trim()) return ElMessage.warning('请填写受益人、案件号与原因')
  saving.value = true
  try {
    const payload = { beneficiaryId: adjustForm.beneficiaryId.trim(), direction: adjustForm.direction, credits: Number(adjustForm.credits), caseId: adjustForm.caseId.trim() }
    const preview = await previewAction('billing.adjust', payload.caseId, 0, payload)
    await adjustCredits({ ...payload, previewId: preview.previewId, expectedRevision: 0, reason: adjustForm.reason.trim() })
    ElMessage.success('调账完成')
    adjustVisible.value = false
    await loadLedger()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '调账失败')
  } finally { saving.value = false }
}

async function submitCompensation() {
  if (!compForm.deductLedgerId.trim() || !compForm.caseId.trim() || !compForm.reason.trim()) return ElMessage.warning('请填写原扣减流水、案件号与原因')
  saving.value = true
  try {
    const payload = { taskId: compForm.taskId.trim(), deductLedgerId: compForm.deductLedgerId.trim(), caseId: compForm.caseId.trim() }
    const preview = await previewAction('task.compensate', payload.caseId, 0, payload)
    await compensateTask(payload.taskId, { deductLedgerId: payload.deductLedgerId, caseId: payload.caseId, previewId: preview.previewId, expectedRevision: 0, reason: compForm.reason.trim() })
    ElMessage.success('补偿完成')
    compVisible.value = false
    if (traceTaskId.value.trim()) await loadTrace()
    await loadLedger()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '补偿失败')
  } finally { saving.value = false }
}

onMounted(() => { void loadLedger() })
</script>

<template>
  <div class="page-stack">
    <div class="surface-card">
      <div class="section-header">
        <div class="page-toolbar-group">
          <el-button size="small" type="primary" plain @click="adjustVisible = true">手工调账</el-button>
          <el-button size="small" type="primary" plain @click="compVisible = true">任务补偿</el-button>
        </div>
      </div>
      <div class="section-body page-stack">
        <div class="page-toolbar">
          <div class="page-toolbar-group">
            <el-input v-model="filters.beneficiaryId" size="small" placeholder="受益人 ID" style="width: 150px" @keyup.enter="loadLedger()" />
            <el-input v-model="filters.teamId" size="small" placeholder="团队/钱包 ID" style="width: 160px" @keyup.enter="loadLedger()" />
            <el-input v-model="filters.taskId" size="small" placeholder="任务 ID" style="width: 150px" @keyup.enter="loadLedger()" />
            <el-input v-model="filters.taskKind" size="small" placeholder="任务类型" style="width: 130px" @keyup.enter="loadLedger()" />
            <el-select v-model="filters.entryType" size="small" placeholder="流水类型" clearable style="width: 110px">
              <el-option v-for="type in ['topup', 'reserve', 'deduct', 'release', 'expire']" :key="type" :label="type" :value="type" />
            </el-select>
            <el-input v-model="filters.orderId" size="small" placeholder="订单 ID" style="width: 150px" @keyup.enter="loadLedger()" />
            <el-input v-model="filters.modelKey" size="small" placeholder="模型键" style="width: 130px" @keyup.enter="loadLedger()" />
            <el-date-picker v-model="filters.from" type="datetime" size="small" placeholder="起始时间" value-format="YYYY-MM-DDTHH:mm:ss.SSSZ" style="width: 190px" />
            <el-date-picker v-model="filters.to" type="datetime" size="small" placeholder="结束时间" value-format="YYYY-MM-DDTHH:mm:ss.SSSZ" style="width: 190px" />
            <el-button size="small" type="primary" @click="loadLedger()">查询</el-button>
            <el-button size="small" :icon="Refresh" @click="loadLedger()">刷新</el-button>
          </div>
        </div>
        <el-table :data="items" stripe v-loading="loading">
          <el-table-column label="时间" width="170"><template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template></el-table-column>
          <el-table-column prop="entryType" label="类型" width="90" />
          <el-table-column label="积分" width="100"><template #default="{ row }">{{ formatNumber(row.amount) }}</template></el-table-column>
          <el-table-column prop="beneficiaryId" label="受益人" min-width="140" show-overflow-tooltip />
          <el-table-column prop="actorId" label="操作人" min-width="150" show-overflow-tooltip />
          <el-table-column label="任务" min-width="200">
            <template #default="{ row }"><div class="mono-text">{{ row.taskId }}</div><div class="kpi-card__meta">{{ row.taskKind }}</div></template>
          </el-table-column>
          <el-table-column label="订单" min-width="150"><template #default="{ row }"><span class="mono-text">{{ row.orderId || '—' }}</span></template></el-table-column>
          <el-table-column label="批次分摊" min-width="200">
            <template #default="{ row }">
              <div v-for="alloc in row.allocations" :key="alloc.batchId" class="mono-text">{{ alloc.batchId.slice(0, 8) }} · {{ alloc.amount }}</div>
            </template>
          </el-table-column>
        </el-table>
        <div v-if="nextCursor" class="page-toolbar-group">
          <el-button size="small" :loading="loading" @click="loadLedger(nextCursor)">加载更多</el-button>
        </div>
      </div>
    </div>

    <div class="surface-card">
      <div class="section-header">
        <div class="section-title">任务排查</div>
        <div class="page-toolbar-group">
          <el-input v-model="traceTaskId" size="small" placeholder="任务 ID / 逻辑任务 ID" style="width: 280px" @keyup.enter="loadTrace" />
          <el-button size="small" type="primary" :loading="traceLoading" @click="loadTrace">查询</el-button>
        </div>
      </div>
      <div class="section-body page-stack" v-if="trace">
        <el-descriptions :column="4" border size="small">
          <el-descriptions-item label="任务">{{ trace.taskId }}</el-descriptions-item>
          <el-descriptions-item label="预占">{{ formatNumber(trace.settlement?.reserved) }}</el-descriptions-item>
          <el-descriptions-item label="已扣减">{{ formatNumber(trace.settlement?.deducted) }}</el-descriptions-item>
          <el-descriptions-item label="已释放">{{ formatNumber(trace.settlement?.released) }}</el-descriptions-item>
          <el-descriptions-item label="报价上限">{{ trace.quote ? formatNumber(trace.quote.max_credits) : '—' }}</el-descriptions-item>
          <el-descriptions-item label="成本覆盖">{{ trace.costCoverage?.quoted ? '有报价快照' : '未知' }}</el-descriptions-item>
          <el-descriptions-item label="调用尝试">{{ (trace.attempts || []).length }}</el-descriptions-item>
          <el-descriptions-item label="补偿批次">{{ (trace.compensations || []).length }}</el-descriptions-item>
        </el-descriptions>
        <el-table :data="trace.ledger || []" size="small" stripe>
          <el-table-column prop="entryType" label="类型" width="90" />
          <el-table-column prop="amount" label="积分" width="90" />
          <el-table-column prop="taskKind" label="类型名" width="140" />
          <el-table-column prop="note" label="备注" min-width="180" show-overflow-tooltip />
          <el-table-column label="创建时间" width="170"><template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template></el-table-column>
          <el-table-column label="操作" width="90">
            <template #default="{ row }">
              <el-button v-if="row.entryType === 'deduct'" link size="small" type="warning" @click="openComp(row)">补偿</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-table v-if="(trace.compensations || []).length" :data="trace.compensations" size="small" stripe>
          <el-table-column prop="operation_id" label="补偿操作" min-width="180" />
          <el-table-column prop="original_amount" label="补偿积分" width="100" />
          <el-table-column prop="source_type" label="来源" width="140" />
          <el-table-column label="入账" width="170"><template #default="{ row }">{{ formatDateTime(row.granted_at) }}</template></el-table-column>
        </el-table>
      </div>
      <div v-else class="section-body kpi-card__meta">输入任务 ID 查看报价、预占、扣减与补偿证据</div>
    </div>

    <el-dialog v-model="adjustVisible" title="手工调账" width="480px">
      <el-form label-width="96px">
        <el-form-item label="受益人 ID"><el-input v-model="adjustForm.beneficiaryId" /></el-form-item>
        <el-form-item label="方向">
          <el-radio-group v-model="adjustForm.direction">
            <el-radio value="CREDIT">增加积分</el-radio>
            <el-radio value="DEBIT">扣减积分</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="积分数量"><el-input-number v-model="adjustForm.credits" :min="1" :max="1000000000" /></el-form-item>
        <el-form-item label="案件号"><el-input v-model="adjustForm.caseId" placeholder="case-20261226-001" /></el-form-item>
        <el-form-item label="操作原因"><el-input v-model="adjustForm.reason" placeholder="必填" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="adjustVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submitAdjust">预览并确认调账</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="compVisible" title="任务失败补偿" width="480px">
      <el-form label-width="110px">
        <el-form-item label="任务 ID"><el-input v-model="compForm.taskId" /></el-form-item>
        <el-form-item label="原扣减流水"><el-input v-model="compForm.deductLedgerId" /></el-form-item>
        <el-form-item label="案件号"><el-input v-model="compForm.caseId" /></el-form-item>
        <el-form-item label="操作原因"><el-input v-model="compForm.reason" placeholder="必填" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="compVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submitCompensation">预览并确认补偿</el-button>
      </template>
    </el-dialog>
  </div>
</template>
