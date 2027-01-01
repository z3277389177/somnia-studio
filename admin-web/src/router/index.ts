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
      { path: 'overview', name: 'overview', component: () => import('@/views/OverviewView.vue'), meta: { title: '经营总览', group: '经营与用户' } },
      { path: 'users', name: 'users', component: () => import('@/views/UsersGrowthView.vue'), meta: { title: '用户与增长', group: '经营与用户' } },
      { path: 'commerce', name: 'commerce', component: () => import('@/views/CommerceView.vue'), meta: { title: '商品与订单', group: '经营与用户' } },
      { path: 'content', name: 'content', component: () => import('@/views/ContentView.vue'), meta: { title: '内容与门面', group: '内容与算力' } },
      { path: 'models', name: 'models', component: () => import('@/views/ModelsPricingView.vue'), meta: { title: '模型与定价', group: '内容与算力' } },
      { path: 'pool', name: 'pool', component: () => import('@/views/PoolView.vue'), meta: { title: '号池管理', group: '内容与算力' } },
      { path: 'settings', name: 'settings', component: () => import('@/views/SettingsView.vue'), meta: { title: '系统设置', group: '系统与排障' } },
      { path: 'diagnostics', name: 'diagnostics', component: () => import('@/views/DiagnosticsView.vue'), meta: { title: '日志与排障', group: '系统与排障' } },
    ],
  },
  { path: '/dashboard', redirect: '/overview' },
  { path: '/products', redirect: { path: '/commerce', query: { tab: 'products' } } },
  { path: '/billing', redirect: { path: '/commerce', query: { tab: 'orders' } } },
  { path: '/ledger', redirect: { path: '/commerce', query: { tab: 'ledger' } } },
  { path: '/growth', redirect: { path: '/users', query: { tab: 'checkin' } } },
  { path: '/showcase', redirect: { path: '/content', query: { tab: 'showcase' } } },
  { path: '/prompts', redirect: { path: '/content', query: { tab: 'prompts' } } },
  { path: '/skills', redirect: { path: '/content', query: { tab: 'skills' } } },
  { path: '/announcements', redirect: { path: '/content', query: { tab: 'announcements' } } },
  { path: '/muse-pool', redirect: { path: '/pool', query: { tab: 'accounts' } } },
  { path: '/pool-health', redirect: { path: '/pool', query: { tab: 'health' } } },
  { path: '/request-logs', redirect: { path: '/diagnostics', query: { tab: 'request-logs' } } },
  { path: '/queue', redirect: { path: '/diagnostics', query: { tab: 'platform-logs' } } },
  { path: '/audit', redirect: { path: '/diagnostics', query: { tab: 'audit' } } },
  { path: '/moderation', redirect: '/overview' },
  { path: '/reconciliation', redirect: '/overview' },
  { path: '/service-access', redirect: '/overview' },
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
