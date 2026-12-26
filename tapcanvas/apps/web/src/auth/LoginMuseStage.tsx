import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { IconPhoto, IconPlayerPause, IconPlayerPlay, IconSparkles, IconTextCaption, IconTimeline } from '@tabler/icons-react'

const ASSET_BASE = `${import.meta.env.BASE_URL}brand/auth-stage/`
export const LOGIN_STAGE_POSTER = `${ASSET_BASE}tide-poster.webp`
const SHOTS = ['潮汐线', '日环升起', '暮色余晖']

type Point = { x: number; y: number }
type Wire = { from: Point; to: Point; vertical?: boolean }

function wirePath({ from, to, vertical }: Wire): string {
  const midX = (from.x + to.x) / 2
  const midY = (from.y + to.y) / 2
  const controls = vertical
    ? `${from.x} ${midY}, ${to.x} ${midY}`
    : `${midX} ${from.y}, ${midX} ${to.y}`
  return `M ${from.x} ${from.y} C ${controls}, ${to.x} ${to.y}`
}

function StageWires({ wires }: { wires: Wire[] }): JSX.Element {
  return (
    <svg className="tc-login-muse__wires" aria-hidden="true">
      {wires.map((wire, index) => {
        const path = wirePath(wire)
        return (
          <g key={index} className={wire.vertical ? 'tc-login-muse__wire--gold' : undefined}>
            <path className="tc-login-muse__wire-glow" d={path} />
            <path className="tc-login-muse__wire" d={path} />
            <path className="tc-login-muse__wire-signal" pathLength={100} d={path} />
            <circle cx={wire.from.x} cy={wire.from.y} r={3.4} />
            <circle cx={wire.to.x} cy={wire.to.y} r={3.4} />
          </g>
        )
      })}
    </svg>
  )
}

function DefaultVideoPreview(): JSX.Element {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)

  if (failed) return <img className="tc-login-muse__poster" src={LOGIN_STAGE_POSTER} alt="" />

  const togglePlayback = (): void => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) void video.play().catch(() => {})
    else video.pause()
  }

  return (
    <>
      <video
        ref={videoRef}
        className="tc-login__video tc-login-muse__video"
        src={`${ASSET_BASE}tide-loop.mp4`}
        poster={LOGIN_STAGE_POSTER}
        autoPlay
        loop
        muted
        playsInline
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => setFailed(true)}
        aria-label="暮色海岸成片预览"
      />
      <button
        type="button"
        className="tc-login-muse__play"
        aria-label={playing ? '暂停成片预览' : '播放成片预览'}
        onClick={togglePlayback}
        data-playing={playing}
      >
        {playing ? <IconPlayerPause size={15} /> : <IconPlayerPlay size={15} />}
      </button>
    </>
  )
}

export function LoginMuseStage({ preview, reducedMotion }: { preview?: ReactNode; reducedMotion: boolean }): JSX.Element {
  const graphRef = useRef<HTMLDivElement>(null)
  const referenceRef = useRef<HTMLDivElement>(null)
  const promptRef = useRef<HTMLDivElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const timelineRef = useRef<HTMLDivElement>(null)
  const [wires, setWires] = useState<Wire[]>([])

  useLayoutEffect(() => {
    const graph = graphRef.current
    const reference = referenceRef.current
    const prompt = promptRef.current
    const previewNode = previewRef.current
    const timeline = timelineRef.current
    if (!graph || !reference || !prompt || !previewNode || !timeline) return

    // 从卡片边缘取锚点，使容器缩放和提示词换行时曲线仍与卡片对齐。
    const measure = (): void => {
      const origin = graph.getBoundingClientRect()
      const anchor = (node: HTMLElement, x: number, y: number): Point => {
        const box = node.getBoundingClientRect()
        return { x: box.left - origin.left + box.width * x, y: box.top - origin.top + box.height * y }
      }
      setWires([
        { from: anchor(reference, 1, 0.53), to: anchor(previewNode, 0, 0.34) },
        { from: anchor(prompt, 1, 0.53), to: anchor(previewNode, 0, 0.72) },
        { from: anchor(previewNode, 0.68, 1), to: anchor(timeline, 0.75, 0), vertical: true },
      ])
    }

    measure()
    if (typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(measure)
    for (const node of [graph, reference, prompt, previewNode, timeline]) observer.observe(node)
    return () => observer.disconnect()
  }, [])

  return (
    <div className="tc-login-muse">
      <div className="tc-login-muse__stars tc-stardust-pattern" aria-hidden="true" />
      <div className="tc-login-muse__graph" ref={graphRef}>
        <div className="tc-login-muse__sources" aria-hidden="true">
          <div className="tc-login-muse__node" ref={referenceRef}>
            <div className="tc-login-muse__label"><IconPhoto size={15} />参考图</div>
            <img className="tc-login-muse__reference" src={`${ASSET_BASE}tide-reference.webp`} alt="" />
          </div>
          <div className="tc-login-muse__node" ref={promptRef}>
            <div className="tc-login-muse__label"><IconTextCaption size={15} />创作提示</div>
            <p>镜头掠过潮水，让暖金日环照亮暮色中的黑岩海岸。</p>
          </div>
        </div>
        <div className="tc-login-muse__output">
          <div className="tc-login-muse__node tc-login-muse__node--preview" ref={previewRef}>
            <div className="tc-login-muse__label"><IconSparkles size={16} />Muse 视频预览</div>
            <div className="tc-login-muse__screen">
              {preview ?? (reducedMotion
                ? <img className="tc-login-muse__poster" src={LOGIN_STAGE_POSTER} alt="" />
                : <DefaultVideoPreview />)}
            </div>
          </div>
          <div className="tc-login-muse__node tc-login-muse__node--timeline" ref={timelineRef}>
            <div className="tc-login-muse__label"><IconTimeline size={15} />镜头时间线</div>
            <div className="tc-login-muse__stills">
              {SHOTS.map((shot, index) => (
                <img key={shot} src={`${ASSET_BASE}tide-shot-${index + 1}.webp`} alt={shot} />
              ))}
            </div>
          </div>
        </div>
        <StageWires wires={wires} />
      </div>
      <p className="tc-login-muse__headline">从一句话灵感，<br />到<span>电影级成片</span>。</p>
    </div>
  )
}
