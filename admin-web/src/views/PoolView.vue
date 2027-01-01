<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import TabbedPage from '@/components/TabbedPage.vue'

const tabs = [
  { name: 'accounts', label: '账号维护', component: defineAsyncComponent(() => import('@/views/MusePoolView.vue')) },
  { name: 'health', label: '健康与实时队列', component: defineAsyncComponent(() => import('@/views/PoolHealthPanel.vue')) },
]
</script>

<template>
  <TabbedPage :tabs="tabs" default-tab="accounts" />
</template>
