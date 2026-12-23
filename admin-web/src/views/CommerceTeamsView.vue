<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { Plus, Refresh } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  activateTeamSubscription,
  addTeamMember,
  createProduct,
  createTeam,
  deleteDictionary,
  deleteProduct,
  listAllTeamPlans,
  listDictionaries,
  listProducts,
  listTeamLedger,
  listTeamMembers,
  listTeams,
  topupTeam,
  updateProduct,
  updateProductStatus,
  upsertDictionary,
  upsertTeamPlan,
  type DictionaryItemDto,
  type ProductDto,
  type TeamCreditLedgerEntryDto,
  type TeamDto,
  type TeamMemberDto,
  type TeamSubscriptionPlanDto,
} from '@/api/commerce'
import { formatCurrencyCents, formatDateTime, formatNumber } from '@/utils/format'

const activeTab = ref<'products' | 'teams' | 'plans' | 'dicts'>('products')
const loading = ref(false)

// 商品
const products = ref<ProductDto[]>([])
const productDialog = ref(false)
const editingProductId = ref<string | null>(null)
const productForm = reactive({
  title: '',
  subtitle: '',
  description: '',
  currency: 'CNY',
  priceCents: 9900,
  stock: 9999,
  status: 'active' as 'draft' | 'active' | 'inactive',
})

// 团队
const teams = ref<TeamDto[]>([])
const teamCreateDialog = ref(false)
const teamCreateForm = reactive({ name: '', ownerLogin: '' })
const teamDetailDrawer = ref(false)
const activeTeam = ref<TeamDto | null>(null)
const teamMembers = ref<TeamMemberDto[]>([])
const teamLedger = ref<TeamCreditLedgerEntryDto[]>([])
const topupAmount = ref(1000)
const topupNote = ref('')
const newMemberLogin = ref('')
const subPlanId = ref('')
const subSeatCount = ref(5)

// 团队套餐
const teamPlans = ref<TeamSubscriptionPlanDto[]>([])
const planDialog = ref(false)
const planForm = reactive({
  id: '',
  name: '',
  tier: 'pro',
  minSeats: 1,
  maxSeats: 50,
  sortWeight: 100,
  enabled: true,
})

// 字典
const dicts = ref<DictionaryItemDto[]>([])
const dictDialog = ref(false)
const dictForm = reactive({
  id: '',
  dictType: '',
  code: '',
  name: '',
  valueJson: '',
  enabled: true,
  sortOrder: 0,
})

async function loadProducts() {
  loading.value = true
  try {
    const res = await listProducts({ page: 1, size: 100 })
    products.value = res.items || []
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载商品失败')
  } finally {
    loading.value = false
  }
}

function openProductDialog(row?: ProductDto) {
  editingProductId.value = row?.id || null
  productForm.title = row?.title || ''
  productForm.subtitle = row?.subtitle || ''
  productForm.description = row?.description || ''
  productForm.currency = row?.currency || 'CNY'
  productForm.priceCents = row?.priceCents ?? 9900
  productForm.stock = row?.stock ?? 9999
  productForm.status = row?.status || 'active'
  productDialog.value = true
}

async function handleSaveProduct() {
  if (!productForm.title.trim()) return ElMessage.warning('请输入商品标题')
  try {
    if (editingProductId.value) {
      await updateProduct(editingProductId.value, { ...productForm })
    } else {
      await createProduct({ ...productForm })
    }
    ElMessage.success('商品已保存')
    productDialog.value = false
    await loadProducts()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  }
}

async function handleProductStatus(row: ProductDto, status: 'draft' | 'active' | 'inactive') {
  try {
    await updateProductStatus(row.id, status)
    ElMessage.success('状态已更新')
    await loadProducts()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新失败')
  }
}

async function handleDeleteProduct(row: ProductDto) {
  await ElMessageBox.confirm(`确认删除商品「${row.title}」？`, '删除商品', { type: 'warning' })
  try {
    await deleteProduct(row.id)
    ElMessage.success('已删除')
    await loadProducts()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '删除失败')
  }
}

async function loadTeams() {
  loading.value = true
  try {
    const [t, p] = await Promise.all([listTeams(), listAllTeamPlans().catch(() => [])])
    teams.value = t
    teamPlans.value = p
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载团队失败')
  } finally {
    loading.value = false
  }
}

async function handleCreateTeam() {
  if (!teamCreateForm.name.trim()) return ElMessage.warning('请输入团队名称')
  try {
    await createTeam({
      name: teamCreateForm.name.trim(),
      ownerLogin: teamCreateForm.ownerLogin.trim() || undefined,
    })
    ElMessage.success('团队已创建')
    teamCreateDialog.value = false
    teamCreateForm.name = ''
    teamCreateForm.ownerLogin = ''
    await loadTeams()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '创建失败')
  }
}

async function openTeamDrawer(team: TeamDto) {
  activeTeam.value = team
  teamDetailDrawer.value = true
  try {
    const [m, l] = await Promise.all([listTeamMembers(team.id), listTeamLedger(team.id, 30)])
    teamMembers.value = m
    teamLedger.value = l.items || []
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载团队详情失败')
  }
}

async function handleTopupTeam() {
  if (!activeTeam.value || topupAmount.value <= 0) return
  try {
    await topupTeam(activeTeam.value.id, topupAmount.value, topupNote.value.trim())
    ElMessage.success('团队充值成功')
    topupNote.value = ''
    await loadTeams()
    await openTeamDrawer(activeTeam.value)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '充值失败')
  }
}

async function handleAddMember() {
  if (!activeTeam.value || !newMemberLogin.value.trim()) return
  try {
    await addTeamMember(activeTeam.value.id, { login: newMemberLogin.value.trim() })
    ElMessage.success('成员已添加')
    newMemberLogin.value = ''
    await openTeamDrawer(activeTeam.value)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '添加失败')
  }
}

async function handleActivateSub() {
  if (!activeTeam.value || !subPlanId.value) return ElMessage.warning('请选择团队套餐')
  try {
    await activateTeamSubscription(activeTeam.value.id, {
      planId: subPlanId.value,
      billingCycle: 'annual',
      seatCount: subSeatCount.value,
      issueCreditsNow: true,
    })
    ElMessage.success('团队套餐已激活')
    await loadTeams()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '激活失败')
  }
}

async function loadPlans() {
  loading.value = true
  try {
    teamPlans.value = await listAllTeamPlans()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载团队套餐失败')
  } finally {
    loading.value = false
  }
}

function openPlanDialog(row?: TeamSubscriptionPlanDto) {
  planForm.id = row?.id || ''
  planForm.name = row?.name || ''
  planForm.tier = row?.tier || 'pro'
  planForm.minSeats = row?.minSeats ?? 1
  planForm.maxSeats = row?.maxSeats ?? 50
  planForm.sortWeight = row?.sortWeight ?? 100
  planForm.enabled = row?.enabled ?? true
  planDialog.value = true
}

async function handleSavePlan() {
  if (!planForm.name.trim()) return ElMessage.warning('请输入套餐名称')
  try {
    await upsertTeamPlan({
      id: planForm.id || undefined,
      name: planForm.name.trim(),
      tier: planForm.tier.trim(),
      minSeats: planForm.minSeats,
      maxSeats: planForm.maxSeats,
      sortWeight: planForm.sortWeight,
      enabled: planForm.enabled,
      features: {},
    })
    ElMessage.success('套餐已保存')
    planDialog.value = false
    await loadPlans()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  }
}

async function loadDicts() {
  loading.value = true
  try {
    dicts.value = await listDictionaries()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载商业字典失败')
  } finally {
    loading.value = false
  }
}

function openDictDialog(row?: DictionaryItemDto) {
  dictForm.id = row?.id || ''
  dictForm.dictType = row?.dictType || ''
  dictForm.code = row?.code || ''
  dictForm.name = row?.name || ''
  dictForm.valueJson = row?.valueJson || ''
  dictForm.enabled = row?.enabled ?? true
  dictForm.sortOrder = row?.sortOrder ?? 0
  dictDialog.value = true
}

async function handleSaveDict() {
  if (!dictForm.dictType.trim() || !dictForm.code.trim() || !dictForm.name.trim()) {
    return ElMessage.warning('请填写类型、编码和名称')
  }
  try {
    await upsertDictionary({
      id: dictForm.id || undefined,
      dictType: dictForm.dictType.trim(),
      code: dictForm.code.trim(),
      name: dictForm.name.trim(),
      valueJson: dictForm.valueJson.trim() || undefined,
      enabled: dictForm.enabled,
      sortOrder: dictForm.sortOrder,
    })
    ElMessage.success('字典已保存')
    dictDialog.value = false
    await loadDicts()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  }
}

async function handleDeleteDict(row: DictionaryItemDto) {
  await ElMessageBox.confirm(`确认删除字典项「${row.name}」？`, '删除字典', { type: 'warning' })
  try {
    await deleteDictionary(row.id)
    ElMessage.success('已删除')
    await loadDicts()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '删除失败')
  }
}

function handleTabChange() {
  if (activeTab.value === 'products') loadProducts()
  else if (activeTab.value === 'teams') loadTeams()
  else if (activeTab.value === 'plans') loadPlans()
  else loadDicts()
}

onMounted(loadProducts)
</script>

<template>
  <div class="page-stack" v-loading="loading">
    <el-tabs v-model="activeTab" @tab-change="handleTabChange">
      <el-tab-pane label="商品与会员套餐" name="products">
        <div class="surface-card">
          <div class="section-header">
            <div class="section-title">商品列表</div>
            <div class="page-toolbar-group">
              <el-button type="primary" size="small" :icon="Plus" @click="openProductDialog()">新建商品</el-button>
              <el-button size="small" :icon="Refresh" @click="loadProducts">刷新</el-button>
            </div>
          </div>
          <div class="section-body">
            <el-table :data="products" stripe>
              <el-table-column prop="title" label="名称" min-width="180" />
              <el-table-column label="价格" width="120" align="right">
                <template #default="{ row }"><span class="tabular-nums">{{ formatCurrencyCents(row.priceCents, row.currency) }}</span></template>
              </el-table-column>
              <el-table-column prop="stock" label="库存" width="100" align="right" />
              <el-table-column label="状态" width="110">
                <template #default="{ row }">
                  <el-tag :type="row.status === 'active' ? 'success' : row.status === 'draft' ? 'info' : 'warning'" size="small">
                    {{ row.status }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column label="操作" width="220" fixed="right">
                <template #default="{ row }">
                  <el-button link type="primary" size="small" @click="openProductDialog(row)">编辑</el-button>
                  <el-button
                    link
                    size="small"
                    @click="handleProductStatus(row, row.status === 'active' ? 'inactive' : 'active')"
                  >
                    {{ row.status === 'active' ? '下架' : '上架' }}
                  </el-button>
                  <el-button link type="danger" size="small" @click="handleDeleteProduct(row)">删除</el-button>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="团队与并发" name="teams">
        <div class="surface-card">
          <div class="section-header">
            <div class="section-title">全部团队 ({{ teams.length }})</div>
            <div class="page-toolbar-group">
              <el-button type="primary" size="small" :icon="Plus" @click="teamCreateDialog = true">新建团队</el-button>
              <el-button size="small" :icon="Refresh" @click="loadTeams">刷新</el-button>
            </div>
          </div>
          <div class="section-body">
            <el-table :data="teams" stripe>
              <el-table-column prop="name" label="团队名称" min-width="180" />
              <el-table-column label="类型" width="90">
                <template #default="{ row }">
                  <el-tag size="small" :type="row.personal ? 'info' : 'primary'">{{ row.personal ? '个人' : '团队' }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="成员 / 上限" width="120" align="right">
                <template #default="{ row }"><span class="tabular-nums">{{ row.memberCount }} / {{ row.maxMembers }}</span></template>
              </el-table-column>
              <el-table-column label="可用积分" width="130" align="right">
                <template #default="{ row }"><strong class="tabular-nums">{{ formatNumber(row.creditsAvailable) }}</strong></template>
              </el-table-column>
              <el-table-column label="创建时间" width="165">
                <template #default="{ row }"><span class="tabular-nums">{{ formatDateTime(row.createdAt) }}</span></template>
              </el-table-column>
              <el-table-column label="操作" width="100" fixed="right">
                <template #default="{ row }">
                  <el-button link type="primary" size="small" @click="openTeamDrawer(row)">管理</el-button>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="团队企业套餐" name="plans">
        <div class="surface-card">
          <div class="section-header">
            <div class="section-title">企业套餐配置</div>
            <el-button type="primary" size="small" :icon="Plus" @click="openPlanDialog()">新增套餐</el-button>
          </div>
          <div class="section-body">
            <el-table :data="teamPlans" stripe>
              <el-table-column prop="name" label="套餐名称" min-width="160" />
              <el-table-column prop="tier" label="等级" width="120" />
              <el-table-column label="席位范围" width="140">
                <template #default="{ row }"><span class="tabular-nums">{{ row.minSeats }} ~ {{ row.maxSeats }}</span></template>
              </el-table-column>
              <el-table-column label="状态" width="90">
                <template #default="{ row }">
                  <el-tag :type="row.enabled ? 'success' : 'info'" size="small">{{ row.enabled ? '启用' : '停用' }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="操作" width="90" fixed="right">
                <template #default="{ row }">
                  <el-button link type="primary" size="small" @click="openPlanDialog(row)">编辑</el-button>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="商业字典" name="dicts">
        <div class="surface-card">
          <div class="section-header">
            <div class="section-title">字典项</div>
            <el-button type="primary" size="small" :icon="Plus" @click="openDictDialog()">新增字典</el-button>
          </div>
          <div class="section-body">
            <el-table :data="dicts" stripe>
              <el-table-column prop="dictType" label="类型" width="150" />
              <el-table-column prop="code" label="编码" width="150" />
              <el-table-column prop="name" label="名称" min-width="160" />
              <el-table-column prop="sortOrder" label="排序" width="80" />
              <el-table-column label="状态" width="90">
                <template #default="{ row }">
                  <el-tag :type="row.enabled ? 'success' : 'info'" size="small">{{ row.enabled ? '启用' : '停用' }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="操作" width="130" fixed="right">
                <template #default="{ row }">
                  <el-button link type="primary" size="small" @click="openDictDialog(row)">编辑</el-button>
                  <el-button link type="danger" size="small" @click="handleDeleteDict(row)">删除</el-button>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>

    <!-- 商品弹窗 -->
    <el-dialog v-model="productDialog" :title="editingProductId ? '编辑商品' : '新建商品'" width="480px">
      <el-form label-position="top">
        <el-form-item label="标题"><el-input v-model="productForm.title" /></el-form-item>
        <el-form-item label="副标题"><el-input v-model="productForm.subtitle" /></el-form-item>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
          <el-form-item label="价格（分）"><el-input-number v-model="productForm.priceCents" :min="0" style="width: 100%" /></el-form-item>
          <el-form-item label="库存"><el-input-number v-model="productForm.stock" :min="0" style="width: 100%" /></el-form-item>
        </div>
        <el-form-item label="描述"><el-input v-model="productForm.description" type="textarea" :rows="3" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="productDialog = false">取消</el-button>
        <el-button type="primary" @click="handleSaveProduct">保存</el-button>
      </template>
    </el-dialog>

    <!-- 新建团队弹窗 -->
    <el-dialog v-model="teamCreateDialog" title="新建团队" width="420px">
      <el-form label-position="top">
        <el-form-item label="团队名称"><el-input v-model="teamCreateForm.name" /></el-form-item>
        <el-form-item label="负责人登录名（可选）"><el-input v-model="teamCreateForm.ownerLogin" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="teamCreateDialog = false">取消</el-button>
        <el-button type="primary" @click="handleCreateTeam">创建</el-button>
      </template>
    </el-dialog>

    <!-- 团队管理抽屉 -->
    <el-drawer v-model="teamDetailDrawer" :title="`团队管理 · ${activeTeam?.name || ''}`" size="600px">
      <div class="page-stack">
        <div class="surface-card" style="padding: 14px">
          <div style="font-weight: 600; margin-bottom: 10px">积分充值</div>
          <div class="page-toolbar-group">
            <el-input-number v-model="topupAmount" :min="1" :step="100" />
            <el-input v-model="topupNote" placeholder="备注" style="width: 180px" />
            <el-button type="primary" @click="handleTopupTeam">充值</el-button>
          </div>
        </div>

        <div class="surface-card" style="padding: 14px">
          <div style="font-weight: 600; margin-bottom: 10px">激活年度企业套餐</div>
          <div class="page-toolbar-group">
            <el-select v-model="subPlanId" placeholder="选择套餐" style="width: 200px">
              <el-option v-for="p in teamPlans" :key="p.id" :label="p.name" :value="p.id" />
            </el-select>
            <el-input-number v-model="subSeatCount" :min="1" :max="500" />
            <el-button type="primary" @click="handleActivateSub">激活</el-button>
          </div>
        </div>

        <div class="surface-card" style="padding: 14px">
          <div class="page-toolbar" style="margin-bottom: 10px">
            <strong>成员 ({{ teamMembers.length }})</strong>
            <div class="page-toolbar-group">
              <el-input v-model="newMemberLogin" size="small" placeholder="输入成员 login" style="width: 160px" />
              <el-button size="small" type="primary" @click="handleAddMember">添加</el-button>
            </div>
          </div>
          <el-table :data="teamMembers" size="small" stripe>
            <el-table-column prop="login" label="账号" />
            <el-table-column prop="role" label="角色" width="100" />
          </el-table>
        </div>

        <div class="surface-card" style="padding: 14px">
          <div style="font-weight: 600; margin-bottom: 10px">近期账本</div>
          <el-table :data="teamLedger" size="small" stripe>
            <el-table-column prop="entryType" label="类型" width="110" />
            <el-table-column prop="amount" label="积分" width="90" align="right" />
            <el-table-column prop="note" label="备注" show-overflow-tooltip />
            <el-table-column label="时间" width="150">
              <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
            </el-table-column>
          </el-table>
        </div>
      </div>
    </el-drawer>

    <!-- 团队套餐弹窗 -->
    <el-dialog v-model="planDialog" title="团队企业套餐" width="440px">
      <el-form label-position="top">
        <el-form-item label="套餐名称"><el-input v-model="planForm.name" /></el-form-item>
        <el-form-item label="等级标识"><el-input v-model="planForm.tier" /></el-form-item>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
          <el-form-item label="最少席位"><el-input-number v-model="planForm.minSeats" :min="1" style="width: 100%" /></el-form-item>
          <el-form-item label="最多席位"><el-input-number v-model="planForm.maxSeats" :min="1" style="width: 100%" /></el-form-item>
        </div>
        <el-form-item label="启用"><el-switch v-model="planForm.enabled" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="planDialog = false">取消</el-button>
        <el-button type="primary" @click="handleSavePlan">保存</el-button>
      </template>
    </el-dialog>

    <!-- 商业字典弹窗 -->
    <el-dialog v-model="dictDialog" title="商业字典项" width="440px">
      <el-form label-position="top">
        <el-form-item label="字典类型"><el-input v-model="dictForm.dictType" /></el-form-item>
        <el-form-item label="编码"><el-input v-model="dictForm.code" /></el-form-item>
        <el-form-item label="名称"><el-input v-model="dictForm.name" /></el-form-item>
        <el-form-item label="扩展 JSON"><el-input v-model="dictForm.valueJson" type="textarea" :rows="3" /></el-form-item>
        <el-form-item label="启用"><el-switch v-model="dictForm.enabled" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dictDialog = false">取消</el-button>
        <el-button type="primary" @click="handleSaveDict">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>
