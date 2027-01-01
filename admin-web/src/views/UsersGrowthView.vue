<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import TabbedPage from '@/components/TabbedPage.vue'

const tabs = [
  { name: 'users', label: '用户与团队', component: defineAsyncComponent(() => import('@/views/UsersCreditsView.vue')) },
  { name: 'checkin', label: '签到奖励', component: defineAsyncComponent(() => import('@/views/CheckinRewardsPanel.vue')) },
  { name: 'referral', label: '邀请裂变', component: defineAsyncComponent(() => import('@/views/ReferralRewardsPanel.vue')) },
]
</script>

<template>
  <TabbedPage :tabs="tabs" default-tab="users" />
</template>
