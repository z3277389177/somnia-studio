import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { fetchSession, loginAdmin, logoutAdmin, type AuthUser } from '@/api/auth'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<AuthUser | null>(null)
  const initialized = ref(false)

  const isAdmin = computed(() => user.value?.role === 'admin')

  async function initSession() {
    if (initialized.value) return
    try {
      const res = await fetchSession()
      if (res.authenticated && res.user?.role === 'admin') {
        user.value = res.user
      } else {
        user.value = null
      }
    } catch {
      user.value = null
    } finally {
      initialized.value = true
    }
  }

  async function login(username: string, password: string) {
    const res = await loginAdmin(username, password)
    if (!res.authenticated || !res.user) {
      throw new Error('登录失败，请检查账号和密码')
    }
    if (res.user.role !== 'admin') {
      await logoutAdmin().catch(() => {})
      user.value = null
      throw new Error('该账号无管理员权限（仅 admin 角色可登录）')
    }
    user.value = res.user
    initialized.value = true
    return res.user
  }

  async function logout() {
    await logoutAdmin().catch(() => {})
    user.value = null
    initialized.value = true
  }

  return {
    user,
    initialized,
    isAdmin,
    initSession,
    login,
    logout,
  }
})
