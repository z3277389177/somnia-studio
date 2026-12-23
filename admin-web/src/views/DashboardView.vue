<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowRight, Refresh } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import {
  getDailyActiveUsers,
  getPlatformStats,
  getVendorStats,
  type DauSeriesPoint,
  type PlatformStats,
  type VendorStatItem,
} from '@/api/dashboard'
import { getMusePoolStatus, type MusePoolStatusResponse } from '@/api/musePool'
import { formatDateTime, formatDurationMs, formatNumber } from '@/utils/format'

const router = useRouter()

const loading = ref(false)
const stats = ref<PlatformStats | null>(null)
const dauDays = ref<7 | 30>(30)
const dauSeries = ref<DauSeriesPoint[]>([])
const vendorDays = ref<7 | 15 | 30>(7)
const vendors = ref<VendorStatItem[]>([])

const poolStatus = ref<MusePoolStatusResponse | null>(null)
const poolError = ref<string | null>(null)

const poolWaterline = computed(() => {
  const accounts = poolStatus.value?.accounts || []
  const s = poolStatus.value?.stats
  const cooldownCount = typeof s?.cooldown === 'number'
    ? s.cooldown
    : accounts.filter((a) => (a.video_cooldown_left ?? 0) > 0).length
  const abnormalCount = (s?.error ?? 0) + (s?.expired ?? 0)
  return {
    total: s?.total ?? accounts.length,
    healthy: s?.healthy ?? accounts.filter((a) => a.enabled && a.ok === true).length,
    cooldown: cooldownCount,
    abnormal: abnormalCount,
    queueTimeout: poolStatus.value?.generation_queue?.queue_timeout ?? null,
    browserRunning: poolStatus.value?.browser_running ?? false,
    activeTasks: (poolStatus.value?.tasks || []).filter((t) => t.status === 'queued' || t.status === 'processing').length,
  }
})

const dauChart = computed(() => {
  const list = dauSeries.value
  if (!list.length) return { path: '', area: '', max: 0, min: 0, latest: 0 }
  const values = list.map((p) => p.activeUsers)
  const max = Math.max(...values, 1)
  const min = Math.min(...values)
  const w = 640
  const h = 150
  const padX = 12
  const padY = 14
  const step = list.length > 1 ? (w - padX * 2) / (list.length - 1) : 0

  const coords = list.map((p, idx) => {
    const x = padX + idx * step
    const y = h - padY - (p.activeUsers / max) * (h - padY * 2)
    return { x, y }
  })
  const path = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ')
  const area = `${path} L${coords[coords.length - 1].x.toFixed(1)},${(h - padY).toFixed(1)} L${coords[0].x.toFixed(1)},${(h - padY).toFixed(1)} Z`
  return { path, area, max, min, latest: values[values.length - 1] ?? 0 }
})

async function loadAll() {
  loading.value = true
  poolError.value = null
  const results = await Promise.allSettled([
    getPlatformStats(),
    getDailyActiveUsers(dauDays.value),
    getVendorStats(vendorDays.value, 60),
    getMusePoolStatus(),
  ])

  if (results[0].status === 'fulfilled') stats.value = results[0].value
  else ElMessage.error(`加载概览失败：${results[0].reason?.message || '未知错误'}`)

  if (results[1].status === 'fulfilled') dauSeries.value = results[1].value.series || []
  if (results[2].status === 'fulfilled') vendors.value = results[2].value.vendors || []

  if (results[3].status === 'fulfilled') {
    poolStatus.value = results[3].value
  } else {
    poolStatus.value = null
    poolError.value = results[3].reason?.message || '号池接口暂不可用'
  }
  loading.value = false
}

async function reloadDau() {
  try {
    const res = await getDailyActiveUsers(dauDays.value)
    dauSeries.value = res.series || []
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载日活失败')
  }
}

async function reloadVendors() {
  try {
    const res = await getVendorStats(vendorDays.value, 60)
    vendors.value = res.vendors || []
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载厂商监控失败')
  }
}

onMounted(loadAll)
</script>

<template>
  <div class="page-stack" v-loading="loading">
    <div class="page-toolbar">
      <div class="section-title">平台核心指标</div>
      <el-button :icon="Refresh" @click="loadAll">刷新数据</el-button>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-card__label">当前在线</div>
        <div class="kpi-card__value">{{ formatNumber(stats?.onlineUsers) }}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">今日新增用户</div>
        <div class="kpi-card__value">{{ formatNumber(stats?.newUsersToday) }}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">总计用户</div>
        <div class="kpi-card__value">{{ formatNumber(stats?.totalUsers) }}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">流通积分</div>
        <div class="kpi-card__value">{{ formatNumber(stats?.circulatingCredits) }}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">累计消耗积分</div>
        <div class="kpi-card__value">{{ formatNumber(stats?.consumedCredits) }}</div>
      </div>
    </div>

    <!-- Muse 号池实时水位卡片 -->
    <div class="surface-card">
      <div class="section-header">
        <div class="section-title">
          <span>Muse 号池实时水位</span>
          <el-tag v-if="poolStatus" :type="poolWaterline.browserRunning ? 'success' : 'info'" size="small">
            {{ poolWaterline.browserRunning ? 'CDP 活跃' : 'CDP 待机' }}
          </el-tag>
          <el-tag v-else-if="poolError" type="warning" size="small">离线 / 未连接</el-tag>
        </div>
        <el-button type="primary" link @click="router.push('/muse-pool')">
          进入号池总控台
          <el-icon class="el-icon--right"><ArrowRight /></el-icon>
        </el-button>
      </div>
      <div class="section-body">
        <el-alert
          v-if="poolError"
          :title="poolError"
          type="warning"
          :closable="false"
          show-icon
        />
        <div v-else class="pool-waterline-grid">
          <div class="waterline-tile">
            <span class="waterline-tile__label">总号数</span>
            <strong class="waterline-tile__num">{{ formatNumber(poolWaterline.total) }}</strong>
          </div>
          <div class="waterline-tile is-success">
            <span class="waterline-tile__label">可用健康号</span>
            <strong class="waterline-tile__num">{{ formatNumber(poolWaterline.healthy) }}</strong>
          </div>
          <div class="waterline-tile is-warning">
            <span class="waterline-tile__label">视频冷却中</span>
            <strong class="waterline-tile__num">{{ formatNumber(poolWaterline.cooldown) }}</strong>
          </div>
          <div class="waterline-tile is-danger">
            <span class="waterline-tile__label">异常 / 过期</span>
            <strong class="waterline-tile__num">{{ formatNumber(poolWaterline.abnormal) }}</strong>
          </div>
          <div class="waterline-tile">
            <span class="waterline-tile__label">进行中任务</span>
            <strong class="waterline-tile__num">{{ formatNumber(poolWaterline.activeTasks) }}</strong>
          </div>
        </div>
      </div>
    </div>

    <div class="dashboard-split">
      <!-- DAU 曲线 -->
      <div class="surface-card">
        <div class="section-header">
          <div class="section-title">日活跃用户 (DAU)</div>
          <el-radio-group v-model="dauDays" size="small" @change="reloadDau">
            <el-radio-button :value="7">7 天</el-radio-button>
            <el-radio-button :value="30">30 天</el-radio-button>
          </el-radio-group>
        </div>
        <div class="section-body">
          <div class="dau-summary tabular-nums">
            <span>最新 <b>{{ formatNumber(dauChart.latest) }}</b></span>
            <span>峰值 <b>{{ formatNumber(dauChart.max) }}</b></span>
            <span>低谷 <b>{{ formatNumber(dauChart.min) }}</b></span>
          </div>
          <svg v-if="dauSeries.length" viewBox="0 0 640 150" class="dau-svg" preserveAspectRatio="none">
            <defs>
              <linearGradient id="dauGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#2563eb" stop-opacity="0.22" />
                <stop offset="100%" stop-color="#2563eb" stop-opacity="0.01" />
              </linearGradient>
            </defs>
            <path :d="dauChart.area" fill="url(#dauGrad)" />
            <path :d="dauChart.path" fill="none" stroke="#2563eb" stroke-width="2.2" stroke-linecap="round" />
          </svg>
          <el-empty v-else :image-size="56" description="暂无日活数据" />
        </div>
      </div>

      <!-- 厂商 API 成功率 -->
      <div class="surface-card">
        <div class="section-header">
          <div class="section-title">上游厂商健康度</div>
          <el-radio-group v-model="vendorDays" size="small" @change="reloadVendors">
            <el-radio-button :value="7">7 天</el-radio-button>
            <el-radio-button :value="15">15 天</el-radio-button>
            <el-radio-button :value="30">30 天</el-radio-button>
          </el-radio-group>
        </div>
        <div class="section-body vendor-list">
          <div v-for="v in vendors" :key="v.vendor" class="vendor-row">
            <div class="vendor-row__head">
              <div class="vendor-row__name">
                <strong>{{ v.vendor }}</strong>
                <el-tag
                  size="small"
                  :type="v.lastStatus === 'succeeded' ? 'success' : v.lastStatus === 'failed' ? 'danger' : 'info'"
                >
                  {{ (v.successRate * 100).toFixed(1) }}%
                </el-tag>
              </div>
              <div class="vendor-row__meta tabular-nums">
                <span>{{ v.success }}/{{ v.total }}</span>
                <span>均耗 {{ formatDurationMs(v.avgDurationMs) }}</span>
                <span>{{ formatDateTime(v.lastAt) }}</span>
              </div>
            </div>
            <div class="heartbeat-strip">
              <span
                v-for="(h, idx) in v.history"
                :key="idx"
                class="heartbeat-bar"
                :class="h.status === 'succeeded' ? 'is-ok' : 'is-fail'"
                :title="`${h.status} · ${formatDateTime(h.finishedAt)}`"
              />
            </div>
          </div>
          <el-empty v-if="!vendors.length" :image-size="56" description="暂无厂商调用记录" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pool-waterline-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 12px;
}

.waterline-tile {
  padding: 14px 16px;
  border-radius: 10px;
  background: #f8fafc;
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.waterline-tile.is-success {
  background: #ecfdf5;
  border-color: #a7f3d0;
}

.waterline-tile.is-warning {
  background: #fffbeb;
  border-color: #fde68a;
}

.waterline-tile.is-danger {
  background: #fef2f2;
  border-color: #fecaca;
}

.waterline-tile__label {
  font-size: 12px;
  color: var(--text-secondary);
}

.waterline-tile__num {
  font-size: 24px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.dashboard-split {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(400px, 1fr));
  gap: 16px;
}

.dau-summary {
  display: flex;
  gap: 20px;
  font-size: 13px;
  color: var(--text-secondary);
  margin-bottom: 10px;
}

.dau-summary b {
  color: var(--text-primary);
  margin-left: 4px;
}

.dau-svg {
  width: 100%;
  height: 155px;
  display: block;
}

.vendor-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.vendor-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.vendor-row__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.vendor-row__name {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.vendor-row__meta {
  display: flex;
  gap: 12px;
  font-size: 12px;
  color: var(--text-muted);
}

.heartbeat-strip {
  display: flex;
  gap: 2px;
  height: 14px;
}

.heartbeat-bar {
  flex: 1;
  min-width: 3px;
  max-width: 8px;
  border-radius: 2px;
}

.heartbeat-bar.is-ok {
  background: #10b981;
}

.heartbeat-bar.is-fail {
  background: #ef4444;
}
</style>
