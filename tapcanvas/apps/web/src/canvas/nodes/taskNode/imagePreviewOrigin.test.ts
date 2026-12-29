import { expect, it } from 'vitest'
import { imagePreviewOrigin } from './imagePreviewOrigin'

it('同一回环主机跨端口 Muse 预览用普通图片加载，其他图片保留匿名 CORS', () => {
  const local = new URL('http://localhost:41010/') as unknown as Location
  expect(imagePreviewOrigin('http://localhost:41000/assets/muse/example.webp', local)).toBeUndefined()
  expect(imagePreviewOrigin('/assets/muse/example.webp', local)).toBe('anonymous')
  expect(imagePreviewOrigin('http://localhost:41000/other/example.webp', local)).toBe('anonymous')
  expect(imagePreviewOrigin('https://cdn.example.org/assets/muse/example.webp', local)).toBe('anonymous')
})
