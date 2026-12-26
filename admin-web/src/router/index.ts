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
    redirect: '/dashboard',
    children: [
      {
        path: 'dashboard',
        name: 'dashboard',
        component: () => import('@/views/DashboardView.vue'),
        meta: { title: '运营总览', group: '概览' },
      },
      {
        path: 'muse-pool',
        name: 'muse-pool',
        component: () => import('@/views/MusePoolView.vue'),
        meta: { title: 'Muse 号池总控台', group: '号池与模型' },
      },
      {
        path: 'service-access',
        name: 'service-access',
        component: () => import('@/views/ServiceAccessView.vue'),
        meta: { title: '服务接入 / Key 管理', group: '号池与模型' },
      },
      {
        path: 'queue',
        name: 'queue',
        component: () => import('@/views/QueueMonitorView.vue'),
        meta: { title: '生成队列与任务日志', group: '号池与模型' },
      },
      {
        path: 'models',
        name: 'models',
        component: () => import('@/views/ModelsPricingView.vue'),
        meta: { title: '模型与定价视图', group: '号池与模型' },
      },
      {
        path: 'users',
        name: 'users',
        component: () => import('@/views/UsersCreditsView.vue'),
        meta: { title: '用户与积分管理', group: '用户与商业' },
      },
      {
        path: 'commerce',
        name: 'commerce',
        component: () => import('@/views/CommerceTeamsView.vue'),
        meta: { title: '套餐、权益与团队', group: '用户与商业' },
      },
      {
        path: 'growth',
        name: 'growth',
        component: () => import('@/views/GrowthOpsView.vue'),
        meta: { title: '签到与邀请裂变', group: '用户与商业' },
      },
      {
        path: 'content',
        name: 'content',
        component: () => import('@/views/ContentOpsView.vue'),
        meta: { title: '内容与能力管理', group: '平台治理' },
      },
      {
        path: 'system',
        name: 'system',
        component: () => import('@/views/SystemOpsView.vue'),
        meta: { title: '通知与会话治理', group: '平台治理' },
      },
    ],
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/dashboard',
  },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  if (!auth.initialized) {
    await auth.initSession()
  }

  const title = to.meta.title ? `${String(to.meta.title)} · Somnia Admin` : 'Somnia Studio Admin'
  document.title = title

  if (to.meta.public) {
    if (auth.isAdmin) return { path: '/dashboard' }
    return true
  }

  if (!auth.isAdmin) {
    return { path: '/login', query: { redirect: to.fullPath } }
  }
  return true
})

export default router
