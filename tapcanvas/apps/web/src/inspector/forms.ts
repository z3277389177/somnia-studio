export function defaultsFor(kind?: string) {
  switch (kind) {
    case 'composeVideo':
    case 'storyboard':
      return { storyboard: '', duration: 30, fps: 24, remixTargetId: undefined }
    case 'subtitleAlign':
      return { audioUrl: '', transcript: '' }
    default:
      return {}
  }
}
