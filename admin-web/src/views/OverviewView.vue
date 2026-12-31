<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Refresh } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { getMetricsOverview } from '@/api/commercial'
import { formatCurrencyCents, formatDateTime, formatNumber } from '@/utils/format'

const router = useRouter()
const loading = ref(false)
const overview = ref<Record<string, unknown> | null>(null)
const range = ref<'today' | '7d' | '30d'>('today')
const filters = reactive({ environment: '' })

function isoRange() {
  const now = new Date()
  const end = now.toISOString()
  if (range.value === 'today') {
    const start = new Date(now)
    start.setHours(0, 0, 0, 0)
    return { from: start.toISOString(), to: end }
  }
  const days = range.value === '7d' ? 7 : 30
  return { from: new Date(now.getTime() - days * 86_400_000).toISOString(), to: end }
}

async function load() {
  loading.value = true
  try {
    const { from, to } = isoRange()
    overview.value = await getMetricsOverview({ from, to, tz: 'Asia/Shanghai', ...(filters.environment.trim() ? { environment: filters.environment.trim() } : {}) })
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载经营总览失败')
  } finally {
    loading.value = false
  }
}

function num(key: string): number {
  const value = overview.value?.[key]
  return typeof value === 'number' ? value : 0
}

const paymentStatus = computed(() => overview.value?.paymentStatus as { effectiveEnabled?: boolean; blockingReasons?: string[] } | undefined)
const pendingByType = computed(() => (overview.value?.pendingByType || {}) as Record<string, number>)
const conversion = computed(() => {
  const value = overview.value?.payConversion
  return typeof value === 'number' ? `${(value * 100).toFixed(1)}%` : '—'
})

onMounted(load)
</script>

<template>
  <div class="page-stack" v-loading="loading">
    <div class="page-toolbar">
      <div class="page-toolbar-group">
        <el-radio-group v-model="range" size="small" @change="load">
          <el-radio-button value="today">今日</el-radio-button>
          <el-radio-button value="7d">近 7 天</el-radio-button>
          <el-radio-button value="30d">近 30 天</el-radio-button>
        </el-radio-group>
        <el-input v-model="filters.environment" size="small" placeholder="环境（留空取当前）" style="width: 170px" @keyup.enter="load" />
        <el-button size="small" :icon="Refresh" @click="load">刷新</el-button>
      </div>
      <div class="page-toolbar-group">
        <el-tag v-if="paymentStatus?.effectiveEnabled" type="success" size="small">收款已开启</el-tag>
        <el-tag v-else type="warning" size="small">收款停用</el-tag>
        <el-tag v-for="reason in paymentStatus?.blockingReasons || []" :key="reason" type="info" size="small">{{ reason }}</el-tag>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-card__label">成交 GMV</div>
        <div class="kpi-card__value">{{ formatCurrencyCents(num('gmvFen')) }}</div>
        <div class="kpi-card__meta">已确认主收款订单应付合计</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">渠道实收</div>
        <div class="kpi-card__value">{{ formatCurrencyCents(num('receivedFen')) }}</div>
        <div class="kpi-card__meta">重复收款 {{ formatCurrencyCents(num('duplicateFen')) }}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">净收款</div>
        <div class="kpi-card__value">{{ formatCurrencyCents(num('netFen')) }}</div>
        <div class="kpi-card__meta">退款 {{ formatCurrencyCents(num('refundedFen')) }} · {{ formatNumber(num('refundCount')) }} 笔</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">建单 / 支付转化</div>
        <div class="kpi-card__value">{{ formatNumber(num('ordersPaid')) }} / {{ formatNumber(num('ordersCreated')) }}</div>
        <div class="kpi-card__meta">支付转化 {{ conversion }}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">发分 / 消耗</div>
        <div class="kpi-card__value">{{ formatNumber(num('creditsGranted')) }} / {{ formatNumber(num('creditsSpent')) }}</div>
        <div class="kpi-card__meta">履约分与创作消耗</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">待处理差异</div>
        <div class="kpi-card__value">{{ formatNumber(num('pendingCases')) }}</div>
        <div class="kpi-card__meta">最近对账 {{ formatDateTime(overview?.lastReconciledAt as string | null | undefined) }}</div>
      </div>
    </div>

    <div class="surface-card">
      <div class="section-header">
        <div class="section-title">待处理差异分布</div>
        <el-link type="primary" @click="router.push('/reconciliation')">前往对账与差异</el-link>
      </div>
      <div class="section-body">
        <template v-if="Object.keys(pendingByType).length">
          <el-tag v-for="(count, kind) in pendingByType" :key="kind" type="warning" style="margin: 0 8px 8px 0">
            {{ kind }} · {{ count }}
          </el-tag>
        </template>
        <span v-else class="kpi-card__meta">暂无未处理差异</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
@media (min-width: 960px) {
  .kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (min-width: 1420px) {
  .kpi-grid { grid-template-columns: repeat(6, minmax(0, 1fr)); }
}
</style>
