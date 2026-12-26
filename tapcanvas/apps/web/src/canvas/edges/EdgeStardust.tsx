type EdgeStardustProps = {
  kind: string
  path: string
}

export function EdgeStardust({ kind, path }: EdgeStardustProps): JSX.Element | null {
  if (kind !== 'image' && kind !== 'video') return null

  return (
    <path
      className={`tc-edge-stardust tc-edge-stardust--${kind}`}
      d={path}
      pathLength={100}
      aria-hidden="true"
    />
  )
}
