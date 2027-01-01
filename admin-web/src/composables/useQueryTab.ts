import { onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

export function useQueryTab(validTabs: readonly string[], defaultTab: string) {
  const route = useRoute()
  const router = useRouter()
  const normalize = (value: unknown): string =>
    typeof value === 'string' && validTabs.includes(value) ? value : defaultTab
  const activeTab = ref(normalize(route.query.tab))
  const loaded = ref<Record<string, boolean>>({ [activeTab.value]: true })

  function syncQuery(tab: string) {
    if (route.query.tab === tab) return
    void router.replace({ path: route.path, query: { ...route.query, tab } })
  }

  watch(activeTab, (tab) => {
    loaded.value[tab] = true
    syncQuery(tab)
  })

  watch(
    () => route.query.tab,
    (tab) => {
      const next = normalize(tab)
      if (next !== activeTab.value) activeTab.value = next
    },
  )

  onMounted(() => syncQuery(activeTab.value))

  return { activeTab, loaded }
}
