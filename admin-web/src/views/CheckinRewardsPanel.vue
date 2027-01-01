<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { getAccountSettings, saveAccountSettings } from '@/api/growth'
import { changeSubscription, listAdminSubscriptions, listSubscriptionGrants } from '@/api/phaseB'
import { formatDateTime } from '@/utils/format'

const accountLoading = ref(false)
const saving = ref(false)

const accountForm = reactive({
  checkInEnabled: true,
  checkInRewardCredits: 20,
  membershipEnabled: true,
  sessionTtlDays: 30,
  maxActiveSessions: 10,
})

async function loadAccountSettings() {
  accountLoading.value = true
  try {
    const res = await getAccountSettings()
    if (res.settings) {
      Object.assign(accountForm, res.settings)
    } else {
      accountForm.sessionTtlDays = res.effectiveSessionTtlDays
      accountForm.maxActiveSessions = res.effectiveMaxActiveSessions
    }
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载签到配置失败')
  } finally {
    accountLoading.value = false
  }
}

async function handleSaveCheckin() {
  saving.value = true
  try {
    await saveAccountSettings({ ...accountForm })
    ElMessage.success('签到配置已保存')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    saving.value = false
  }
}

const subscriptionsLoading = ref(false)
const subscriptionItems = ref<Array<Record<string, any>>>([])
const subscriptionOwner = ref('')
const subscriptionGrants = ref<Array<Record<string, any>>>([])
const grantsVisible = ref(false)
const grantsSubscriptionId = ref('')

async function loadSubscriptions() {
  subscriptionsLoading.value = true
  try {
    subscriptionItems.value = (await listAdminSubscriptions(subscriptionOwner.value.trim() || undefined)).items || []
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载订阅失败')
  } finally {
    subscriptionsLoading.value = false
  }
}

async function openGrants(row: Record<string, any>) {
  const res = await listSubscriptionGrants(String(row.id))
  subscriptionGrants.value = res.items || []
  grantsSubscriptionId.value = String(row.id)
  grantsVisible.value = true
}

async function changeSubscriptionRow(row: Record<string, any>, action: 'REPAIR_SCHEDULE' | 'STOP_FUTURE') {
  try {
    const caseId = await ElMessageBox.prompt('请填写关联差错号', action === 'REPAIR_SCHEDULE' ? '纠正发分日程' : '停止后续发放', { inputPlaceholder: '差错号', inputValidator: v => Boolean(v && v.trim()) || '请填写差错号' }).then(r => r.value)
    const reason = await ElMessageBox.prompt('请填写操作原因', '确认操作', { inputPlaceholder: '操作原因', inputValidator: v => Boolean(v && v.trim()) || '请填写原因' }).then(r => r.value)
    await changeSubscription(String(row.id), { action, caseId }, reason)
    ElMessage.success('订阅已更新')
    await loadSubscriptions()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err instanceof Error ? err.message : '操作失败')
  }
}

onMounted(() => {
  loadAccountSettings()
  loadSubscriptions()
})
</script>

<template>
  <div class="page-stack">
    <div class="surface-card" v-loading="accountLoading">
      <div class="section-header">
        <div class="section-title">每日签到</div>
      </div>
      <div class="section-body" style="max-width: 520px">
        <el-form label-position="left" label-width="150px">
          <el-form-item label="开启每日签到">
            <el-switch v-model="accountForm.checkInEnabled" />
          </el-form-item>
          <el-form-item label="签到奖励积分">
            <el-input-number v-model="accountForm.checkInRewardCredits" :min="1" :max="1000000" />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="saving" @click="handleSaveCheckin">保存设置</el-button>
          </el-form-item>
        </el-form>
      </div>
    </div>

    <div class="surface-card" v-loading="subscriptionsLoading">
      <div class="section-header">
        <div class="section-title">周期会员订阅</div>
        <div class="page-toolbar-group">
          <el-input v-model="subscriptionOwner" size="small" placeholder="按用户 ID 筛选" style="width: 220px" clearable />
          <el-button size="small" type="primary" @click="loadSubscriptions">查询</el-button>
        </div>
      </div>
      <div class="section-body">
        <el-table :data="subscriptionItems" stripe>
          <el-table-column prop="ownerId" label="用户" width="160" />
          <el-table-column prop="billingCycle" label="周期" width="90" />
          <el-table-column prop="status" label="状态" width="90" />
          <el-table-column label="期限" min-width="200"><template #default="{ row }">{{ formatDateTime(row.startAt) }} ~ {{ formatDateTime(row.endAt) }}</template></el-table-column>
          <el-table-column label="已发期次" width="100"><template #default="{ row }">{{ row.creditGrantsIssued }} / {{ row.creditGrantCount }}</template></el-table-column>
          <el-table-column label="下期发放" width="165"><template #default="{ row }">{{ row.nextCreditGrantAt ? formatDateTime(row.nextCreditGrantAt) : '—' }}</template></el-table-column>
          <el-table-column label="暂停" width="70"><template #default="{ row }">{{ row.grantPaused ? '是' : '否' }}</template></el-table-column>
          <el-table-column label="操作" width="260">
            <template #default="{ row }">
              <el-button size="small" text @click="openGrants(row)">发分记录</el-button>
              <el-button size="small" text @click="changeSubscriptionRow(row, 'REPAIR_SCHEDULE')">纠正日程</el-button>
              <el-button size="small" type="danger" text @click="changeSubscriptionRow(row, 'STOP_FUTURE')">停止后续</el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </div>

    <el-drawer v-model="grantsVisible" :title="`发分记录 · ${grantsSubscriptionId}`" size="520px">
      <el-table :data="subscriptionGrants" size="small" stripe>
        <el-table-column prop="grantType" label="类型" width="90" />
        <el-table-column prop="grantKey" label="期次" width="140" />
        <el-table-column prop="amount" label="积分" width="90" />
        <el-table-column label="发放时间" width="165"><template #default="{ row }">{{ formatDateTime(row.grantedAt) }}</template></el-table-column>
        <el-table-column label="到期" width="165"><template #default="{ row }">{{ row.expiresAt ? formatDateTime(row.expiresAt) : '永久' }}</template></el-table-column>
      </el-table>
    </el-drawer>
  </div>
</template>
