<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import TabbedPage from '@/components/TabbedPage.vue'

const tabs = [
  { name: 'showcase', label: '门面与模板', component: defineAsyncComponent(() => import('@/views/ShowcaseView.vue')) },
  { name: 'prompts', label: '提示词库', component: defineAsyncComponent(() => import('@/views/PromptLibraryView.vue')) },
  { name: 'skills', label: '技能管理', component: defineAsyncComponent(() => import('@/views/SkillsView.vue')) },
  { name: 'announcements', label: '公告与通知', component: defineAsyncComponent(() => import('@/views/AnnouncementsView.vue')) },
]
</script>

<template>
  <TabbedPage :tabs="tabs" default-tab="showcase" />
</template>
