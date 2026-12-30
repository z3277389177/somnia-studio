import React from 'react'
import { IconCheck, IconCopy } from '@tabler/icons-react'
import { toast } from '../toast'

type HastNode = {
  type?: string
  tagName?: string
  value?: string
  properties?: { className?: unknown }
  children?: HastNode[]
}

function collectHastText(node: HastNode | undefined): string {
  if (!node) return ''
  if (node.type === 'text') return node.value ?? ''
  return (node.children ?? []).map((child) => collectHastText(child)).join('')
}

export function readChatCodeBlockMeta(node: unknown): { code: string; language: string } | null {
  const codeNode = (node as HastNode | undefined)?.children?.find((child) => child?.tagName === 'code')
  if (!codeNode) return null
  const classNames = codeNode.properties?.className
  const classes = Array.isArray(classNames)
    ? classNames.filter((name): name is string => typeof name === 'string')
    : typeof classNames === 'string'
      ? classNames.split(/\s+/)
      : []
  const languageClass = classes.find((name) => name.startsWith('language-'))
  const raw = collectHastText(codeNode)
  return {
    code: raw.endsWith('\n') ? raw.slice(0, -1) : raw,
    language: languageClass ? languageClass.slice('language-'.length) : '',
  }
}

export function ChatCodeBlock({ code, language }: { code: string; language: string }): JSX.Element {
  const [copied, setCopied] = React.useState(false)
  const timerRef = React.useRef<number | null>(null)

  React.useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
  }, [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1500)
    } catch {
      toast('复制失败', 'error')
    }
  }

  return (
    <div className="tc-ai-chat-code-block">
      <div className="tc-ai-chat-code-block__bar">
        <span className="tc-ai-chat-code-block__lang">{language || 'text'}</span>
        <button
          type="button"
          className={`tc-ai-chat-code-block__copy${copied ? ' is-copied' : ''}`}
          aria-label={copied ? '代码已复制' : '复制代码'}
          title={copied ? '已复制' : '复制代码'}
          onClick={() => void copy()}
        >
          {copied
            ? <IconCheck size={13} stroke={2.2} aria-hidden="true" />
            : <IconCopy size={13} stroke={1.9} aria-hidden="true" />}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
      </div>
      <pre className="tc-ai-chat-code-block__pre">
        <code className={language ? `language-${language}` : undefined}>{code}</code>
      </pre>
    </div>
  )
}
