import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import AdminLayout from '@/layouts/AdminLayout.vue'

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/LoginView.vue'),
    meta: { title: '管理员登录', public: true },
  },
  {
    path: '/',
    component: AdminLayout,
    redirect: '/overview',
    children: [
      { path: 'overview', name: 'overview', component: () => import('@/views/OverviewView.vue'), meta: { title: '经营总览', group: '经营与交易' } },
      { path: 'products', name: 'products', component: () => import('@/views/ProductsView.vue'), meta: { title: '商品与权益', group: '经营与交易' } },
      { path: 'billing', name: 'billing', component: () => import('@/views/BillingOrdersView.vue'), meta: { title: '订单与退款', group: '经营与交易' } },
      { path: 'reconciliation', name: 'reconciliation', component: () => import('@/views/ReconciliationView.vue'), meta: { title: '对账与差异', group: '经营与交易' } },
      { path: 'ledger', name: 'ledger', component: () => import('@/views/LedgerView.vue'), meta: { title: '积分总账', group: '经营与交易' } },
      { path: 'users', name: 'users', component: () => import('@/views/UsersCreditsView.vue'), meta: { title: '用户与团队', group: '用户与增长' } },
      { path: 'growth', name: 'growth', component: () => import('@/views/GrowthOpsView.vue'), meta: { title: '会员与奖励', group: '用户与增长' } },
      { path: 'showcase', name: 'showcase', component: () => import('@/views/ShowcaseView.vue'), meta: { title: '门面与模板', group: '内容与运营' } },
      { path: 'skills', name: 'skills', component: () => import('@/views/SkillsView.vue'), meta: { title: '技能管理', group: '内容与运营' } },
      { path: 'prompts', name: 'prompts', component: () => import('@/views/PromptLibraryView.vue'), meta: { title: '提示词库', group: '内容与运营' } },
      { path: 'moderation', name: 'moderation', component: () => import('@/views/ModerationView.vue'), meta: { title: '作品审核', group: '内容与运营' } },
      { path: 'announcements', name: 'announcements', component: () => import('@/views/AnnouncementsView.vue'), meta: { title: '公告与站内通知', group: '内容与运营' } },
      { path: 'models', name: 'models', component: () => import('@/views/ModelsPricingView.vue'), meta: { title: '模型与定价', group: '算力与模型' } },
      { path: 'pool-health', name: 'pool-health', component: () => import('@/views/PoolHealthView.vue'), meta: { title: '号池与告警', group: '算力与模型' } },
      { path: 'service-access', name: 'service-access', component: () => import('@/views/ServiceAccessView.vue'), meta: { title: '服务接入 / Key 管理', group: '算力与模型' } },
      { path: 'muse-pool', name: 'muse-pool', component: () => import('@/views/MusePoolView.vue'), meta: { title: '号池账号维护', group: '算力与模型' } },
      { path: 'queue', name: 'queue', component: () => import('@/views/QueueMonitorView.vue'), meta: { title: '任务排查', group: '算力与模型' } },
      { path: 'settings', name: 'settings', component: () => import('@/views/SettingsView.vue'), meta: { title: '系统设置与渠道配置', group: '系统' } },
      { path: 'audit', name: 'audit', component: () => import('@/views/AuditLogsView.vue'), meta: { title: '会话与操作日志', group: '系统' } },
      { path: 'request-logs', name: 'request-logs', component: () => import('@/views/RequestLogsView.vue'), meta: { title: '请求追踪', group: '系统' } },
    ],
  },
  { path: '/dashboard', redirect: '/overview' },
  { path: '/:pathMatch(.*)*', redirect: '/overview' },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  if (!auth.initialized) await auth.initSession()
  const title = to.meta.title ? `${String(to.meta.title)} · Somnia Admin` : 'Somnia Studio Admin'
  document.title = title
  if (to.meta.public) {
    if (auth.isAdmin) return { path: '/overview' }
    return true
  }
  if (!auth.isAdmin) return { path: '/login', query: { redirect: to.fullPath } }
  return true
})

export default router
