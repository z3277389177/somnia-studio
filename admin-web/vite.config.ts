import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiProxyTarget = process.env.VITE_API_PROXY_TARGET || env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8788'
  // 媒体预览：本地资产与号池媒体同源代理，保留前缀直连 hono-api（与 nginx.conf 对齐）
  const mediaProxy = { target: apiProxyTarget, changeOrigin: false, xfwd: true }

  return {
    plugins: [vue()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      host: '127.0.0.1',
      port: 5176,
      proxy: {
        '/api': {
          target: apiProxyTarget,
          changeOrigin: false,
          xfwd: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
        // 路径必须以 / 结尾，避免预览构建产物时把 musePool-*.js 当成媒体转发。
        '/assets/local/': mediaProxy,
        '/assets/muse/': mediaProxy,
      },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-vue': ['vue', 'vue-router', 'pinia'],
            'vendor-element': ['element-plus', '@element-plus/icons-vue'],
          },
        },
      },
    },
  }
})
