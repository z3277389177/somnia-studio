export type RenderSubtitle = Readonly<{ startUs: number; endUs: number; text: string; text2?: string }>

/** Preserve timeline order and show every active caption, including overlaps. */
export function resolveSubtitleTextAtTime(captions: readonly RenderSubtitle[], timeUs: number, key: 'text' | 'text2' = 'text'): string {
  return captions
    .filter(caption => caption.startUs <= timeUs && timeUs < caption.endUs)
    .map(caption => caption[key])
    .filter((text): text is string => Boolean(text))
    .join('\n')
}
