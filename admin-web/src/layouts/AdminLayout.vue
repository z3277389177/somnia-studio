<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Bell,
  ChatLineSquare,
  Coin,
  Cpu,
  DataAnalysis,
  Document,
  Expand,
  Fold,
  FolderOpened,
  Goods,
  Key,
  List,
  MagicStick,
  Money,
  Present,
  Setting,
  SwitchButton,
  Tickets,
  User,
  UserFilled,
  Wallet,
} from '@element-plus/icons-vue'
import { useAuthStore } from '@/stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const collapsed = ref(false)

const navGroups = [
  {
    label: '经营与交易',
    items: [
      { path: '/overview', title: '经营总览', icon: DataAnalysis },
      { path: '/products', title: '商品与权益', icon: Goods },
      { path: '/billing', title: '订单与退款', icon: Tickets },
      { path: '/reconciliation', title: '对账与差异', icon: Money },
      { path: '/ledger', title: '积分总账', icon: Wallet },
    ],
  },
  {
    label: '用户与增长',
    items: [
      { path: '/users', title: '用户与团队', icon: User },
      { path: '/growth', title: '会员与奖励', icon: Present },
    ],
  },
  {
    label: '内容与运营',
    items: [
      { path: '/showcase', title: '门面与模板', icon: FolderOpened },
      { path: '/skills', title: '技能管理', icon: MagicStick },
      { path: '/prompts', title: '提示词库', icon: ChatLineSquare },
      { path: '/moderation', title: '作品审核', icon: Document },
      { path: '/announcements', title: '公告与站内通知', icon: Bell },
    ],
  },
  {
    label: '算力与模型',
    items: [
      { path: '/models', title: '模型与定价', icon: Coin },
      { path: '/pool-health', title: '号池与告警', icon: Cpu },
      { path: '/muse-pool', title: '号池账号维护', icon: UserFilled },
      { path: '/service-access', title: '服务接入 / Key 管理', icon: Key },
      { path: '/queue', title: '任务排查', icon: List },
    ],
  },
  {
    label: '系统',
    items: [
      { path: '/settings', title: '系统设置与渠道配置', icon: Setting },
      { path: '/audit', title: '会话与操作日志', icon: Document },
      { path: '/request-logs', title: '请求追踪', icon: List },
    ],
  },
]

const currentTitle = computed(() => String(route.meta.title || '经营总览'))
const currentGroup = computed(() => String(route.meta.group || ''))

async function handleLogout() {
  await auth.logout()
  await router.replace('/login')
}
</script>

<template>
  <div class="admin-shell">
    <aside class="admin-rail" :class="{ 'is-collapsed': collapsed }">
      <div class="admin-brand" @click="router.push('/overview')">
        <img class="admin-brand__mark" src="/somnia-favicon.svg" width="30" height="30" alt="" />
        <div v-if="!collapsed" class="admin-brand__text">
          <div class="admin-brand__name">Somnia Studio</div>
          <div class="admin-brand__badge">ADMIN</div>
        </div>
      </div>

      <nav class="admin-nav">
        <div v-for="group in navGroups" :key="group.label" class="admin-nav__group">
          <div v-if="!collapsed" class="admin-nav__group-label">{{ group.label }}</div>
          <button
            v-for="item in group.items"
            :key="item.path"
            type="button"
            class="admin-nav__item"
            :class="{ 'is-active': route.path === item.path }"
            :title="collapsed ? item.title : undefined"
            @click="router.push(item.path)"
          >
            <el-icon class="admin-nav__icon" :size="17">
              <component :is="item.icon" />
            </el-icon>
            <span v-if="!collapsed" class="admin-nav__label">{{ item.title }}</span>
          </button>
        </div>
      </nav>

      <div class="admin-rail__footer">
        <button type="button" class="admin-nav__item" @click="collapsed = !collapsed">
          <el-icon class="admin-nav__icon" :size="17">
            <Expand v-if="collapsed" />
            <Fold v-else />
          </el-icon>
          <span v-if="!collapsed" class="admin-nav__label">收起导航</span>
        </button>
      </div>
    </aside>

    <div class="admin-main">
      <header class="admin-topbar">
        <div class="admin-topbar__left">
          <el-breadcrumb separator="/">
            <el-breadcrumb-item v-if="currentGroup">{{ currentGroup }}</el-breadcrumb-item>
            <el-breadcrumb-item>{{ currentTitle }}</el-breadcrumb-item>
          </el-breadcrumb>
        </div>
        <div class="admin-topbar__right">
          <el-tag size="small" type="primary" effect="light">admin</el-tag>
          <span class="admin-user-name">{{ auth.user?.name || auth.user?.login }}</span>
          <el-button text type="danger" :icon="SwitchButton" @click="handleLogout">退出</el-button>
        </div>
      </header>

      <main class="admin-content">
        <router-view />
      </main>
    </div>
  </div>
</template>

<style scoped>
.admin-shell {
  display: flex;
  height: 100vh;
  overflow: hidden;
}

.admin-rail {
  width: 224px;
  flex-shrink: 0;
  background: var(--surface-rail);
  color: #cbd5e1;
  display: flex;
  flex-direction: column;
  transition: width 0.2s ease;
  border-right: 1px solid rgba(148, 163, 184, 0.12);
}

.admin-rail.is-collapsed {
  width: 64px;
}

.admin-brand {
  height: 58px;
  padding: 0 16px;
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  border-bottom: 1px solid rgba(148, 163, 184, 0.12);
}

.admin-brand__mark {
  flex-shrink: 0;
}

.admin-brand__text {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
}

.admin-brand__name {
  font-size: 14px;
  font-weight: 700;
  color: #f8fafc;
  white-space: nowrap;
}

.admin-brand__badge {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #93c5fd;
  background: rgba(37, 99, 235, 0.25);
  padding: 2px 5px;
  border-radius: 4px;
}

.admin-nav {
  flex: 1;
  overflow-y: auto;
  padding: 12px 10px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.admin-nav__group {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.admin-nav__group-label {
  font-size: 11px;
  font-weight: 600;
  color: #64748b;
  letter-spacing: 0.04em;
  padding: 0 10px 4px;
}

.admin-nav__item {
  width: 100%;
  height: 38px;
  padding: 0 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: #cbd5e1;
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  transition: background 0.15s, color 0.15s;
}

.admin-rail.is-collapsed .admin-nav__item {
  justify-content: center;
  padding: 0;
}

.admin-nav__item:hover {
  background: var(--surface-rail-hover);
  color: #f8fafc;
}

.admin-nav__item.is-active {
  background: var(--surface-rail-active);
  color: #ffffff;
}

.admin-rail__footer {
  padding: 10px;
  border-top: 1px solid rgba(148, 163, 184, 0.12);
}

.admin-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--surface-canvas);
}

.admin-topbar {
  height: 58px;
  flex-shrink: 0;
  padding: 0 24px;
  background: #ffffff;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.admin-topbar__right {
  display: flex;
  align-items: center;
  gap: 10px;
}

.admin-user-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.admin-content {
  flex: 1;
  overflow-y: auto;
  padding: 20px 24px 32px;
}
</style>
