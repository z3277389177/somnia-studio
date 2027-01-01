<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import TabbedPage from '@/components/TabbedPage.vue'

const tabs = [
  { name: 'request-logs', label: '请求追踪', component: defineAsyncComponent(() => import('@/views/RequestLogsView.vue')) },
  { name: 'platform-logs', label: '平台调用日志', component: defineAsyncComponent(() => import('@/views/PlatformLogsPanel.vue')) },
  { name: 'audit', label: '操作与会话审计', component: defineAsyncComponent(() => import('@/views/AuditLogsView.vue')) },
]
</script>

<template>
  <TabbedPage :tabs="tabs" default-tab="request-logs" />
</template>
