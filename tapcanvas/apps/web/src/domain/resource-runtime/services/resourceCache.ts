import type { ImageResourceEntry } from '../model/resourceTypes'
import type { ResourceRuntimeDiagnostics } from '../store/resourceRuntimeStore'

export function estimateDecodedImageBytes(width: number, height: number): number | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  return Math.round(width * height * 4)
}

export function rebuildResourceRuntimeDiagnostics(
  entries: Record<string, ImageResourceEntry>,
  previous: ResourceRuntimeDiagnostics,
): ResourceRuntimeDiagnostics {
  const failureByPhase: ResourceRuntimeDiagnostics['failureByPhase'] = {
    fetch: 0,
    decode: 0,
    attach: 0,
    release: 0,
  }
  let readyObjectUrlCount = 0
  let readyBitmapCount = 0
  let totalEstimatedBytes = 0
  let failureCount = 0

  for (const key in entries) {
    const entry = entries[key]
    if (!entry) continue
    const phase = entry.lastFailure?.phase
    if (phase) {
      failureByPhase[phase] += 1
      failureCount += 1
    }
    if (entry.state === 'ready' && entry.decoded) {
      if (entry.decoded.objectUrl) readyObjectUrlCount += 1
      if (entry.decoded.imageBitmap) readyBitmapCount += 1
    }
    if (
      typeof entry.estimatedBytes === 'number'
      && Number.isFinite(entry.estimatedBytes)
      && entry.estimatedBytes > 0
    ) {
      totalEstimatedBytes += entry.estimatedBytes
    }
  }

  return {
    ...previous,
    readyObjectUrlCount,
    readyBitmapCount,
    totalEstimatedBytes,
    failureCount,
    failureByPhase,
  }
}
