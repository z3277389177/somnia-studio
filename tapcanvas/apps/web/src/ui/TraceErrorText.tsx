import React from 'react'
import { IconCheck, IconCopy } from '@tabler/icons-react'
import { TRACE_CODE_LABEL, maskTraceCode, splitTraceCode } from '../utils/traceCode'
import { toast } from './toast'
import './TraceErrorText.css'

function TraceChip({ label, value }: { label: string; value: string }): JSX.Element {
  const [copied, setCopied] = React.useState(false)
  const timerRef = React.useRef<number | null>(null)

  React.useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
  }, [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      toast(`${TRACE_CODE_LABEL}已复制`, 'success')
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1500)
    } catch {
      toast('复制失败', 'error')
    }
  }

  return (
    <span className="tc-trace-code" title={value}>
      <span>{label} {maskTraceCode(value)}</span>
      <button
        type="button"
        className="tc-trace-code__copy"
        aria-label={copied ? `${label}已复制` : `复制${label}`}
        title={copied ? '已复制' : `复制${label}`}
        onClick={(event) => {
          event.stopPropagation()
          void copy()
        }}
      >
        {copied
          ? <IconCheck size={12} stroke={2.2} aria-hidden="true" />
          : <IconCopy size={12} stroke={1.9} aria-hidden="true" />}
      </button>
    </span>
  )
}

/** 行内错误文案：正文 + 简明追踪码 + 一键复制（复制完整 ID）；可选展示小T回合 turnId。 */
export function TraceErrorText({
  message,
  className,
  traceCode,
  turnId,
}: {
  message: string
  className?: string
  traceCode?: string
  turnId?: string
}): JSX.Element {
  const split = splitTraceCode(message)
  const code = split.code || (traceCode || '').trim()
  const text = split.code
    ? split.text
    : (traceCode ? message.replace(/\s*[（(]\s*请求\s*ID\s*[：:][^）)\n]*[）)]\s*$/i, '').trim() : message)
  const showTurn = Boolean(turnId && turnId !== code)
  if (!code && !showTurn) {
    return <span className={className} role="alert">{message}</span>
  }
  return (
    <span className={className} role="alert">
      {text}
      {text && code ? ' ' : null}
      {code ? <TraceChip label={TRACE_CODE_LABEL} value={code} /> : null}
      {showTurn ? (
        <>
          {code ? ' ' : null}
          <TraceChip label="回合 ID" value={String(turnId)} />
        </>
      ) : null}
    </span>
  )
}
