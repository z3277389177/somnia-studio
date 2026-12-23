<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { Plus, Refresh } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  deleteModelCreditCost,
  getMusePoolReadiness,
  listBillingModels,
  listCatalogModels,
  listCatalogVendors,
  listModelCreditCosts,
  listMuseModels,
  updateMuseModelStatus,
  upsertModelCreditCost,
  type BillingModelOption,
  type ModelCatalogModelDto,
  type ModelCatalogVendorDto,
  type ModelCreditCostDto,
  type MuseModelDto,
  type MusePoolReadiness,
  type MusePoolReadinessReason,
} from '@/api/models'
import { formatDateTime, formatNumber } from '@/utils/format'

const activeTab = ref<'pool' | 'pricing' | 'catalog'>('pool')
const loading = ref(false)

const READINESS_REASON_LABELS: Record<MusePoolReadinessReason, string> = {
  pool_unconfigured: '未配置密钥',
  pool_unreachable: '号池不可达',
  pool_auth_failed: '密钥校验失败',
  no_account: '无可用账号',
  no_enabled_models: '无已启用模型',
  no_executable_models: '无可执行模型',
}
const readiness = ref<MusePoolReadiness | null>(null)
const readinessLabels = computed(() =>
  (readiness.value?.reasons ?? []).map((reason) => READINESS_REASON_LABELS[reason] ?? reason),
)
const poolModels = ref<MuseModelDto[]>([])
const poolKind = ref('')

const billingModels = ref<BillingModelOption[]>([])
const creditCosts = ref<ModelCreditCostDto[]>([])
const costDialogVisible = ref(false)
const costSaving = ref(false)
const costForm = reactive({
  modelKey: '',
  specKey: '',
  cost: 10,
  enabled: true,
})

const vendors = ref<ModelCatalogVendorDto[]>([])
const catalogModels = ref<ModelCatalogModelDto[]>([])

async function loadPoolModels(refresh = false) {
  loading.value = true
  try {
    const [r, m] = await Promise.all([
      getMusePoolReadiness().catch(() => null),
      listMuseModels({ kind: poolKind.value || undefined, refresh }),
    ])
    readiness.value = r
    poolModels.value = Array.isArray(m) ? m : []
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载号池模型失败')
  } finally {
    loading.value = false
  }
}

async function handleTogglePoolModel(row: MuseModelDto, enabled: boolean) {
  try {
    Object.assign(row, await updateMuseModelStatus(row.requestModelKey, enabled))
    readiness.value = await getMusePoolReadiness().catch(() => readiness.value)
    ElMessage.success(enabled ? '模型已启用' : '模型已停用')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新状态失败')
  }
}

async function loadPricing() {
  loading.value = true
  try {
    const [models, costs] = await Promise.all([
      listBillingModels().catch(() => []),
      listModelCreditCosts(),
    ])
    billingModels.value = models
    creditCosts.value = costs
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载定价配置失败')
  } finally {
    loading.value = false
  }
}

function openCostDialog(row?: ModelCreditCostDto) {
  costForm.modelKey = row?.modelKey || ''
  costForm.specKey = row?.specKey || ''
  costForm.cost = row?.cost ?? 10
  costForm.enabled = row?.enabled ?? true
  costDialogVisible.value = true
}

async function handleSaveCost() {
  if (!costForm.modelKey.trim()) return ElMessage.warning('请选择或输入模型 Key')
  costSaving.value = true
  try {
    await upsertModelCreditCost({
      modelKey: costForm.modelKey.trim(),
      specKey: costForm.specKey.trim() || undefined,
      cost: costForm.cost,
      enabled: costForm.enabled,
    })
    ElMessage.success('定价已保存')
    costDialogVisible.value = false
    await loadPricing()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    costSaving.value = false
  }
}

async function handleDeleteCost(row: ModelCreditCostDto) {
  await ElMessageBox.confirm(`确认删除 ${row.modelKey}${row.specKey ? ` (${row.specKey})` : ''} 定价规则？`, '删除定价', {
    type: 'warning',
  })
  try {
    await deleteModelCreditCost(row.modelKey, row.specKey || undefined)
    ElMessage.success('已删除')
    await loadPricing()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '删除失败')
  }
}

async function loadCatalog() {
  loading.value = true
  try {
    const [v, m] = await Promise.all([listCatalogVendors(), listCatalogModels()])
    vendors.value = v
    catalogModels.value = m
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载模型目录失败')
  } finally {
    loading.value = false
  }
}

function handleTabChange() {
  if (activeTab.value === 'pool') loadPoolModels()
  else if (activeTab.value === 'pricing') loadPricing()
  else loadCatalog()
}

onMounted(() => {
  loadPoolModels()
})
</script>

<template>
  <div class="page-stack" v-loading="loading">
    <el-tabs v-model="activeTab" @tab-change="handleTabChange">
      <!-- Tab 1: 号池模型 -->
      <el-tab-pane label="号池模型" name="pool">
        <div class="page-stack">
          <div v-if="readiness" class="kpi-grid">
            <div class="kpi-card">
              <div class="kpi-card__label">号池状态</div>
              <div class="kpi-card__value">
                <el-tag :type="readiness.ready ? 'success' : 'warning'" size="large">
                  {{ readiness.ready ? '就绪' : readinessLabels.join(' · ') }}
                </el-tag>
              </div>
            </div>
            <div class="kpi-card">
              <div class="kpi-card__label">可用账号</div>
              <div class="kpi-card__value">{{ formatNumber(readiness.accountCount) }}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-card__label">已启用模型</div>
              <div class="kpi-card__value">{{ formatNumber(readiness.enabledModelCount) }}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-card__label">可执行模型</div>
              <div class="kpi-card__value">{{ formatNumber(readiness.executableModelCount) }}</div>
            </div>
          </div>

          <div class="surface-card">
            <div class="section-header">
              <div class="page-toolbar-group">
                <el-select v-model="poolKind" clearable size="small" placeholder="模型类型" style="width: 130px" @change="loadPoolModels()">
                  <el-option label="文本 (text)" value="text" />
                  <el-option label="图片 (image)" value="image" />
                  <el-option label="视频 (video)" value="video" />
                  <el-option label="音频 (audio)" value="audio" />
                </el-select>
              </div>
              <el-button :icon="Refresh" size="small" @click="loadPoolModels(true)">同步刷新</el-button>
            </div>
            <div class="section-body">
              <el-table :data="poolModels" row-key="requestModelKey" stripe>
                <el-table-column label="模型" min-width="240">
                  <template #default="{ row }">
                    <div style="font-weight: 600">{{ row.displayLabel || row.modelName }}</div>
                    <div class="mono-text" style="color: var(--text-muted)">{{ row.requestModelKey }}</div>
                  </template>
                </el-table-column>
                <el-table-column prop="kind" label="类型" width="90" />
                <el-table-column label="协议" min-width="160">
                  <template #default="{ row }">
                    <span class="mono-text">{{ row.endpoints.join(', ') }}</span>
                  </template>
                </el-table-column>
                <el-table-column label="积分 / 次" width="110" align="right">
                  <template #default="{ row }">
                    <span class="tabular-nums">{{ row.pricing ? formatNumber(row.pricing.cost) : '未定价' }}</span>
                  </template>
                </el-table-column>
                <el-table-column label="启用" width="90">
                  <template #default="{ row }">
                    <el-switch :model-value="row.enabled" @change="(v: string | number | boolean) => handleTogglePoolModel(row, Boolean(v))" />
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <!-- Tab 2: 积分定价配置 -->
      <el-tab-pane label="积分定价矩阵" name="pricing">
        <div class="surface-card">
          <div class="section-header">
            <div class="section-title">模型积分单价</div>
            <div class="page-toolbar-group">
              <el-button type="primary" size="small" :icon="Plus" @click="openCostDialog()">新增定价</el-button>
              <el-button size="small" :icon="Refresh" @click="loadPricing">刷新</el-button>
            </div>
          </div>
          <div class="section-body">
            <el-table :data="creditCosts" stripe>
              <el-table-column prop="modelKey" label="模型 Key" min-width="200">
                <template #default="{ row }"><span class="mono-text">{{ row.modelKey }}</span></template>
              </el-table-column>
              <el-table-column prop="specKey" label="规格 Key" width="160">
                <template #default="{ row }">{{ row.specKey || '默认' }}</template>
              </el-table-column>
              <el-table-column label="单次积分" width="120" align="right">
                <template #default="{ row }"><strong class="tabular-nums">{{ formatNumber(row.cost) }}</strong></template>
              </el-table-column>
              <el-table-column label="状态" width="90">
                <template #default="{ row }">
                  <el-tag :type="row.enabled ? 'success' : 'info'" size="small">{{ row.enabled ? '启用' : '停用' }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="更新时间" width="170">
                <template #default="{ row }"><span class="tabular-nums">{{ formatDateTime(row.updatedAt) }}</span></template>
              </el-table-column>
              <el-table-column label="操作" width="140" fixed="right">
                <template #default="{ row }">
                  <el-button link type="primary" size="small" @click="openCostDialog(row)">编辑</el-button>
                  <el-button link type="danger" size="small" @click="handleDeleteCost(row)">删除</el-button>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </div>
      </el-tab-pane>

      <!-- Tab 3: 模型目录与厂商 -->
      <el-tab-pane label="模型目录" name="catalog">
        <div class="page-stack">
          <div class="surface-card">
            <div class="section-header">
              <div class="section-title">已注册厂商 ({{ vendors.length }})</div>
              <el-button size="small" :icon="Refresh" @click="loadCatalog">刷新</el-button>
            </div>
            <div class="section-body">
              <el-table :data="vendors" stripe>
                <el-table-column prop="key" label="Key" width="150">
                  <template #default="{ row }"><span class="mono-text">{{ row.key }}</span></template>
                </el-table-column>
                <el-table-column prop="name" label="名称" min-width="160" />
                <el-table-column prop="baseUrlHost" label="Host" min-width="180" />
                <el-table-column label="API Key" width="110">
                  <template #default="{ row }">
                    <el-tag :type="row.hasApiKey ? 'success' : 'info'" size="small">
                      {{ row.hasApiKey ? '已配置' : '未配置' }}
                    </el-tag>
                  </template>
                </el-table-column>
                <el-table-column label="状态" width="90">
                  <template #default="{ row }">
                    <el-tag :type="row.enabled ? 'success' : 'info'" size="small">{{ row.enabled ? '启用' : '停用' }}</el-tag>
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </div>

          <div class="surface-card">
            <div class="section-header">
              <div class="section-title">目录模型列表 ({{ catalogModels.length }})</div>
            </div>
            <div class="section-body">
              <el-table :data="catalogModels" stripe>
                <el-table-column prop="modelKey" label="模型 Key" min-width="200">
                  <template #default="{ row }"><span class="mono-text">{{ row.modelKey }}</span></template>
                </el-table-column>
                <el-table-column prop="labelZh" label="名称" min-width="160" />
                <el-table-column prop="vendorKey" label="厂商" width="120" />
                <el-table-column prop="kind" label="类型" width="90" />
                <el-table-column label="默认单价" width="110" align="right">
                  <template #default="{ row }">
                    <span class="tabular-nums">{{ row.pricing?.cost !== undefined ? formatNumber(row.pricing.cost) : '—' }}</span>
                  </template>
                </el-table-column>
                <el-table-column label="状态" width="90">
                  <template #default="{ row }">
                    <el-tag :type="row.enabled ? 'success' : 'info'" size="small">{{ row.enabled ? '启用' : '停用' }}</el-tag>
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="costDialogVisible" title="模型积分定价" width="440px">
      <el-form label-position="top">
        <el-form-item label="模型 Key">
          <el-select v-model="costForm.modelKey" filterable allow-create default-first-option style="width: 100%" placeholder="选择或输入模型 Key">
            <el-option v-for="m in billingModels" :key="m.modelKey" :label="`${m.labelZh} (${m.modelKey})`" :value="m.modelKey" />
          </el-select>
        </el-form-item>
        <el-form-item label="规格 Key（可选）">
          <el-input v-model="costForm.specKey" placeholder="留空表示默认规格" />
        </el-form-item>
        <el-form-item label="积分单价">
          <el-input-number v-model="costForm.cost" :min="0" :max="1000000" style="width: 100%" />
        </el-form-item>
        <el-form-item label="启用">
          <el-switch v-model="costForm.enabled" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="costDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="costSaving" @click="handleSaveCost">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>
