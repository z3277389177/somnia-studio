import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { DIRECTOR_CAMERA_PRESETS, DIRECTOR_LIGHTING_PRESETS } from './directorDeskPresets'

// 导演台是独立 Vite 应用，Web 宿主只能镜像一份预设表；这里对着上游源码校验，防止两边漂移。
// vitest 以 apps/web 为 root 运行，导演台源码在 ../director-desk。
const deskRoot = resolve(process.cwd(), '../director-desk')

function readUpstreamPresets(relativePath: string, constName: string): Array<{ key: string; label: string }> {
  const source = readFileSync(resolve(deskRoot, relativePath), 'utf8')
  const block = source.match(new RegExp(`export const ${constName} = \\{([\\s\\S]*?)\\} as const`))?.[1] ?? ''
  return Array.from(block.matchAll(/(?:^|,)\s*(?:'([^']+)'|([a-z][\w-]*)):\s*'([^']+)'/g)).map((match) => ({
    key: match[1] ?? match[2],
    label: match[3],
  }))
}

describe('directorDeskPresets 与导演台上游保持一致', () => {
  it('运镜预设的 key 与顺序与 CAMERA_PRESETS 一致', () => {
    const upstream = readUpstreamPresets('src/cinematography/motion-presets.ts', 'CAMERA_PRESETS')
    expect(upstream.map((p) => p.key)).toEqual(DIRECTOR_CAMERA_PRESETS.map((p) => p.key))
  })

  it('光影预设的 key 与顺序与 LIGHTING_PRESETS 一致', () => {
    const upstream = readUpstreamPresets('src/lighting/presets.ts', 'LIGHTING_PRESETS')
    expect(upstream.map((p) => p.key)).toEqual(DIRECTOR_LIGHTING_PRESETS.map((p) => p.key))
  })
})
