/**
 * 导演台（apps/director-desk）内置的运镜 / 光影预设名，与上游源码保持一致：
 * - 运镜：apps/director-desk/src/cinematography/motion-presets.ts → CAMERA_PRESETS
 * - 光影：apps/director-desk/src/lighting/presets.ts → LIGHTING_PRESETS
 * 导演台是独立 Vite 应用，Web 宿主无法直接 import，这里只镜像 key 与中文名，供顶部快捷菜单展示；
 * 实际应用走 director_apply 的 camera-motion / lighting-preset 操作，由导演台自己校验。
 */
export const DIRECTOR_CAMERA_PRESETS = [
  { key: 'push', label: '推近' },
  { key: 'pull', label: '拉远' },
  { key: 'truck', label: '横移' },
  { key: 'rise', label: '升高' },
  { key: 'descend', label: '下降' },
  { key: 'arc', label: '环绕' },
  { key: 'arc-push', label: '弧线推进' },
  { key: 'crane-reveal', label: '后拉升高揭示' },
  { key: 'ground-rise', label: '贴地前进抬升' },
  { key: 'whip-pan', label: '快速甩向另一侧' },
  { key: 'push-pause', label: '推进 · 停顿 · 再推进' },
  { key: 'dolly-zoom', label: '希区柯克变焦' },
  { key: 'roll-recover', label: '倾斜后恢复' },
  { key: 'reframe', label: '构图左右换边' },
] as const

export const DIRECTOR_LIGHTING_PRESETS = [
  { key: 'daylight', label: '日间' },
  { key: 'dusk', label: '黄昏' },
  { key: 'moonlight', label: '月夜' },
  { key: 'interior-warm', label: '室内暖光' },
  { key: 'interior-cool', label: '室内冷光' },
  { key: 'silhouette', label: '逆光剪影' },
] as const

export type DirectorCameraPresetKey = (typeof DIRECTOR_CAMERA_PRESETS)[number]['key']
export type DirectorLightingPresetKey = (typeof DIRECTOR_LIGHTING_PRESETS)[number]['key']
