<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { Refresh, Search } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  adjustAdminUserCredits,
  deleteAdminUser,
  fetchAdminUserCredits,
  fetchAdminUserCreditsLedger,
  fetchAdminUserTaskLog,
  listAdminCreditGrants,
  listAdminUsers,
  listEmailCampaignRecipients,
  sendEmailCampaign,
  setAdminUserMembership,
  updateAdminUser,
  type AdminCreditGrantRecord,
  type AdminLedgerEntry,
  type AdminTaskLogBundle,
  type AdminUserCreditsOverview,
  type AdminUserDto,
} from '@/api/users'
import { listProducts, type ProductDto } from '@/api/commerce'
import { useAuthStore } from '@/stores/auth'
import { formatDateTime, formatDurationMs, formatJson, formatNumber } from '@/utils/format'

const auth = useAuthStore()
const activeTab = ref<'users' | 'grants' | 'email'>('users')

// 用户列表
const usersLoading = ref(false)
const users = ref<AdminUserDto[]>([])
const usersTotal = ref(0)
const userQuery = reactive({
  q: '',
  includeDeleted: false,
  page: 1,
  pageSize: 20,
})
const membershipProducts = ref<ProductDto[]>([])

// 积分调账弹窗
const creditDialog = ref(false)
const creditTarget = ref<AdminUserDto | null>(null)
const creditForm = reactive({ delta: 100, note: '' })
const creditSaving = ref(false)

// 会员设置弹窗
const memberDialog = ref(false)
const memberTarget = ref<AdminUserDto | null>(null)
const memberForm = reactive<{ productId: string | null; endAt: string }>({ productId: null, endAt: '' })
const memberSaving = ref(false)

// 用户积分账本抽屉
const ledgerDrawer = ref(false)
const ledgerUser = ref<AdminUserDto | null>(null)
const ledgerLoading = ref(false)
const creditsOverview = ref<AdminUserCreditsOverview | null>(null)
const ledgerItems = ref<AdminLedgerEntry[]>([])
const ledgerNextCursor = ref<{ id: string; createdAt: string } | null>(null)
const ledgerTaskLike = ref('')

// 二级任务详情抽屉
const taskDrawer = ref(false)
const taskLoading = ref(false)
const taskBundle = ref<AdminTaskLogBundle | null>(null)

// 积分发放记录
const grantsLoading = ref(false)
const grants = ref<AdminCreditGrantRecord[]>([])
const grantsTotal = ref(0)
const grantQuery = reactive({ q: '', grantType: '', page: 1, pageSize: 20 })

// 邮件群发
const emailLoading = ref(false)
const recipients = ref<Array<{ id: string; email: string; login: string }>>([])
const recipientsTotal = ref(0)
const emailForm = reactive({ subject: '', body: '' })
const emailSending = ref(false)

async function loadUsers() {
  usersLoading.value = true
  try {
    const res = await listAdminUsers({
      q: userQuery.q.trim() || undefined,
      includeDeleted: userQuery.includeDeleted,
      page: userQuery.page,
      pageSize: userQuery.pageSize,
    })
    users.value = res.items || []
    usersTotal.value = res.total || 0
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载用户列表失败')
  } finally {
    usersLoading.value = false
  }
}

async function loadMembershipProducts() {
  try {
    const res = await listProducts({ status: 'active', entitlementType: 'membership', page: 1, size: 100 })
    membershipProducts.value = res.items || []
  } catch {
    membershipProducts.value = []
  }
}

async function handleToggleRole(row: AdminUserDto) {
  const nextRole = row.role === 'admin' ? null : 'admin'
  try {
    await updateAdminUser(row.id, { role: nextRole })
    ElMessage.success(nextRole === 'admin' ? '已设为管理员' : '已取消管理员')
    await loadUsers()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新角色失败')
  }
}

async function handleToggleDisabled(row: AdminUserDto) {
  try {
    await updateAdminUser(row.id, { disabled: !row.disabled })
    ElMessage.success(row.disabled ? '账号已启用' : '账号已禁用')
    await loadUsers()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新状态失败')
  }
}

async function handleDeleteUser(row: AdminUserDto) {
  await ElMessageBox.confirm(`确认删除用户「${row.login}」？`, '删除用户', { type: 'warning' })
  try {
    await deleteAdminUser(row.id)
    ElMessage.success('用户已删除')
    await loadUsers()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '删除失败')
  }
}

function openCreditDialog(row: AdminUserDto) {
  creditTarget.value = row
  creditForm.delta = 100
  creditForm.note = ''
  creditDialog.value = true
}

async function handleSubmitCredit() {
  if (!creditTarget.value || !creditForm.delta) return ElMessage.warning('请输入非零积分变更值')
  creditSaving.value = true
  try {
    await adjustAdminUserCredits(creditTarget.value.id, creditForm.delta, creditForm.note.trim())
    ElMessage.success('积分调整成功')
    creditDialog.value = false
    await loadUsers()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '积分调整失败')
  } finally {
    creditSaving.value = false
  }
}

function openMemberDialog(row: AdminUserDto) {
  memberTarget.value = row
  memberForm.productId = null
  memberForm.endAt = row.membership?.endAt || new Date(Date.now() + 30 * 86400 * 1000).toISOString()
  memberDialog.value = true
}

async function handleSubmitMembership() {
  if (!memberTarget.value) return
  if (memberForm.productId && !memberForm.endAt) return ElMessage.warning('请选择到期时间')
  memberSaving.value = true
  try {
    await setAdminUserMembership(memberTarget.value.id, {
      productId: memberForm.productId,
      endAt: memberForm.productId ? new Date(memberForm.endAt).toISOString() : null,
    })
    ElMessage.success(memberForm.productId ? '会员套餐已配置' : '已取消会员套餐')
    memberDialog.value = false
    await loadUsers()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败')
  } finally {
    memberSaving.value = false
  }
}

async function openLedgerDrawer(row: AdminUserDto) {
  ledgerUser.value = row
  ledgerTaskLike.value = ''
  ledgerDrawer.value = true
  await loadUserLedger(true)
}

async function loadUserLedger(reset = true) {
  if (!ledgerUser.value) return
  ledgerLoading.value = true
  try {
    if (reset) {
      const [ov, lg] = await Promise.all([
        fetchAdminUserCredits(ledgerUser.value.id),
        fetchAdminUserCreditsLedger(ledgerUser.value.id, {
          taskIdLike: ledgerTaskLike.value.trim() || undefined,
          limit: 30,
        }),
      ])
      creditsOverview.value = ov
      ledgerItems.value = lg.items || []
      ledgerNextCursor.value = lg.nextCursor || null
    } else if (ledgerNextCursor.value) {
      const lg = await fetchAdminUserCreditsLedger(ledgerUser.value.id, {
        taskIdLike: ledgerTaskLike.value.trim() || undefined,
        cursor: ledgerNextCursor.value.id,
        cursorAt: ledgerNextCursor.value.createdAt,
        limit: 30,
      })
      ledgerItems.value.push(...(lg.items || []))
      ledgerNextCursor.value = lg.nextCursor || null
    }
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载账本失败')
  } finally {
    ledgerLoading.value = false
  }
}

async function openTaskLog(taskId: string) {
  if (!ledgerUser.value) return
  taskDrawer.value = true
  taskLoading.value = true
  taskBundle.value = null
  try {
    taskBundle.value = await fetchAdminUserTaskLog(ledgerUser.value.id, taskId)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载任务详情失败')
  } finally {
    taskLoading.value = false
  }
}

async function loadGrants() {
  grantsLoading.value = true
  try {
    const res = await listAdminCreditGrants({
      q: grantQuery.q.trim() || undefined,
      grantType: grantQuery.grantType || undefined,
      page: grantQuery.page,
      pageSize: grantQuery.pageSize,
    })
    grants.value = res.items || []
    grantsTotal.value = res.total || 0
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载发放记录失败')
  } finally {
    grantsLoading.value = false
  }
}

async function loadRecipients() {
  emailLoading.value = true
  try {
    const res = await listEmailCampaignRecipients(1, 30)
    recipients.value = res.items || []
    recipientsTotal.value = res.total || 0
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载收件人失败')
  } finally {
    emailLoading.value = false
  }
}

async function handleSendEmail() {
  if (!emailForm.subject.trim() || !emailForm.body.trim()) {
    return ElMessage.warning('请填写邮件标题与正文')
  }
  await ElMessageBox.confirm(`确认向 ${recipientsTotal.value} 名有效邮箱用户发送邮件？`, '群发邮件', { type: 'warning' })
  emailSending.value = true
  try {
    const res = await sendEmailCampaign(emailForm.subject.trim(), emailForm.body.trim())
    ElMessage.success(`发送完成：成功 ${res.sent}，失败 ${res.failed}，跳过 ${res.skippedNoEmail}`)
    emailForm.subject = ''
    emailForm.body = ''
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '发送失败')
  } finally {
    emailSending.value = false
  }
}

function handleTabChange() {
  if (activeTab.value === 'grants') loadGrants()
  else if (activeTab.value === 'email') loadRecipients()
}

onMounted(() => {
  loadUsers()
  loadMembershipProducts()
})
</script>

<template>
  <div class="page-stack">
    <el-tabs v-model="activeTab" @tab-change="handleTabChange">
      <!-- Tab 1: 用户账号 -->
      <el-tab-pane label="用户列表" name="users">
        <div class="surface-card" v-loading="usersLoading">
          <div class="section-header">
            <div class="page-toolbar-group">
              <el-input
                v-model="userQuery.q"
                clearable
                size="small"
                placeholder="搜索账号 / 邮箱 / ID"
                :prefix-icon="Search"
                style="width: 240px"
                @keyup.enter="userQuery.page = 1; loadUsers()"
              />
              <el-checkbox v-model="userQuery.includeDeleted" @change="userQuery.page = 1; loadUsers()">
                含已删除
              </el-checkbox>
              <el-button type="primary" size="small" @click="userQuery.page = 1; loadUsers()">搜索</el-button>
            </div>
            <el-button size="small" :icon="Refresh" @click="loadUsers">刷新</el-button>
          </div>

          <div class="section-body">
            <el-table :data="users" stripe>
              <el-table-column label="用户" min-width="180">
                <template #default="{ row }">
                  <div style="display: flex; align-items: center; gap: 6px">
                    <strong>{{ row.login }}</strong>
                    <el-tag v-if="row.role === 'admin'" type="primary" size="small">admin</el-tag>
                    <el-tag v-if="row.guest" type="info" size="small">guest</el-tag>
                  </div>
                  <div style="font-size: 12px; color: var(--text-muted)">{{ row.email || row.phone || row.id }}</div>
                </template>
              </el-table-column>

              <el-table-column label="状态" width="90">
                <template #default="{ row }">
                  <el-tag v-if="row.deletedAt" type="danger" size="small">已删除</el-tag>
                  <el-tag v-else-if="row.disabled" type="warning" size="small">已禁用</el-tag>
                  <el-tag v-else type="success" size="small">正常</el-tag>
                </template>
              </el-table-column>

              <el-table-column label="积分（可用 / 冻结）" width="165" align="right">
                <template #default="{ row }">
                  <div class="tabular-nums" style="font-weight: 600">{{ formatNumber(row.creditsAvailable) }}</div>
                  <div class="tabular-nums" style="font-size: 12px; color: var(--text-muted)">
                    冻结 {{ formatNumber(row.creditsFrozen) }}
                  </div>
                </template>
              </el-table-column>

              <el-table-column label="会员套餐" min-width="160">
                <template #default="{ row }">
                  <template v-if="row.membership">
                    <el-tag size="small" type="warning">{{ row.membership.planCode }}</el-tag>
                    <div class="mono-text" style="color: var(--text-muted)">至 {{ formatDateTime(row.membership.endAt) }}</div>
                  </template>
                  <span v-else style="color: var(--text-muted)">—</span>
                </template>
              </el-table-column>

              <el-table-column label="最近活跃" width="165">
                <template #default="{ row }"><span class="tabular-nums">{{ formatDateTime(row.lastSeenAt) }}</span></template>
              </el-table-column>

              <el-table-column label="操作" width="270" fixed="right">
                <template #default="{ row }">
                  <el-space wrap :size="4">
                    <el-button link type="primary" size="small" @click="openCreditDialog(row)">调积分</el-button>
                    <el-button link type="primary" size="small" @click="openLedgerDrawer(row)">流水</el-button>
                    <el-button link type="primary" size="small" @click="openMemberDialog(row)">会员</el-button>
                    <el-dropdown trigger="click" :disabled="row.id === auth.user?.sub">
                      <el-button link size="small">更多</el-button>
                      <template #dropdown>
                        <el-dropdown-menu>
                          <el-dropdown-item @click="handleToggleRole(row)">
                            {{ row.role === 'admin' ? '撤销管理员' : '设为管理员' }}
                          </el-dropdown-item>
                          <el-dropdown-item @click="handleToggleDisabled(row)">
                            {{ row.disabled ? '启用账号' : '禁用账号' }}
                          </el-dropdown-item>
                          <el-dropdown-item divided @click="handleDeleteUser(row)">
                            <span style="color: #ef4444">删除用户</span>
                          </el-dropdown-item>
                        </el-dropdown-menu>
                      </template>
                    </el-dropdown>
                  </el-space>
                </template>
              </el-table-column>
            </el-table>

            <div style="margin-top: 14px; display: flex; justify-content: flex-end">
              <el-pagination
                v-model:current-page="userQuery.page"
                v-model:page-size="userQuery.pageSize"
                :total="usersTotal"
                :page-sizes="[20, 50, 100]"
                layout="total, sizes, prev, pager, next"
                @change="loadUsers"
              />
            </div>
          </div>
        </div>
      </el-tab-pane>

      <!-- Tab 2: 积分发放记录 -->
      <el-tab-pane label="积分发放记录" name="grants">
        <div class="surface-card" v-loading="grantsLoading">
          <div class="section-header">
            <div class="page-toolbar-group">
              <el-input v-model="grantQuery.q" clearable size="small" placeholder="搜索用户 / 套餐" style="width: 220px" />
              <el-select v-model="grantQuery.grantType" clearable size="small" placeholder="发放类型" style="width: 130px">
                <el-option label="月度额度" value="monthly" />
                <el-option label="每日赠送" value="daily" />
              </el-select>
              <el-button type="primary" size="small" @click="grantQuery.page = 1; loadGrants()">查询</el-button>
            </div>
          </div>
          <div class="section-body">
            <el-table :data="grants" stripe>
              <el-table-column label="用户" min-width="160">
                <template #default="{ row }">{{ row.userLogin || row.userName || row.ownerId }}</template>
              </el-table-column>
              <el-table-column prop="planCode" label="套餐" width="120" />
              <el-table-column prop="grantType" label="类型" width="100" />
              <el-table-column label="发放积分" width="110" align="right">
                <template #default="{ row }"><strong class="tabular-nums">{{ formatNumber(row.amount) }}</strong></template>
              </el-table-column>
              <el-table-column label="发放时间" width="165">
                <template #default="{ row }"><span class="tabular-nums">{{ formatDateTime(row.grantedAt) }}</span></template>
              </el-table-column>
              <el-table-column label="失效时间" width="165">
                <template #default="{ row }"><span class="tabular-nums">{{ formatDateTime(row.expiresAt) }}</span></template>
              </el-table-column>
            </el-table>
            <div style="margin-top: 14px; display: flex; justify-content: flex-end">
              <el-pagination
                v-model:current-page="grantQuery.page"
                v-model:page-size="grantQuery.pageSize"
                :total="grantsTotal"
                layout="total, prev, pager, next"
                @change="loadGrants"
              />
            </div>
          </div>
        </div>
      </el-tab-pane>

      <!-- Tab 3: 营销邮件群发 -->
      <el-tab-pane label="邮件群发" name="email">
        <div class="surface-card" v-loading="emailLoading">
          <div class="section-header">
            <div class="section-title">全站邮件群发（有效邮箱 {{ formatNumber(recipientsTotal) }}）</div>
          </div>
          <div class="section-body" style="max-width: 680px">
            <el-form label-position="top">
              <el-form-item label="邮件主题">
                <el-input v-model="emailForm.subject" maxlength="200" />
              </el-form-item>
              <el-form-item label="正文内容">
                <el-input v-model="emailForm.body" type="textarea" :rows="6" maxlength="5000" />
              </el-form-item>
              <el-button type="primary" :loading="emailSending" @click="handleSendEmail">发送全站邮件</el-button>
            </el-form>
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>

    <!-- 调整积分弹窗 -->
    <el-dialog v-model="creditDialog" :title="`调整积分 · ${creditTarget?.login || ''}`" width="420px">
      <el-form label-position="top">
        <el-form-item label="变动积分（正数发放，负数扣减）">
          <el-input-number v-model="creditForm.delta" :min="-10000000" :max="10000000" :step="100" style="width: 100%" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="creditForm.note" maxlength="200" placeholder="可选备注" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="creditDialog = false">取消</el-button>
        <el-button type="primary" :loading="creditSaving" @click="handleSubmitCredit">确认</el-button>
      </template>
    </el-dialog>

    <!-- 配置会员套餐弹窗 -->
    <el-dialog v-model="memberDialog" :title="`配置会员 · ${memberTarget?.login || ''}`" width="440px">
      <el-form label-position="top">
        <el-form-item label="选择套餐（留空则取消会员）">
          <el-select v-model="memberForm.productId" clearable style="width: 100%" placeholder="选择会员商品">
            <el-option v-for="p in membershipProducts" :key="p.id" :label="p.title" :value="p.id" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="memberForm.productId" label="到期时间">
          <el-date-picker v-model="memberForm.endAt" type="datetime" style="width: 100%" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="memberDialog = false">取消</el-button>
        <el-button type="primary" :loading="memberSaving" @click="handleSubmitMembership">保存</el-button>
      </template>
    </el-dialog>

    <!-- 积分流水抽屉 -->
    <el-drawer v-model="ledgerDrawer" :title="`积分流水 · ${ledgerUser?.login || ''}`" size="680px">
      <div class="page-stack" v-loading="ledgerLoading">
        <div v-if="creditsOverview" class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-card__label">累计消耗</div>
            <div class="kpi-card__value">{{ formatNumber(creditsOverview.totals.deductTotal) }}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-card__label">本月消耗</div>
            <div class="kpi-card__value">{{ formatNumber(creditsOverview.totals.deductMonth) }}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-card__label">今日消耗</div>
            <div class="kpi-card__value">{{ formatNumber(creditsOverview.totals.deductToday) }}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-card__label">当前冻结</div>
            <div class="kpi-card__value">{{ formatNumber(creditsOverview.totals.frozenNow) }}</div>
          </div>
        </div>

        <div class="page-toolbar-group">
          <el-input v-model="ledgerTaskLike" size="small" clearable placeholder="按 Task ID 筛选" style="width: 240px" />
          <el-button size="small" type="primary" @click="loadUserLedger(true)">筛选</el-button>
        </div>

        <el-table :data="ledgerItems" stripe size="small">
          <el-table-column prop="entryType" label="类型" width="110" />
          <el-table-column label="变动" width="95" align="right">
            <template #default="{ row }">
              <strong class="tabular-nums" :style="{ color: row.amount >= 0 ? '#10b981' : '#ef4444' }">
                {{ row.amount > 0 ? `+${row.amount}` : row.amount }}
              </strong>
            </template>
          </el-table-column>
          <el-table-column prop="taskKind" label="任务类型" width="110" />
          <el-table-column label="Task ID" min-width="150" show-overflow-tooltip>
            <template #default="{ row }">
              <el-button v-if="row.taskId" link type="primary" size="small" @click="openTaskLog(row.taskId)">
                {{ row.taskId }}
              </el-button>
              <span v-else>—</span>
            </template>
          </el-table-column>
          <el-table-column prop="note" label="备注" min-width="120" show-overflow-tooltip />
          <el-table-column label="时间" width="155">
            <template #default="{ row }"><span class="tabular-nums">{{ formatDateTime(row.createdAt) }}</span></template>
          </el-table-column>
        </el-table>

        <el-button v-if="ledgerNextCursor" @click="loadUserLedger(false)">加载更多</el-button>
      </div>
    </el-drawer>

    <!-- 任务详情二级抽屉 -->
    <el-drawer v-model="taskDrawer" title="任务调用详情" size="580px">
      <div v-loading="taskLoading" class="page-stack">
        <template v-if="taskBundle">
          <el-descriptions :column="2" border size="small">
            <el-descriptions-item label="Task ID" :span="2">{{ taskBundle.taskId }}</el-descriptions-item>
            <el-descriptions-item label="冻结">{{ taskBundle.credits.reserved }}</el-descriptions-item>
            <el-descriptions-item label="实扣">{{ taskBundle.credits.deducted }}</el-descriptions-item>
            <el-descriptions-item label="释放">{{ taskBundle.credits.released }}</el-descriptions-item>
            <el-descriptions-item label="待决">{{ taskBundle.credits.pending }}</el-descriptions-item>
          </el-descriptions>

          <div v-for="(call, idx) in taskBundle.vendorCalls" :key="idx" class="surface-card" style="padding: 12px">
            <div style="display: flex; justify-content: space-between; margin-bottom: 8px; font-size: 13px">
              <strong>{{ call.vendor }}</strong>
              <span>{{ call.status }} · {{ formatDurationMs(call.durationMs) }}</span>
            </div>
            <div v-if="call.errorMessage" style="color: #ef4444; font-size: 12px; margin-bottom: 8px">{{ call.errorMessage }}</div>
            <pre class="json-viewer">{{ formatJson(call.responseJson || call.requestJson) }}</pre>
          </div>
        </template>
      </div>
    </el-drawer>
  </div>
</template>
