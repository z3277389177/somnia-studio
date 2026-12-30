import React from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { IconCheck, IconCopy } from '@tabler/icons-react'
import type { Components } from 'react-markdown'
import { markdownNodeHasImage } from '../ui/chat/markdownNesting'
import { toast } from '../ui/toast'

const HOME_MARKDOWN_REMARK_PLUGINS = [remarkGfm]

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

function readCodeBlockMeta(node: unknown): { code: string; language: string } | null {
  const codeNode = (node as HastNode | undefined)?.children?.find((child) => child?.tagName === 'code')
  if (!codeNode) return null
  const classNames = codeNode.properties?.className
  const classes = Array.isArray(classNames)
    ? classNames.filter((name): name is string => typeof name === 'string')
    : typeof classNames === 'string' ? classNames.split(/\s+/) : []
  const languageClass = classes.find((name) => name.startsWith('language-'))
  const raw = collectHastText(codeNode)
  return {
    code: raw.endsWith('\n') ? raw.slice(0, -1) : raw,
    language: languageClass ? languageClass.slice('language-'.length) : '',
  }
}

function CodeBlock({ code, language }: { code: string; language: string }): JSX.Element {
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
    <div className="somnia-code-block">
      <div className="somnia-code-block__bar">
        <span className="somnia-code-block__lang">{language || 'text'}</span>
        <button
          type="button"
          className={`somnia-code-block__copy${copied ? ' is-copied' : ''}`}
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
      <pre className="somnia-code-block__pre">
        <code className={language ? `language-${language}` : undefined}>{code}</code>
      </pre>
    </div>
  )
}

function joinClassName(base: string, extra?: string): string {
  return extra ? `${base} ${extra}` : base
}

const HOME_MARKDOWN_COMPONENTS: Components = {
  p: ({ node, ...props }) => (
    markdownNodeHasImage(node)
      ? <div className="somnia-markdown__paragraph somnia-markdown__paragraph--media" {...(props as Record<string, unknown>)} />
      : <p className="somnia-markdown__paragraph" {...props} />
  ),
  a: ({ node: _node, ...props }) => (
    <a className="somnia-markdown__link" target="_blank" rel="noopener noreferrer" {...props} />
  ),
  strong: ({ node: _node, ...props }) => <strong className="somnia-markdown__strong" {...props} />,
  em: ({ node: _node, ...props }) => <em className="somnia-markdown__emphasis" {...props} />,
  del: ({ node: _node, ...props }) => <del className="somnia-markdown__strike" {...props} />,
  blockquote: ({ node: _node, ...props }) => <blockquote className="somnia-markdown__blockquote" {...props} />,
  ul: ({ node: _node, className, ...props }) => (
    <ul className={joinClassName('somnia-markdown__list somnia-markdown__list--unordered', className)} {...props} />
  ),
  ol: ({ node: _node, className, ...props }) => (
    <ol className={joinClassName('somnia-markdown__list somnia-markdown__list--ordered', className)} {...props} />
  ),
  li: ({ node: _node, className, ...props }) => (
    <li className={joinClassName('somnia-markdown__list-item', className)} {...props} />
  ),
  h1: ({ node: _node, ...props }) => <h1 className="somnia-markdown__heading somnia-markdown__heading--h1" {...props} />,
  h2: ({ node: _node, ...props }) => <h2 className="somnia-markdown__heading somnia-markdown__heading--h2" {...props} />,
  h3: ({ node: _node, ...props }) => <h3 className="somnia-markdown__heading somnia-markdown__heading--h3" {...props} />,
  h4: ({ node: _node, ...props }) => <h4 className="somnia-markdown__heading somnia-markdown__heading--h4" {...props} />,
  h5: ({ node: _node, ...props }) => <h5 className="somnia-markdown__heading somnia-markdown__heading--h5" {...props} />,
  h6: ({ node: _node, ...props }) => <h6 className="somnia-markdown__heading somnia-markdown__heading--h6" {...props} />,
  hr: ({ node: _node, ...props }) => <hr className="somnia-markdown__divider" {...props} />,
  code: ({ node: _node, className, ...props }) => (
    <code className={joinClassName('somnia-markdown__inline-code', className)} {...props} />
  ),
  pre: ({ node, children: _children, ...props }) => {
    const meta = readCodeBlockMeta(node)
    if (!meta) return <pre className="somnia-markdown__pre" {...props} />
    return <CodeBlock code={meta.code} language={meta.language} />
  },
  table: ({ node: _node, ...props }) => (
    <div className="somnia-markdown__table-scroll">
      <table className="somnia-markdown__table" {...props} />
    </div>
  ),
  thead: ({ node: _node, ...props }) => <thead className="somnia-markdown__table-head" {...props} />,
  tbody: ({ node: _node, ...props }) => <tbody className="somnia-markdown__table-body" {...props} />,
  tr: ({ node: _node, ...props }) => <tr className="somnia-markdown__table-row" {...props} />,
  th: ({ node: _node, ...props }) => <th className="somnia-markdown__table-cell somnia-markdown__table-cell--head" {...props} />,
  td: ({ node: _node, ...props }) => <td className="somnia-markdown__table-cell somnia-markdown__table-cell--body" {...props} />,
  img: ({ node: _node, src, alt, ...props }) => (
    <img className="somnia-markdown__image" loading="lazy" src={src} alt={alt ?? ''} {...props} />
  ),
}

export function HomeMarkdown({ content }: { content: string }): JSX.Element {
  return (
    <div className="somnia-markdown">
      <ReactMarkdown remarkPlugins={HOME_MARKDOWN_REMARK_PLUGINS} components={HOME_MARKDOWN_COMPONENTS}>
        {content}
      </ReactMarkdown>
    </div>
  )
}
