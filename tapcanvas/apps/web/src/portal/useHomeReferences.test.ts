import { describe, expect, it } from 'vitest'
import { asReferenceImage, readPastedReferenceImages } from './useHomeReferences'

function createClipboardStub(options: {
  items?: Array<{ kind: string; file: File | null }>
  files?: File[]
}): DataTransfer {
  return {
    items: (options.items ?? []).map((entry) => ({
      kind: entry.kind,
      getAsFile: () => entry.file,
    })),
    files: options.files ?? [],
  } as unknown as DataTransfer
}

describe('useHomeReferences clipboard parsing', () => {
  it('assigns a fallback filename for unnamed image screenshots', () => {
    const raw = new File([new Uint8Array([1, 2, 3])], '', { type: 'image/png' })
    const normalized = asReferenceImage(raw)
    expect(normalized).not.toBeNull()
    expect(normalized?.name).toBe('剪贴板图片.png')
    expect(normalized?.type).toBe('image/png')
  })

  it('infers MIME type for copied image files with empty or octet-stream type', () => {
    const emptyType = new File([new Uint8Array([1, 2, 3])], 'reference.webp', { type: '' })
    const octetStream = new File([new Uint8Array([1, 2, 3])], 'frame.jpg', { type: 'application/octet-stream' })
    expect(asReferenceImage(emptyType)?.type).toBe('image/webp')
    expect(asReferenceImage(octetStream)?.type).toBe('image/jpeg')
    expect(asReferenceImage(new File(['hello'], 'note.txt', { type: 'text/plain' }))).toBeNull()
  })

  it('reads pasted images from clipboard items first and falls back to clipboard files', () => {
    const screenshot = new File([new Uint8Array([1, 2])], 'shot.png', { type: 'image/png' })
    const fromItems = readPastedReferenceImages(createClipboardStub({
      items: [{ kind: 'file', file: screenshot }],
      files: [new File([new Uint8Array([3, 4])], 'dup.png', { type: 'image/png' })],
    }))
    expect(fromItems).toHaveLength(1)
    expect(fromItems[0]?.name).toBe('shot.png')

    const copiedFile = new File([new Uint8Array([5, 6])], 'copied.png', { type: '' })
    const fromFiles = readPastedReferenceImages(createClipboardStub({
      items: [],
      files: [copiedFile],
    }))
    expect(fromFiles).toHaveLength(1)
    expect(fromFiles[0]?.name).toBe('copied.png')
    expect(fromFiles[0]?.type).toBe('image/png')
  })
})
