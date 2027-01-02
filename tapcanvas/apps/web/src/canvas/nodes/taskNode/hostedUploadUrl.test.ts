import { afterEach, describe, expect, it, vi } from 'vitest'
import { isTapCanvasHostedUploadUrl } from './hostedUploadUrl'

describe('isTapCanvasHostedUploadUrl', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('treats same-origin assets served by the API as hosted instead of external', () => {
    vi.stubGlobal('location', new URL('http://localhost:41000'))
    expect(isTapCanvasHostedUploadUrl('http://localhost:41000/assets/muse/2a/poster.png')).toBe(true)
    expect(isTapCanvasHostedUploadUrl('http://localhost:41000/assets/local/gen/images/a.webp')).toBe(true)
    expect(isTapCanvasHostedUploadUrl('http://localhost:41000/assets/storage/uploads/user/u1/20260101/k.webp')).toBe(true)
    expect(isTapCanvasHostedUploadUrl('http://localhost:41000/somnia-mark.png')).toBe(true)
  })

  it('resolves root-relative local asset paths against the current site', () => {
    vi.stubGlobal('location', new URL('http://localhost:41000'))
    expect(isTapCanvasHostedUploadUrl(' /assets/local/gen/images/a.webp ')).toBe(true)
    expect(isTapCanvasHostedUploadUrl('/assets/muse/2a/poster.png')).toBe(true)
  })

  it('keeps recognizing cloud storage hosts and legacy storage proxy uploads', () => {
    vi.stubGlobal('location', new URL('http://localhost:41000'))
    expect(isTapCanvasHostedUploadUrl('https://tos.example.invalid/tapcanvas/legacy/gen/images/a.png')).toBe(true)
    expect(isTapCanvasHostedUploadUrl('https://r2.example.invalid/gen/images/a.png')).toBe(true)
    expect(isTapCanvasHostedUploadUrl('http://127.0.0.1:8788/assets/storage/uploads/user/u1/20260101/0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d.png')).toBe(true)
  })

  it('still treats third-party and non-http values as external', () => {
    vi.stubGlobal('location', new URL('http://localhost:41000'))
    expect(isTapCanvasHostedUploadUrl('https://images.example.com/poster.png')).toBe(false)
    expect(isTapCanvasHostedUploadUrl('blob:http://localhost:41000/abc')).toBe(false)
    expect(isTapCanvasHostedUploadUrl('data:image/png;base64,AAAA')).toBe(false)
    expect(isTapCanvasHostedUploadUrl('not-a-url')).toBe(false)
    expect(isTapCanvasHostedUploadUrl('')).toBe(false)
  })
})
