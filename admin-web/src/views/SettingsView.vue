<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  createSettingVersion, getPaymentChannelsStatus, getSetting, listSettings, previewAction, publishSetting,
  resetSettingDefaults, rollbackSetting, setChannelSuspension, setGlobalSuspension, settingHistory,
  testMail, testZpay, validateSetting,
  type PaymentChannelsStatus, type SettingState, type SettingVersionDto,
} from '@/api/commercial'
import { testSetting } from '@/api/phaseB'
import { useAuthStore } from '@/stores/auth'
import { formatDateTime } from '@/utils/format'

type FieldDef = { key: string; label: string; type: 'text' | 'number' | 'switch' | 'select'; options?: string[]; placeholder?: string; disabled?: boolean }

const scopes = ['site', 'auth', 'mail', 'rewards', 'billing', 'storage', 'muse', 'payment-zpay', 'content', 'runtime'] as const
const scopeLabels: Record<string, string> = {
  site: 'G01 站点与维护', auth: 'G02 注册登录与会话', mail: 'G03 发件邮箱与通知通道',
  rewards: 'G04 签到、邀请与会员', billing: 'G05 计费、配额与限流', storage: 'G06 存储与媒体',
  muse: 'G07 Muse 号池连接与告警', 'payment-zpay': 'G08 在线支付 · ZPAY', content: 'G09 门面、内容、能力与字典',
  runtime: 'G10 任务调度与运行策略',
}
const scopeNotices: Record<string, string> = {
  auth: '第三方登录（GitHub / 公众号）暂未启用，无需配置；邮箱验证码与账号密码相关开关保存并发布后立即生效。',
  storage: '本地模式写入本机磁盘并由 /assets/local/* 提供访问；切换为 TOS / R2 / 通用 S3 后填写对应端点与凭据，保存并发布立即生效。',
}
const HIDDEN_SECRET_FIELDS: Record<string, string[]> = {
  auth: ['github.secret', 'wechat.secret', 'wechat.token'],
}
const storageProviderFields: FieldDef[] = [
  { key: 'endpoint', label: '端点 Endpoint', type: 'text', placeholder: 'https://s3.example.com 或 http://127.0.0.1:9000' },
  { key: 'region', label: '区域 Region', type: 'text', placeholder: 's3 留空默认 us-east-1；R2 须为 auto' },
  { key: 'bucket', label: '存储桶 Bucket', type: 'text' },
  { key: 'publicBaseUrl', label: '公开访问前缀', type: 'text', placeholder: 's3 留空按端点与桶名推导' },
  { key: 'forcePathStyle', label: '路径风格 Path Style', type: 'switch' },
]
const fieldDefs: Record<string, FieldDef[]> = {
  site: [
    { key: 'name', label: '站点名称', type: 'text' }, { key: 'maintenance', label: '维护模式', type: 'switch' },
    { key: 'maintenanceMessage', label: '维护提示', type: 'text' }, { key: 'supportEmail', label: '客服邮箱', type: 'text' },
  ],
  auth: [
    { key: 'registrationEnabled', label: '开放注册', type: 'switch' }, { key: 'passwordRegistrationEnabled', label: '密码注册', type: 'switch' },
    { key: 'passwordLoginEnabled', label: '密码登录', type: 'switch' }, { key: 'emailLoginEnabled', label: '验证码登录', type: 'switch' },
    { key: 'passwordResetEnabled', label: '找回密码', type: 'switch' }, { key: 'welcomeCredits', label: '注册赠分', type: 'number' },
    { key: 'sessionTtlDays', label: '会话有效期（天）', type: 'number' }, { key: 'maxActiveSessions', label: '最大活跃设备数', type: 'number' },
    { key: 'emailCodeTtlSeconds', label: '验证码有效期（秒）', type: 'number' }, { key: 'emailCodeCooldownSeconds', label: '发码冷却（秒）', type: 'number' },
    { key: 'emailCodeMaxAttempts', label: '错误上限', type: 'number' }, { key: 'emailCodeHourlyLimit', label: '每小时上限', type: 'number' },
    { key: 'emailCodeDailyLimit', label: '每日上限', type: 'number' },
    { key: 'githubLoginEnabled', label: 'GitHub 登录（暂未启用）', type: 'switch', disabled: true }, { key: 'githubClientId', label: 'GitHub Client ID（暂未启用）', type: 'text', disabled: true },
    { key: 'wechatLoginEnabled', label: '公众号登录（暂未启用）', type: 'switch', disabled: true }, { key: 'wechatAppId', label: '公众号 AppID（暂未启用）', type: 'text', disabled: true },
  ],
  rewards: [
    { key: 'checkInEnabled', label: '每日签到', type: 'switch' }, { key: 'checkInCredits', label: '签到积分', type: 'number' },
    { key: 'checkInTimezone', label: '签到时区', type: 'text' },
    { key: 'membershipEnabled', label: '开放会员购买', type: 'switch' }, { key: 'membershipShowPlans', label: '展示可售套餐', type: 'switch' },
    { key: 'referralEnabled', label: '邀请活动开关', type: 'switch' }, { key: 'referralStartAt', label: '开始时间（ISO）', type: 'text' },
    { key: 'referralEndAt', label: '结束时间（ISO）', type: 'text' }, { key: 'referralTitle', label: '活动标题', type: 'text' },
    { key: 'referralBody', label: '活动正文', type: 'text' }, { key: 'referralCtaText', label: '按钮文案', type: 'text' },
    { key: 'referralPosterUrl', label: '海报地址', type: 'text' },
    { key: 'referralAntiSelfCheck', label: '反自邀校验', type: 'switch' }, { key: 'referralAntiSelfWindowDays', label: '反自邀窗口（天）', type: 'number' },
    { key: 'inviteeExtraCredits', label: '被邀额外奖励', type: 'number' }, { key: 'referrerRewardCredits', label: '邀请人奖励', type: 'number' },
    { key: 'referralDailyLimitPerUser', label: '邀请人每日上限', type: 'number' }, { key: 'referralTotalLimitPerUser', label: '邀请人累计上限', type: 'number' },
    { key: 'referralBudgetCredits', label: '全活动预算（积分）', type: 'number' }, { key: 'referralAnomalyFreeze', label: '异常冻结', type: 'switch' },
  ],
  billing: [
    { key: 'creditsPerCny', label: '每元积分', type: 'number' }, { key: 'chatReservationCredits', label: '对话冻结积分', type: 'number' },
    { key: 'quoteTtlSeconds', label: '锁价有效期（秒）', type: 'number' }, { key: 'autoCompensate', label: '自动失败补偿', type: 'switch' },
    { key: 'chatEnabled', label: '开放对话', type: 'switch' }, { key: 'imageEnabled', label: '开放图片', type: 'switch' },
    { key: 'videoEnabled', label: '开放视频', type: 'switch' }, { key: 'visionEnabled', label: '开放图像理解', type: 'switch' },
    { key: 'workflowEnabled', label: '开放工作流', type: 'switch' }, { key: 'freeBudgetCredits', label: '免费预算积分', type: 'number' },
    { key: 'userPerMinute', label: '用户每分钟请求', type: 'number' }, { key: 'modelPerMinute', label: '模型每分钟请求', type: 'number' },
    { key: 'dailyTaskLimit', label: '每日任务量', type: 'number' }, { key: 'maxConcurrentTasks', label: '最大并发', type: 'number' },
    { key: 'queueLimit', label: '排队上限', type: 'number' }, { key: 'maxWaitSeconds', label: '最长等待（秒）', type: 'number' },
    { key: 'maxRetries', label: '重试上限', type: 'number' }, { key: 'autoCompensationDailyCapCredits', label: '每日补偿上限', type: 'number' },
  ],
  muse: [
    { key: 'baseUrl', label: '网关地址', type: 'text' }, { key: 'requestTimeoutSeconds', label: '请求超时（秒）', type: 'number' },
    { key: 'browserTimeoutSeconds', label: '浏览器操作超时（秒）', type: 'number' }, { key: 'batchTimeoutSeconds', label: '批量保活超时（秒）', type: 'number' },
    { key: 'modelCacheSeconds', label: '目录缓存（秒）', type: 'number' }, { key: 'queueSeconds', label: '排队时限（秒）', type: 'number' },
    { key: 'probeIntervalSeconds', label: '探活周期（秒）', type: 'number' }, { key: 'failureThreshold', label: '连续失败阈值', type: 'number' },
    { key: 'recoveryThreshold', label: '恢复成功次数', type: 'number' }, { key: 'minAvailableAccounts', label: '最低可用号数', type: 'number' },
    { key: 'failureRateWindowSeconds', label: '失败率窗口（秒）', type: 'number' }, { key: 'minSamples', label: '最低样本', type: 'number' },
    { key: 'failureRateThresholdPercent', label: '失败率阈值（%）', type: 'number' }, { key: 'p95ThresholdMs', label: 'P95 阈值（ms）', type: 'number' },
    { key: 'quietWindowSeconds', label: '告警静默（秒）', type: 'number' }, { key: 'dailyProbeBudget', label: '日探测预算', type: 'number' },
  ],
  'payment-zpay': [
    { key: 'enabled', label: '渠道总开关', type: 'switch' }, { key: 'gatewayBaseUrl', label: '网关地址', type: 'text' },
    { key: 'pid', label: '商户号 pid', type: 'text' }, { key: 'payMode', label: '受理模式', type: 'select', options: ['mapi', 'submit'] },
    { key: 'alipayEnabled', label: '支付宝', type: 'switch' }, { key: 'alipayCid', label: '支付宝 cid', type: 'text' },
    { key: 'wxpayEnabled', label: '微信支付', type: 'switch' }, { key: 'wxpayCid', label: '微信 cid', type: 'text' },
    { key: 'notifyUrl', label: '异步通知地址', type: 'text' }, { key: 'returnUrl', label: '同步回跳地址', type: 'text' },
    { key: 'minAmountFen', label: '单笔最小（分）', type: 'number' }, { key: 'maxAmountFen', label: '单笔最大（分）', type: 'number' },
    { key: 'dailyLimitFen', label: '日限额（分）', type: 'number' }, { key: 'orderTimeoutMinutes', label: '订单超时（分钟）', type: 'number' },
  ],
  storage: [
    { key: 'provider', label: '存储类型', type: 'select', options: ['local', 'tos', 'r2', 's3'] },
  ],
  content: [
    { key: 'interactionWeight', label: '互动权重', type: 'number' }, { key: 'freshnessWeight', label: '新鲜度权重', type: 'number' },
    { key: 'halfLifeDays', label: '半衰期（天）', type: 'number' }, { key: 'skillPurchaseWeight', label: '技能购买权重', type: 'number' },
    { key: 'skillFreshnessWeight', label: '技能新鲜度权重', type: 'number' }, { key: 'skillHalfLifeDays', label: '技能半衰期（天）', type: 'number' },
    { key: 'commentsEnabled', label: '开放评论', type: 'switch' }, { key: 'publishDailyLimit', label: '每日发布上限', type: 'number' },
    { key: 'reportThreshold', label: '举报阈值', type: 'number' }, { key: 'workPublicPolicy', label: '作品公开策略', type: 'select', options: ['review', 'open'] },
    { key: 'templateRecommendRule', label: '模板推荐规则', type: 'text' }, { key: 'skillSaleEnabled', label: '开放技能售卖', type: 'switch' },
    { key: 'homeChatDirectEnabled', label: '首页轻量直连对话', type: 'switch' },
    { key: 'imageUnderstandingModelKey', label: '图像理解模型', type: 'text' }, { key: 'builtinCapabilitiesEnabled', label: '内置能力', type: 'switch' },
  ],
  runtime: [
    { key: 'promptEvolutionCron', label: '提示词演进 Cron', type: 'text' }, { key: 'promptEvolutionTimezone', label: '提示词演进时区', type: 'text' },
    { key: 'promptEvolutionSinceHours', label: '回看小时', type: 'number' }, { key: 'promptEvolutionMinSamples', label: '最少样本', type: 'number' },
    { key: 'promptEvolutionDryRun', label: '默认试跑', type: 'switch' }, { key: 'promptEvolutionConcurrency', label: '演进并发', type: 'number' },
    { key: 'workflowNodeConcurrency', label: '工作流节点并发', type: 'number' }, { key: 'workflowItemConcurrencyLimit', label: '单项并发上限', type: 'number' },
    { key: 'asyncAgentContinuationConcurrency', label: '续跑并发', type: 'number' },
    { key: 'agentsBridgeTimeoutMs', label: '桥接超时（ms）', type: 'number' }, { key: 'agentsRemoteToolTimeoutMs', label: '远端工具超时（ms）', type: 'number' },
    { key: 'videoSyncWaitTimeoutMs', label: '视频等待（ms）', type: 'number' }, { key: 'videoSyncPollIntervalMs', label: '视频轮询（ms）', type: 'number' },
    { key: 'videoRunRecovery', label: '视频恢复开关', type: 'switch' }, { key: 'inprocessMediaRecoveryEveryMs', label: '媒体巡检周期（ms）', type: 'number' },
    { key: 'taskCreditFinalizerLimit', label: '结算器批量', type: 'number' }, { key: 'mediaProbeTimeoutMs', label: '媒体探测超时（ms）', type: 'number' },
    { key: 'videoReferenceMaxBytes', label: '参考视频上限（字节）', type: 'number' },
  ],
}
const channelLabels: Record<string, string> = { aliyun: '阿里云 DirectMail', smtp: '标准 SMTP', resend: 'Resend HTTP' }
const mailChannelFields: Record<string, FieldDef[]> = {
  aliyun: [
    { key: 'enabled', label: '启用', type: 'switch' }, { key: 'from', label: '发件地址', type: 'text' },
    { key: 'alias', label: '发件名称', type: 'text' }, { key: 'region', label: '区域', type: 'select', options: ['cn-hangzhou', 'ap-southeast-1'] },
  ],
  smtp: [
    { key: 'enabled', label: '启用', type: 'switch' }, { key: 'from', label: '发件地址', type: 'text' },
    { key: 'alias', label: '发件名称', type: 'text' }, { key: 'host', label: 'SMTP 主机', type: 'text' },
    { key: 'port', label: '端口', type: 'number' }, { key: 'secure', label: '隐式 TLS', type: 'switch' },
    { key: 'user', label: '账号', type: 'text' },
  ],
  resend: [
    { key: 'enabled', label: '启用', type: 'switch' }, { key: 'from', label: '发件地址', type: 'text' },
    { key: 'alias', label: '发件名称', type: 'text' },
  ],
}
const secretLabels: Record<string, Record<string, string>> = {
  mail: { 'resend.apiKey': 'Resend API Key', 'smtp.password': 'SMTP 授权码', 'aliyun.accessKeyId': '阿里云 AccessKey ID', 'aliyun.accessKeySecret': '阿里云 AccessKey Secret' },
  auth: { 'github.secret': 'GitHub Secret', 'wechat.secret': '公众号 Secret', 'wechat.token': '公众号 Token' },
  storage: {
    'tos.accessKeyId': 'TOS AccessKey ID', 'tos.secretAccessKey': 'TOS Secret', 'tos.sessionToken': 'TOS 临时令牌',
    'r2.accessKeyId': 'R2 AccessKey ID', 'r2.secretAccessKey': 'R2 Secret', 'r2.sessionToken': 'R2 临时令牌',
    's3.accessKeyId': 'S3 AccessKey ID', 's3.secretAccessKey': 'S3 Secret', 's3.sessionToken': 'S3 临时令牌',
  },
  muse: { apiKey: '模型鉴权密钥', adminKey: '管理鉴权密钥' },
  'payment-zpay': { key: '商户签名密钥 KEY' },
}

const auth = useAuthStore()
const loading = ref(false)
const saving = ref(false)
const currentScope = ref<string>('payment-zpay')
const states = ref<Record<string, SettingState>>({})
const form = reactive<Record<string, any>>({})
const secretInputs = reactive<Record<string, string>>({})
const draftVersion = ref<number | null>(null)
const history = ref<SettingVersionDto[]>([])
const historyVisible = ref(false)
const paymentStatus = ref<PaymentChannelsStatus | null>(null)
const lastMailTest = ref<{ channel: string; status: string; testId: string } | null>(null)
const lastZpayTest = ref<{ status: string; testId: string; version: number } | null>(null)
const lastScopeTest = ref<{ scope: string; status: string; stage: string } | null>(null)
const knownOrderId = ref('')

const currentState = computed(() => states.value[currentScope.value])
const currentSecrets = computed(() => {
  const scope = currentScope.value
  const labels = secretLabels[scope] || {}
  const hidden = new Set(HIDDEN_SECRET_FIELDS[scope] || [])
  const storageProvider = scope === 'storage' ? String(form.provider || 'local') : ''
  return Object.keys(labels)
    .filter((field) => !hidden.has(field))
    .filter((field) => scope !== 'storage' || field.startsWith(`${storageProvider}.`))
    .map((field) => ({
      field, label: labels[field], state: currentState.value?.secrets?.[field],
    }))
})

const storageProvider = computed(() => String(form.provider || 'local'))
const storageSection = computed<Record<string, any>>(() => (form[storageProvider.value] as Record<string, any>) || {})

function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T }

function normalizeStorageForm() {
  const provider = String(form.provider || 'local')
  form.provider = provider
  if (provider === 'local') return
  const defaultsByProvider: Record<string, Record<string, any>> = {
    tos: { endpoint: '', region: '', bucket: '', publicBaseUrl: '', forcePathStyle: false },
    r2: { endpoint: '', region: 'auto', bucket: '', publicBaseUrl: '', forcePathStyle: false },
    s3: { endpoint: '', region: '', bucket: '', publicBaseUrl: '', forcePathStyle: true },
  }
  const current = form[provider] && typeof form[provider] === 'object' ? form[provider] : {}
  const merged = { ...(defaultsByProvider[provider] || defaultsByProvider.s3), ...current }
  if (provider === 'r2' && !merged.region) merged.region = 'auto'
  if (typeof merged.forcePathStyle !== 'boolean') merged.forcePathStyle = provider === 's3'
  form[provider] = merged
}

function fillForm(values: Record<string, unknown>) {
  for (const key of Object.keys(form)) delete form[key]
  Object.assign(form, clone(values))
  if (typeof form.provider === 'string') normalizeStorageForm()
  for (const key of Object.keys(secretInputs)) delete secretInputs[key]
}
function restoreForm(state: SettingState) {
  fillForm(state.values || {})
  draftVersion.value = null
  lastMailTest.value = null
  lastZpayTest.value = null
}

async function loadStatus() {
  try { paymentStatus.value = await getPaymentChannelsStatus() } catch { paymentStatus.value = null }
}

async function loadSettings() {
  loading.value = true
  try {
    const res = await listSettings()
    const map: Record<string, SettingState> = {}
    for (const item of res.items || []) map[item.scope] = item
    states.value = map
    const existing = map[currentScope.value]
    if (existing) restoreForm(existing)
    await loadStatus()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载系统设置失败')
  } finally {
    loading.value = false
  }
}

async function selectScope(scope: string) {
  currentScope.value = scope
  const cached = states.value[scope]
  if (cached) restoreForm(cached)
  else {
    fillForm({})
    draftVersion.value = null
  }
  historyVisible.value = false
  history.value = []
}

function buildSecretOps(): Record<string, { op: 'replace'; value: string }> | undefined {
  const ops: Record<string, { op: 'replace'; value: string }> = {}
  for (const [field, value] of Object.entries(secretInputs)) {
    if (typeof value === 'string' && value.trim()) ops[field] = { op: 'replace', value }
  }
  return Object.keys(ops).length ? ops : undefined
}

function payloadPatch(): Record<string, unknown> {
  return clone(form)
}

async function validateForm() {
  if (!currentState.value) return
  saving.value = true
  try {
    const res = await validateSetting(currentScope.value, currentState.value.revision, payloadPatch(), buildSecretOps())
    ElMessage.success(res.changedFields.length ? `校验通过：${res.changedFields.join('、')}` : '校验通过')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '校验失败')
  } finally { saving.value = false }
}

async function saveDraft() {
  if (!currentState.value) return
  saving.value = true
  try {
    const res = await createSettingVersion(currentScope.value, currentState.value.revision, payloadPatch(), buildSecretOps())
    draftVersion.value = res.version
    for (const key of Object.keys(secretInputs)) delete secretInputs[key]
    ElMessage.success(`已保存草稿 v${res.version}`)
    await refreshCurrentSecrets()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存草稿失败')
  } finally { saving.value = false }
}

async function refreshCurrentSecrets() {
  try {
    const latest = await getSetting(currentScope.value)
    states.value = { ...states.value, [currentScope.value]: latest }
  } catch { /* ignore */ }
}

async function publishDraft() {
  if (!currentState.value) return
  if (!draftVersion.value) return ElMessage.warning('请先保存草稿')
  const scope = currentScope.value
  const version = draftVersion.value
  const hasVerifiedZpay = scope === 'payment-zpay' && lastZpayTest.value?.status === 'VERIFIED' && lastZpayTest.value.version === version
  try {
    const reason = await ElMessageBox.prompt(`确认发布 ${scopeLabels[scope] || scope} 版本 v${version}？`, '发布配置', {
      inputPlaceholder: '发布原因', confirmButtonText: '确认发布',
      inputValidator: (value) => Boolean(value && value.trim()) || '请填写发布原因',
    }).then(res => res.value)
    if (!reason) return
    const preview = await previewAction('settings.publish', scope, currentState.value.revision, { version })
    await publishSetting(scope, {
      version, ...(hasVerifiedZpay && lastZpayTest.value ? { testId: lastZpayTest.value.testId } : {}),
      previewId: preview.previewId, expectedRevision: currentState.value.revision, reason,
    })
    ElMessage.success('配置已发布并立即生效')
    draftVersion.value = null
    await loadSettings()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err instanceof Error ? err.message : '发布失败')
  }
}

async function openHistory() {
  try {
    const res = await settingHistory(currentScope.value)
    history.value = res.items || []
    historyVisible.value = !historyVisible.value
  } catch (err) { ElMessage.error(err instanceof Error ? err.message : '加载历史失败') }
}

async function rollbackTo(version: SettingVersionDto) {
  if (!currentState.value) return
  try {
    await ElMessageBox.confirm(`确认以历史版本 v${version.version} 生成新的草稿？`, '回滚配置', { type: 'warning' })
    const res = await rollbackSetting(currentScope.value, currentState.value.revision, version.version)
    draftVersion.value = res.version
    fillForm(version.values || {})
    ElMessage.success(`已生成回滚草稿 v${res.version}`)
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err instanceof Error ? err.message : '回滚失败')
  }
}

async function resetDefaults() {
  if (!currentState.value) return
  try {
    await ElMessageBox.confirm('确认按安全默认值生成新草稿？', '恢复默认', { type: 'warning' })
    const res = await resetSettingDefaults(currentScope.value, currentState.value.revision)
    draftVersion.value = res.version
    const resHistory = await settingHistory(currentScope.value)
    history.value = resHistory.items || []
    const created = history.value.find(v => v.version === res.version)
    if (created) fillForm(created.values || {})
    ElMessage.success(`已生成默认草稿 v${res.version}`)
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err instanceof Error ? err.message : '恢复默认失败')
  }
}

async function runMailTest(channel: string) {
  if (!draftVersion.value) return ElMessage.warning('请先保存草稿')
  if (!auth.user?.sub) return ElMessage.warning('缺少管理员身份')
  saving.value = true
  try {
    const res = await testMail(draftVersion.value, channel, 'test', auth.user.sub)
    lastMailTest.value = { channel, status: res.status, testId: res.testId }
    ElMessage[res.status === 'ACCEPTED' ? 'success' : 'warning'](`试发结果：${res.status} · ${res.latencyMs}ms`)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '试发失败')
  } finally { saving.value = false }
}

async function runScopeTest(kind: string) {
  if (!draftVersion.value) return ElMessage.warning('请先保存草稿')
  saving.value = true
  try {
    const res = await testSetting(currentScope.value, { version: draftVersion.value, kind })
    lastScopeTest.value = { scope: currentScope.value, status: String(res.status || ''), stage: String(res.stage || '') }
    ElMessage[res.status === 'CONNECTED' || res.status === 'CONFIGURED' ? 'success' : 'warning'](`测试结果：${res.status} · ${res.stage}`)
  } catch (err) { ElMessage.error(err instanceof Error ? err.message : '测试失败') }
  finally { saving.value = false }
}
async function runZpayTest() {
  if (!draftVersion.value) return ElMessage.warning('请先保存草稿')
  saving.value = true
  try {
    const res = await testZpay(draftVersion.value, knownOrderId.value.trim() || undefined)
    lastZpayTest.value = { status: res.status, testId: res.testId, version: draftVersion.value }
    ElMessage[res.status === 'VERIFIED' ? 'success' : 'warning'](`连通性结果：${res.status}`)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '连通性测试失败')
  } finally { saving.value = false }
}

function movePriority(index: number, delta: number) {
  const list = Array.isArray(form.priority) ? [...form.priority] : []
  const target = index + delta
  if (target < 0 || target >= list.length) return
  const [item] = list.splice(index, 1)
  list.splice(target, 0, item)
  form.priority = list
}

async function suspendFlow(scope: 'global' | 'channel', action: 'suspend' | 'resume') {
  if (!paymentStatus.value) return loadStatus()
  const suspended = action === 'suspend'
  const objectId = scope === 'global' ? 'payment-global-stop' : 'payment-zpay-stop'
  const revision = scope === 'global' ? paymentStatus.value.revision : paymentStatus.value.channelRevision
  try {
    const reason = await ElMessageBox.prompt(
      action === 'suspend' ? '立即停止所有新收款？已展示的旧二维码仍可能付款，查单与退款继续处理。' : '确认解除停收位并恢复收款？',
      action === 'suspend' ? '紧急停收' : '恢复收款',
      { inputPlaceholder: '操作原因', confirmButtonText: action === 'suspend' ? '立即停止收款' : '确认恢复', inputValidator: (v) => Boolean(v && v.trim()) || '请填写操作原因' },
    ).then(r => r.value)
    if (!reason) return
    const preview = await previewAction('payment.suspend', objectId, revision, { suspended })
    const confirmation = { previewId: preview.previewId, expectedRevision: revision, reason }
    if (scope === 'global') await setGlobalSuspension(suspended, confirmation)
    else await setChannelSuspension(action, confirmation)
    ElMessage.success(action === 'suspend' ? '已停收' : '已解除停收位')
    await loadStatus()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err instanceof Error ? err.message : '操作失败')
  }
}

watch(() => form.provider, (provider, previous) => {
  if (currentScope.value === 'storage' && typeof provider === 'string' && provider !== previous) normalizeStorageForm()
})

onMounted(loadSettings)
</script>

<template>
  <div class="page-stack" v-loading="loading">
    <div class="surface-card">
      <div class="section-header pay-status-header">
        <div class="section-title pay-status-title">收付款状态</div>
        <div class="page-toolbar-group pay-status-actions">
          <el-tag v-if="paymentStatus?.effectiveEnabled" type="success" size="small">有效开收</el-tag>
          <el-tag v-else type="warning" size="small">未开收</el-tag>
          <el-tag v-for="reason in paymentStatus?.blockingReasons || []" :key="reason" type="info" size="small">{{ reason }}</el-tag>
          <el-button size="small" type="danger" plain @click="suspendFlow('global', 'suspend')">紧急停收</el-button>
          <el-button size="small" type="warning" plain @click="suspendFlow('channel', 'suspend')">停止 ZPAY 收款</el-button>
          <el-button size="small" type="success" plain @click="suspendFlow('channel', 'resume')">解除 ZPAY 停收</el-button>
        </div>
      </div>
    </div>

    <div class="settings-layout">
      <div class="surface-card settings-nav">
        <button v-for="scope in scopes" :key="scope" type="button" class="settings-nav__item" :class="{ 'is-active': currentScope === scope }" @click="selectScope(scope)">
          <span>{{ scopeLabels[scope] || scope }}</span>
          <span class="kpi-card__meta">{{ states[scope]?.version ? `v${states[scope].version}` : '默认' }}</span>
        </button>
      </div>

      <div class="surface-card settings-main">
        <div class="section-header">
          <div class="section-title">
            {{ scopeLabels[currentScope] || currentScope }}
            <el-tag size="small" type="info">{{ currentState?.source || 'DEFAULT' }}</el-tag>
            <el-tag v-if="draftVersion" size="small" type="warning">草稿 v{{ draftVersion }}</el-tag>
          </div>
          <div class="page-toolbar-group">
            <el-button size="small" @click="validateForm">校验</el-button>
            <el-button size="small" type="primary" :loading="saving" @click="saveDraft">保存草稿</el-button>
            <el-button size="small" type="success" :disabled="!draftVersion" @click="publishDraft">发布</el-button>
            <el-button v-if="currentScope === 'storage'" size="small" @click="runScopeTest('STORAGE')">测试连接</el-button>
            <el-button v-else-if="currentScope === 'muse'" size="small" @click="runScopeTest('CONNECTION')">通道测试</el-button>
            <el-button size="small" @click="openHistory">历史</el-button>
            <el-button size="small" @click="resetDefaults">恢复默认</el-button>
            <el-button size="small" :icon="Refresh" @click="loadSettings" />
          </div>
        </div>

        <div class="section-body page-stack">
          <el-alert type="success" :closable="false" show-icon title="配置保存并发布后立即生效，无需重启服务" />
          <el-alert v-if="scopeNotices[currentScope]" type="info" :closable="false" show-icon :title="scopeNotices[currentScope]" />
          <template v-if="currentScope === 'mail'">
            <div class="page-toolbar-group">
              <div v-for="(channel, idx) in (form.priority || [])" :key="channel" class="priority-chip">
                <span>{{ idx + 1 }}. {{ channelLabels[channel] || channel }}</span>
                <el-button size="small" link :disabled="idx === 0" @click="movePriority(idx, -1)">↑</el-button>
                <el-button size="small" link :disabled="idx === (form.priority || []).length - 1" @click="movePriority(idx, 1)">↓</el-button>
              </div>
            </div>
            <el-card v-for="channel in ['aliyun', 'smtp', 'resend']" :key="channel" shadow="never">
              <template #header>
                <div class="page-toolbar">
                  <span class="section-title">{{ channelLabels[channel] }}</span>
                  <el-button size="small" :loading="saving" @click="runMailTest(channel)">发送测试邮件</el-button>
                </div>
              </template>
              <el-form label-width="110px">
                <el-form-item v-for="field in mailChannelFields[channel]" :key="field.key" :label="field.label">
                  <el-switch v-if="field.type === 'switch'" v-model="form[channel][field.key]" />
                  <el-select v-else-if="field.type === 'select'" v-model="form[channel][field.key]">
                    <el-option v-for="opt in field.options" :key="opt" :label="opt" :value="opt" />
                  </el-select>
                  <el-input-number v-else-if="field.type === 'number'" v-model="form[channel][field.key]" />
                  <el-input v-else v-model="form[channel][field.key]" />
                </el-form-item>
                <template v-for="(label, field) in secretLabels.mail" :key="field">
                  <el-form-item v-if="field.startsWith(`${channel}.`)" :label="label">
                    <el-input v-model="secretInputs[field]" type="password" show-password :placeholder="currentState?.secrets?.[field]?.configured ? `已配置 ${currentState?.secrets?.[field]?.mask || ''}` : '未配置'" />
                  </el-form-item>
                </template>
              </el-form>
            </el-card>
            <div v-if="lastMailTest" class="page-toolbar-group">
              <el-tag size="small" :type="lastMailTest.status === 'ACCEPTED' ? 'success' : 'warning'">{{ channelLabels[lastMailTest.channel] }} · {{ lastMailTest.status }}</el-tag>
            </div>
          </template>

          <template v-else>
            <el-form label-width="130px" class="settings-form">
              <el-form-item v-for="field in fieldDefs[currentScope] || []" :key="field.key" :label="field.label">
                <el-switch v-if="field.type === 'switch'" v-model="form[field.key]" :disabled="field.disabled" />
                <el-select v-else-if="field.type === 'select'" v-model="form[field.key]" :disabled="field.disabled">
                  <el-option v-for="opt in field.options || []" :key="opt" :label="opt" :value="opt" />
                </el-select>
                <el-input-number v-else-if="field.type === 'number'" v-model="form[field.key]" :controls="true" :disabled="field.disabled" />
                <el-input v-else v-model="form[field.key]" :placeholder="field.placeholder" :disabled="field.disabled" />
              </el-form-item>
              <template v-if="currentScope === 'storage'">
                <el-form-item v-if="storageProvider === 'local'" label="本地公开前缀">
                  <el-input v-model="form.localPublicBaseUrl" placeholder="http://127.0.0.1:8788/assets/local" />
                </el-form-item>
                <template v-else>
                  <el-form-item v-for="field in storageProviderFields" :key="field.key" :label="field.label">
                    <el-switch v-if="field.type === 'switch'" v-model="storageSection[field.key]" />
                    <el-input v-else v-model="storageSection[field.key]" :placeholder="field.placeholder" />
                  </el-form-item>
                </template>
              </template>
              <el-form-item v-for="item in currentSecrets" :key="item.field" :label="item.label">
                <el-input v-model="secretInputs[item.field]" type="password" show-password :placeholder="item.state?.configured ? `已配置 ${item.state.mask || ''}` : '未配置（留空保持原值）'" />
              </el-form-item>
            </el-form>
            <div v-if="currentScope === 'payment-zpay'" class="surface-card">
              <div class="section-header">
                <div class="section-title">渠道连通性</div>
                <div class="page-toolbar-group">
                  <el-input v-model="knownOrderId" size="small" placeholder="已知本地交易/订单 ID（可选）" style="width: 230px" />
                  <el-button size="small" :loading="saving" @click="runZpayTest">测试连通性</el-button>
                </div>
              </div>
              <div class="section-body page-toolbar-group">
                <el-tag v-if="lastZpayTest" size="small" :type="lastZpayTest.status === 'VERIFIED' ? 'success' : 'warning'">{{ lastZpayTest.status }} · v{{ lastZpayTest.version }}</el-tag>
                <el-button v-if="paymentStatus" size="small" type="warning" plain @click="suspendFlow('channel', 'suspend')">停止 ZPAY 收款</el-button>
                <el-button v-if="paymentStatus" size="small" type="success" plain @click="suspendFlow('channel', 'resume')">解除 ZPAY 停收</el-button>
              </div>
            </div>
          </template>

          <div v-if="historyVisible" class="surface-card">
            <div class="section-header"><div class="section-title">历史版本</div></div>
            <el-table :data="history" size="small" stripe>
              <el-table-column prop="version" label="版本" width="80" />
              <el-table-column prop="status" label="状态" width="110" />
              <el-table-column label="创建/发布时间" width="180"><template #default="{ row }">{{ formatDateTime(row.publishedAt || row.createdAt || '') }}</template></el-table-column>
              <el-table-column label="操作" width="100"><template #default="{ row }"><el-button link size="small" type="primary" @click="rollbackTo(row)">回滚</el-button></template></el-table-column>
            </el-table>
          </div>
          <div v-if="lastScopeTest" class="kpi-card__meta">
            最近测试：{{ lastScopeTest.scope }} · {{ lastScopeTest.status }} · {{ lastScopeTest.stage }}
          </div>
          <div v-if="currentState?.observedVersions" class="kpi-card__meta">
            观察版本：{{ currentState.observedVersions.database ?? '—' }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.settings-layout {
  display: grid;
  grid-template-columns: 210px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.settings-nav {
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  position: sticky;
  top: 0;
}
.settings-nav__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border: none;
  background: transparent;
  border-radius: 8px;
  padding: 9px 10px;
  font-size: 13px;
  color: var(--text-secondary);
  cursor: pointer;
  text-align: left;
}
.settings-nav__item:hover { background: #f1f5f9; }
.settings-nav__item.is-active { background: #eff6ff; color: #1d4ed8; font-weight: 600; }
.settings-form { max-width: 720px; }
.pay-status-title { white-space: nowrap; flex-shrink: 0; }
.pay-status-actions { flex-wrap: wrap; justify-content: flex-end; min-width: 0; }
.priority-chip { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--border-subtle); border-radius: 8px; padding: 4px 8px; font-size: 12px; }
</style>
