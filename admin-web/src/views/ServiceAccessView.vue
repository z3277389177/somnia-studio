<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CopyDocument, Key, Refresh } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import { getMuseApiKey, rotateMuseApiKey, type MuseApiKeyInfo } from '@/api/musePool'
import {
  buildGatewayEndpoints,
  buildRotateOutcome,
  buildRotateSyncSteps,
  describeKeyAccessError,
  resolveGatewayOrigin,
  type AccessEndpoint,
  type KeyAccessErrorView,
  type RotateOutcome,
} from '@/utils/serviceAccess'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const loading = ref(false)
const loadError = ref<KeyAccessErrorView | null>(null)
const keyInfo = ref<MuseApiKeyInfo | null>(null)
const loadedAt = ref<string>('')

const rotating = ref(false)
const rotateOutcome = ref<RotateOutcome | null>(null)
const rotateError = ref<KeyAccessErrorView | null>(null)

const gatewayEndpoints = computed<AccessEndpoint[]>(() =>
  buildGatewayEndpoints(resolveGatewayOrigin(import.meta.env.VITE_API_BASE || '/api', window.location.origin)),
)

const keyConfigured = computed(() => Boolean(keyInfo.value?.api_key_masked))

const rotateSteps = computed<ReturnType<typeof buildRotateSyncSteps>>(() =>
  rotateOutcome.value ? buildRotateSyncSteps(rotateOutcome.value.type === 'completed') : [],
)

async function copyText(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success(`${label} 已复制`)
  } catch {
    ElMessage.warning('复制失败，请手动选择复制')
  }
}

function gotoLogin() {
  // 先清本地会话态：否则 login 页 guard 判定 isAdmin 会把跳转弹回 dashboard。
  auth.user = null
  router.push({ path: '/login', query: { redirect: route.fullPath } })
}

async function loadKeyInfo() {
  loading.value = true
  loadError.value = null
  try {
    keyInfo.value = await getMuseApiKey()
    loadedAt.value = new Date().toLocaleTimeString('zh-CN', { hour12: false })
  } catch (err) {
    const view = describeKeyAccessError(err)
    loadError.value = view
    if (view.kind === 'auth') gotoLogin()
  } finally {
    loading.value = false
  }
}

async function handleRotate() {
  try {
    await ElMessageBox.confirm(
      'rotate 非幂等：每次调用都会向上游发起一次真实轮换请求。当前部署形态（.env + Docker）下上游将返回运维指引；仅非（env+Docker）形态会实际生成新 Key。确认继续？',
      '轮换生成 Key',
      { type: 'warning', confirmButtonText: '发起轮换', cancelButtonText: '取消' },
    )
  } catch {
    return
  }

  rotating.value = true
  rotateOutcome.value = null
  rotateError.value = null
  try {
    const res = await rotateMuseApiKey()
    rotateOutcome.value = buildRotateOutcome(res, null)
    await loadKeyInfo()
  } catch (err) {
    const outcome = buildRotateOutcome(null, err)
    if (outcome) {
      // 409（当前部署常态）：渲染 message + 六容器重建步骤卡，不重试、无「一键成功」语义（契约 §5.3.6）。
      rotateOutcome.value = outcome
      await loadKeyInfo().catch(() => {})
    } else {
      const view = describeKeyAccessError(err)
      if (view.kind === 'auth') {
        gotoLogin()
        return
      }
      rotateError.value = view
    }
  } finally {
    rotating.value = false
  }
}

onMounted(loadKeyInfo)
</script>

<template>
  <div class="page-stack" v-loading="loading">
    <!-- 顶部操作栏 -->
    <div class="page-toolbar">
      <div class="page-toolbar-group">
        <el-tag v-if="loadError" type="warning" effect="plain">生成 Key 状态未知</el-tag>
        <el-tag v-else-if="keyConfigured" type="success" effect="plain">生成 Key 已配置</el-tag>
        <el-tag v-else type="warning" effect="plain">生成 Key 未配置</el-tag>
        <el-tag v-if="loadedAt" type="info" effect="plain">更新于 {{ loadedAt }}</el-tag>
      </div>
      <el-button :icon="Refresh" @click="loadKeyInfo">刷新</el-button>
    </div>

    <!-- 加载错误（含管理凭证失效专项提示，契约 §四.C） -->
    <el-alert v-if="loadError" :title="loadError.title" type="error" show-icon :closable="false">
      <template v-if="loadError.hint" #default>
        <div>{{ loadError.hint }}</div>
      </template>
    </el-alert>

    <!-- 接入信息 -->
    <div class="surface-card">
      <div class="section-header">
        <div class="section-title">
          <el-icon :size="16"><Key /></el-icon>
          生成 Key 接入信息
        </div>
        <span class="section-hint">调用方接入以 hono 网关地址为准</span>
      </div>
      <div class="section-body" v-if="keyInfo">
        <div class="info-row">
          <div class="info-row__label">当前生成 Key（掩码）</div>
          <div class="info-row__value">
            <span class="mono-text masked-key" :class="{ 'is-empty': !keyConfigured }">
              {{ keyInfo.api_key_masked || '（未配置）' }}
            </span>
            <el-tag size="small" :type="keyConfigured ? 'success' : 'warning'">
              {{ keyConfigured ? '已配置' : '未配置' }}
            </el-tag>
          </div>
          <div class="info-row__note">仅展示掩码形态；完整 Key 只存在于部署 .env，管理面不下发原文（契约 §三）</div>
        </div>

        <el-divider content-position="left">接入地址（hono 网关 /v1）</el-divider>
        <div class="endpoint-list">
          <div v-for="ep in gatewayEndpoints" :key="ep.path" class="endpoint-row">
            <el-tag size="small" effect="plain" class="endpoint-row__label">{{ ep.label }}</el-tag>
            <span class="mono-text endpoint-row__url">{{ ep.url }}</span>
            <el-button
              size="small"
              link
              type="primary"
              :icon="CopyDocument"
              @click="copyText(ep.url, ep.label + ' 地址')"
            >
              复制
            </el-button>
          </div>
        </div>

        <el-divider content-position="left">
          <span class="upstream-divider">上游声明地址（内网核对用）</span>
        </el-divider>
        <div class="upstream-urls">
          <div class="upstream-urls__row">
            <span class="upstream-urls__key">base_url</span>
            <span class="mono-text">{{ keyInfo.base_url || '—' }}</span>
          </div>
          <div class="upstream-urls__row">
            <span class="upstream-urls__key">models_url</span>
            <span class="mono-text">{{ keyInfo.models_url || '—' }}</span>
          </div>
          <div class="upstream-urls__row">
            <span class="upstream-urls__key">media_url</span>
            <span class="mono-text">{{ keyInfo.media_url || '—' }}</span>
          </div>
          <div class="upstream-urls__note">
            上游视角内网地址（可能含 [已隐藏] 占位），仅供核对；接入方请使用上方 hono 网关地址（契约 §四.A）
          </div>
        </div>
      </div>
      <div class="section-body" v-else-if="!loadError">
        <el-skeleton :rows="3" animated />
      </div>
    </div>

    <!-- 轮换 -->
    <div class="surface-card">
      <div class="section-header">
        <div class="section-title">生成 Key 轮换（rotate）</div>
        <span class="section-hint">rotate 非幂等，每次调用产生一次真实轮换</span>
      </div>
      <div class="section-body">
        <div class="rotate-intro">
          当前部署形态为「部署 .env + Docker」：生成 Key 由部署环境统一管理，
          rotate 端点契约化为 <span class="mono-text">409 + 运维指引</span>（不提供在线一键轮换）；
          轮换请按运维流程更新部署 <span class="mono-text">.env</span> 后按「六容器一次重建」口径重启生效（契约 §5.3）。
        </div>
        <el-button type="danger" plain :loading="rotating" @click="handleRotate">
          轮换生成 Key…
        </el-button>

        <!-- rotate 结果：409 指引 / 200 同步提示 -->
        <template v-if="rotateOutcome">
          <el-alert
            v-if="rotateOutcome.type === 'env-managed'"
            class="rotate-result"
            type="warning"
            show-icon
            :closable="false"
            title="无法在线轮换（当前部署形态常态）"
          >
            <template #default>
              <div class="rotate-result__message">{{ rotateOutcome.message }}</div>
              <div v-if="rotateOutcome.upstreamStatus" class="mono-text rotate-result__meta">
                upstreamStatus = {{ rotateOutcome.upstreamStatus }}
              </div>
            </template>
          </el-alert>
          <el-alert
            v-else
            class="rotate-result"
            type="warning"
            show-icon
            :closable="false"
            title="新 Key 已在上游生效，须按以下步骤完成同步"
          >
            <template #default>
              <div class="rotate-result__masks">
                <div class="rotate-result__mask-row">
                  <span class="rotate-result__mask-label">新 Key（掩码）</span>
                  <span class="mono-text">{{ rotateOutcome.newMasked || '—' }}</span>
                </div>
                <div class="rotate-result__mask-row">
                  <span class="rotate-result__mask-label">旧 Key（掩码）</span>
                  <span class="mono-text">{{ rotateOutcome.previousMasked || '—' }}</span>
                </div>
              </div>
              <div class="rotate-result__message">{{ rotateOutcome.message }}</div>
              <div class="rotate-result__hint">
                同步完成前 hono 中转与 worker 仍持旧凭证，生成链路将返回 401（
                <span class="mono-text">muse_pool_upstream_auth</span>）。
              </div>
            </template>
          </el-alert>

          <div class="rotate-steps">
            <div class="rotate-steps__title">
              {{ rotateOutcome.type === 'completed' ? '同步步骤（契约 §5.3）' : '轮换运维步骤（契约 §5.3）' }}
            </div>
            <ol class="rotate-steps__list">
              <li v-for="(step, idx) in rotateSteps" :key="idx" class="rotate-steps__item">
                <div class="rotate-steps__text">{{ step.title }}</div>
                <div v-if="step.code" class="rotate-steps__code">
                  <code class="mono-text">{{ step.code }}</code>
                  <el-button
                    size="small"
                    link
                    type="primary"
                    :icon="CopyDocument"
                    @click="copyText(step.code, '命令')"
                  />
                </div>
              </li>
            </ol>
          </div>
        </template>

        <!-- rotate 其他错误（403 / 上游 401 / 5xx 等，契约 §四.C） -->
        <el-alert
          v-if="rotateError"
          class="rotate-result"
          :title="rotateError.title"
          :type="rotateError.kind === 'upstream_auth' ? 'warning' : 'error'"
          show-icon
          :closable="false"
        >
          <template #default>
            <div>{{ rotateError.hint || '请稍后重试，或联系管理员核对服务状态' }}</div>
          </template>
        </el-alert>
      </div>
    </div>
  </div>
</template>

<style scoped>
.section-hint {
  font-size: 12px;
  color: var(--text-muted);
}

.info-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.info-row__label {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-secondary);
}

.info-row__value {
  display: flex;
  align-items: center;
  gap: 10px;
}

.masked-key {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.masked-key.is-empty {
  color: var(--text-muted);
  font-weight: 400;
}

.info-row__note {
  font-size: 12px;
  color: var(--text-muted);
}

.endpoint-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.endpoint-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.endpoint-row__label {
  width: 76px;
  justify-content: center;
}

.endpoint-row__url {
  flex: 1;
  font-size: 13px;
  color: var(--text-primary);
  word-break: break-all;
}

.upstream-divider {
  font-size: 12px;
  color: var(--text-muted);
}

.upstream-urls {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.upstream-urls__row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.upstream-urls__key {
  width: 84px;
  font-size: 12px;
  color: var(--text-secondary);
}

.upstream-urls__note {
  font-size: 12px;
  color: var(--text-muted);
  margin-top: 2px;
}

.rotate-intro {
  font-size: 13px;
  line-height: 1.7;
  color: var(--text-secondary);
  max-width: 720px;
  margin-bottom: 12px;
}

.rotate-result {
  margin-top: 14px;
}

.rotate-result__message {
  font-size: 13px;
  line-height: 1.7;
}

.rotate-result__meta {
  margin-top: 4px;
  color: var(--text-muted);
}

.rotate-result__masks {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 8px;
}

.rotate-result__mask-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.rotate-result__mask-label {
  width: 96px;
  font-size: 12px;
  color: var(--text-secondary);
}

.rotate-result__hint {
  margin-top: 6px;
  font-size: 12px;
  color: var(--text-muted);
}

.rotate-steps {
  margin-top: 14px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  padding: 14px 16px;
  background: #f8fafc;
}

.rotate-steps__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 10px;
}

.rotate-steps__list {
  margin: 0;
  padding-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rotate-steps__text {
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-secondary);
}

.rotate-steps__code {
  margin-top: 4px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.rotate-steps__code code {
  padding: 5px 10px;
  background: #0f172a;
  color: #e2e8f0;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.5;
  word-break: break-all;
  white-space: pre-wrap;
}
</style>
