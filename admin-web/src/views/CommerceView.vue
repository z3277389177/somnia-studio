<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import TabbedPage from '@/components/TabbedPage.vue'

const tabs = [
  { name: 'products', label: '商品与权益', component: defineAsyncComponent(() => import('@/views/ProductsView.vue')) },
  { name: 'orders', label: '订单与退款', component: defineAsyncComponent(() => import('@/views/BillingOrdersView.vue')) },
  { name: 'ledger', label: '积分总账', component: defineAsyncComponent(() => import('@/views/LedgerView.vue')) },
]
</script>

<template>
  <TabbedPage :tabs="tabs" default-tab="products" />
</template>
