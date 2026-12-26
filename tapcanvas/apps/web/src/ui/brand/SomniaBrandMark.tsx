export function SomniaBrandMark({ size = 28, className, alt = '' }: {
  size?: number
  className?: string
  alt?: string
}): JSX.Element {
  return <img className={className} src="/somnia-favicon.svg" width={size} height={size} alt={alt} />
}
