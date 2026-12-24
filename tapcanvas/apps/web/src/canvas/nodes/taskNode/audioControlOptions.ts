// 豆包语音的参数选项。与 AudioContent 分开维护，避免选中音频模型时就提前加载 WaveSurfer 与播放器 UI。
export const DOUBAO_SPEECH_RATE_OPTIONS = [
  { value: '-50', label: '0.5x' },
  { value: '-25', label: '0.75x' },
  { value: '0', label: '正常' },
  { value: '25', label: '1.25x' },
  { value: '50', label: '1.5x' },
  { value: '100', label: '2x' },
] as const

export const DOUBAO_PITCH_RATE_OPTIONS = [
  { value: '-12', label: '低沉' },
  { value: '-6', label: '偏低' },
  { value: '0', label: '正常' },
  { value: '6', label: '偏高' },
  { value: '12', label: '高亢' },
] as const

export const DOUBAO_LOUDNESS_RATE_OPTIONS = [
  { value: '-50', label: '轻' },
  { value: '0', label: '正常' },
  { value: '50', label: '响' },
  { value: '100', label: '最响' },
] as const
