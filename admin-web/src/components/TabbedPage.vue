<script setup lang="ts">
import type { Component } from 'vue'
import { useQueryTab } from '@/composables/useQueryTab'

type TabItem = {
  name: string
  label: string
  component: Component
}

const props = defineProps<{
  tabs: TabItem[]
  defaultTab: string
}>()

const { activeTab, loaded } = useQueryTab(
  props.tabs.map((tab) => tab.name),
  props.defaultTab,
)
</script>

<template>
  <el-tabs v-model="activeTab">
    <el-tab-pane v-for="tab in tabs" :key="tab.name" :label="tab.label" :name="tab.name">
      <component :is="tab.component" v-if="loaded[tab.name]" />
    </el-tab-pane>
  </el-tabs>
</template>

<style scoped>
:deep(.el-tab-pane .page-stack > .el-tabs > .el-tabs__header) {
  margin-bottom: 12px;
}

:deep(.el-tab-pane .page-stack > .el-tabs > .el-tabs__header .el-tabs__item) {
  height: 34px;
  line-height: 34px;
  font-size: 13px;
}
</style>
