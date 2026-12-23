<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import {
  getAccountSettings,
  getReferralConfig,
  listReferralBindings,
  listReferralGrants,
  listReferralOverview,
  regenerateReferralImage,
  saveAccountSettings,
  saveReferralConfig,
  type ReferralBindingItem,
  type ReferralGrantItem,
  type ReferralOverviewItem,
} from '@/api/growth'
import { formatDateTime, formatNumber } from '@/utils/format'

const activeTab = ref<'checkin' | 'referral-cfg' | 'referral-data'>('checkin')
const loading = ref(false)
const saving = ref(false)

const accountForm = reactive({
  checkInEnabled: true,
  checkInRewardCredits: 20,
  membershipEnabled: true,
  sessionTtlDays: 30,
  maxActiveSessions: 10,
})

const referralForm = reactive({
  enabled: false,
  title: '',
  body: '',
  cta_text: '',
  image_url: '' as string | null,
  invitee_welcome_credits: 50,
  anti_self_check: true,
  anti_self_window_days: 7,
})
const regenBusy = ref(false)

const dataSubTab = ref<'overview' | 'bindings' | 'grants'>('overview')
const searchText = ref('')
const overviewItems = ref<ReferralOverviewItem[]>([])
const bindingItems = ref<ReferralBindingItem[]>([])
const grantItems = ref<ReferralGrantItem[]>([])

async function loadAccountSettings() {
  loading.value = true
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
    loading.value = false
  }
}

async function handleSaveAccount() {
  saving.value = true
  try {
    await saveAccountSettings({ ...accountForm })
    ElMessage.success('签到与账户设置已保存')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    saving.value = false
  }
}

async function loadReferralConfig() {
  loading.value = true
  try {
    const res = await getReferralConfig()
    Object.assign(referralForm, {
      enabled: Boolean(res.enabled),
      title: res.title || '',
      body: res.body || '',
      cta_text: res.cta_text || '',
      image_url: res.image_url || null,
      invitee_welcome_credits: res.invitee_welcome_credits ?? 0,
      anti_self_check: Boolean(res.anti_self_check),
      anti_self_window_days: res.anti_self_window_days ?? 7,
    })
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载邀请配置失败')
  } finally {
    loading.value = false
  }
}

async function handleSaveReferral() {
  saving.value = true
  try {
    const res = await saveReferralConfig({
      enabled: referralForm.enabled,
      title: referralForm.title,
      body: referralForm.body,
      cta_text: referralForm.cta_text,
      invitee_welcome_credits: referralForm.invitee_welcome_credits,
      anti_self_check: referralForm.anti_self_check,
      anti_self_window_days: referralForm.anti_self_window_days,
    })
    referralForm.image_url = res.image_url || referralForm.image_url
    ElMessage.success('邀请裂变配置已保存')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    saving.value = false
  }
}

async function handleRegenPoster() {
  regenBusy.value = true
  try {
    const res = await regenerateReferralImage()
    referralForm.image_url = res.image_url || null
    ElMessage.success('活动海报已重新生成')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '生成失败')
  } finally {
    regenBusy.value = false
  }
}

async function loadReferralData() {
  loading.value = true
  try {
    const [ov, bd, gr] = await Promise.all([
      listReferralOverview(searchText.value.trim() || undefined),
      listReferralBindings(),
      listReferralGrants(),
    ])
    overviewItems.value = ov.items || []
    bindingItems.value = bd.items || []
    grantItems.value = gr.items || []
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载邀请数据失败')
  } finally {
    loading.value = false
  }
}

function handleTabChange() {
  if (activeTab.value === 'checkin') loadAccountSettings()
  else if (activeTab.value === 'referral-cfg') loadReferralConfig()
  else loadReferralData()
}

onMounted(loadAccountSettings)
</script>

<template>
  <div class="page-stack" v-loading="loading">
    <el-tabs v-model="activeTab" @tab-change="handleTabChange">
      <el-tab-pane label="每日签到与会话设置" name="checkin">
        <div class="surface-card">
          <div class="section-header">
            <div class="section-title">账户与签到规则</div>
          </div>
          <div class="section-body" style="max-width: 520px">
            <el-form label-position="left" label-width="150px">
              <el-form-item label="开启每日签到">
                <el-switch v-model="accountForm.checkInEnabled" />
              </el-form-item>
              <el-form-item label="签到奖励积分">
                <el-input-number v-model="accountForm.checkInRewardCredits" :min="1" :max="1000000" />
              </el-form-item>
              <el-form-item label="开放会员购买">
                <el-switch v-model="accountForm.membershipEnabled" />
              </el-form-item>
              <el-form-item label="会话有效期（天）">
                <el-input-number v-model="accountForm.sessionTtlDays" :min="1" :max="90" />
              </el-form-item>
              <el-form-item label="最大活跃设备数">
                <el-input-number v-model="accountForm.maxActiveSessions" :min="1" :max="50" />
              </el-form-item>
              <el-form-item>
                <el-button type="primary" :loading="saving" @click="handleSaveAccount">保存设置</el-button>
              </el-form-item>
            </el-form>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="邀请裂变配置" name="referral-cfg">
        <div class="surface-card">
          <div class="section-header">
            <div class="section-title">活动参数</div>
            <el-button :loading="regenBusy" @click="handleRegenPoster">重生成海报</el-button>
          </div>
          <div class="section-body" style="display: grid; grid-template-columns: minmax(320px, 540px) 1fr; gap: 24px">
            <el-form label-position="top">
              <el-form-item label="启用活动">
                <el-switch v-model="referralForm.enabled" />
              </el-form-item>
              <el-form-item label="活动标题">
                <el-input v-model="referralForm.title" />
              </el-form-item>
              <el-form-item label="活动文案">
                <el-input v-model="referralForm.body" type="textarea" :rows="4" />
              </el-form-item>
              <el-form-item label="按钮文案">
                <el-input v-model="referralForm.cta_text" />
              </el-form-item>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
                <el-form-item label="受邀新人欢迎积分">
                  <el-input-number v-model="referralForm.invitee_welcome_credits" :min="0" style="width: 100%" />
                </el-form-item>
                <el-form-item label="防自邀窗口（天）">
                  <el-input-number v-model="referralForm.anti_self_window_days" :min="1" style="width: 100%" />
                </el-form-item>
              </div>
              <el-form-item label="开启防自邀校验">
                <el-switch v-model="referralForm.anti_self_check" />
              </el-form-item>
              <el-button type="primary" :loading="saving" @click="handleSaveReferral">保存配置</el-button>
            </el-form>

            <div>
              <div style="font-size: 13px; font-weight: 600; margin-bottom: 10px">活动海报预览</div>
              <img
                v-if="referralForm.image_url"
                :src="referralForm.image_url"
                alt="referral poster"
                style="max-width: 100%; border-radius: 10px; border: 1px solid var(--border-subtle)"
              />
              <el-empty v-else :image-size="64" description="暂无海报" />
            </div>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="拉新数据总览" name="referral-data">
        <div class="surface-card">
          <div class="section-header">
            <div class="page-toolbar-group">
              <el-radio-group v-model="dataSubTab" size="small">
                <el-radio-button value="overview">邀请人汇总</el-radio-button>
                <el-radio-button value="bindings">绑定关系</el-radio-button>
                <el-radio-button value="grants">返佣明细</el-radio-button>
              </el-radio-group>
              <el-input v-if="dataSubTab === 'overview'" v-model="searchText" size="small" clearable placeholder="搜索邀请人" style="width: 200px" />
            </div>
            <el-button size="small" :icon="Refresh" @click="loadReferralData">刷新</el-button>
          </div>
          <div class="section-body">
            <el-table v-if="dataSubTab === 'overview'" :data="overviewItems" stripe>
              <el-table-column prop="referrer_login" label="邀请人" min-width="150" />
              <el-table-column prop="referrer_invite_code" label="邀请码" width="130" />
              <el-table-column label="已邀人数" width="110" align="right">
                <template #default="{ row }"><span class="tabular-nums">{{ formatNumber(row.invitee_count) }}</span></template>
              </el-table-column>
              <el-table-column label="累计返佣积分" width="140" align="right">
                <template #default="{ row }"><strong class="tabular-nums">{{ formatNumber(row.total_granted_credits) }}</strong></template>
              </el-table-column>
              <el-table-column label="最近返佣" width="165">
                <template #default="{ row }">{{ formatDateTime(row.last_grant_at) }}</template>
              </el-table-column>
            </el-table>

            <el-table v-else-if="dataSubTab === 'bindings'" :data="bindingItems" stripe>
              <el-table-column prop="invitee_login" label="被邀请人" min-width="150" />
              <el-table-column prop="referrer_login" label="邀请人" min-width="150" />
              <el-table-column label="累计返佣" width="120" align="right">
                <template #default="{ row }"><span class="tabular-nums">{{ formatNumber(row.invitee_grant_total) }}</span></template>
              </el-table-column>
              <el-table-column label="绑定时间" width="165">
                <template #default="{ row }">{{ formatDateTime(row.referrer_bound_at) }}</template>
              </el-table-column>
            </el-table>

            <el-table v-else :data="grantItems" stripe>
              <el-table-column prop="referrer_login" label="邀请人" min-width="140" />
              <el-table-column prop="invitee_login" label="被邀请人" min-width="140" />
              <el-table-column prop="kind" label="返佣类型" width="120" />
              <el-table-column label="返佣积分" width="110" align="right">
                <template #default="{ row }"><strong class="tabular-nums">{{ formatNumber(row.granted_credits) }}</strong></template>
              </el-table-column>
              <el-table-column label="时间" width="165">
                <template #default="{ row }">{{ formatDateTime(row.created_at) }}</template>
              </el-table-column>
            </el-table>
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>
