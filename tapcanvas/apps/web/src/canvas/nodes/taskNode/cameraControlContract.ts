export const CAMERA_BODIES = [
  { key: 'imax_keighley', label: 'IMAX Keighley' },
  { key: 'arri_alexa35', label: 'ARRI Alexa 35' },
  { key: 'arri_alexa_lf', label: 'ARRI Alexa LF' },
  { key: 'red_komodo', label: 'RED Komodo' },
  { key: 'sony_venice2', label: 'Sony Venice 2' },
  { key: 'blackmagic_ursa', label: 'Blackmagic URSA' },
] as const

export const CAMERA_LENSES = [
  { key: 'cooke_speed_panchro', label: 'Cooke Speed Panchro' },
  { key: 'zeiss_master_prime', label: 'Zeiss Master Prime' },
  { key: 'leica_summilux_c', label: 'Leica Summilux-C' },
  { key: 'panavision_ultra_speed', label: 'Panavision Ultra Speed' },
  { key: 'arri_signature_prime', label: 'ARRI Signature Prime' },
] as const

export const CAMERA_FOCALS = [
  { key: '14mm', label: '14mm' },
  { key: '21mm', label: '21mm' },
  { key: '24mm', label: '24mm' },
  { key: '35mm', label: '35mm' },
  { key: '50mm', label: '50mm' },
  { key: '85mm', label: '85mm' },
  { key: '100mm', label: '100mm' },
] as const

export const CAMERA_APERTURES = [
  { key: 'f/1.4', label: 'f/1.4' },
  { key: 'f/2', label: 'f/2' },
  { key: 'f/2.8', label: 'f/2.8' },
  { key: 'f/4', label: 'f/4' },
  { key: 'f/5.6', label: 'f/5.6' },
  { key: 'f/8', label: 'f/8' },
  { key: 'f/11', label: 'f/11' },
] as const

export interface CinematicCameraValue {
  enabled: boolean
  cameraKey: string
  lensKey: string
  focalKey: string
  apertureKey: string
}

export function buildCinematicCameraPrompt(value: unknown): string {
  if (!value || typeof value !== 'object') return ''
  const cameraValue = value as Partial<CinematicCameraValue>
  if (!cameraValue.enabled) return ''
  const camera = CAMERA_BODIES.find((item) => item.key === cameraValue.cameraKey)?.label
  const lens = CAMERA_LENSES.find((item) => item.key === cameraValue.lensKey)?.label
  const focal = CAMERA_FOCALS.find((item) => item.key === cameraValue.focalKey)?.label
  const aperture = CAMERA_APERTURES.find((item) => item.key === cameraValue.apertureKey)?.label
  const parts: string[] = []
  if (camera) parts.push(`机身：${camera}`)
  if (lens) parts.push(`镜头：${lens}`)
  if (focal) parts.push(`焦距：${focal}`)
  if (aperture) parts.push(`光圈：${aperture}`)
  return parts.length > 0
    ? `摄影机参数（${parts.join('；')}），呈现对应焦段透视、景深与镜头特有的光学质感。`
    : ''
}
