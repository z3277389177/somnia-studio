import { getChatSessionConversationScope } from './chatSessionKey'

const CHAT_SESSION_TITLE_STORE_KEY = 'tc-chat-session-titles-v1'
const CHAT_SESSION_LANGUAGE_MODEL_STORE_KEY = 'tc-chat-session-language-models-v2'
const CHAT_SESSION_STORE_LIMIT = 200

type StringStore = Record<string, string>

export type ChatSessionTitleGenerationState = {
  key: string
  state: 'idle' | 'generating' | 'succeeded' | 'failed' | 'unavailable'
}

export type SessionTitleLlmRequest = {
  purpose: 'conversation_title'
  model: string
  systemPrompt: string
  userPrompt: string
  temperature: number
  maxTokens: number
}

export function isSessionTitleEligibleAssistantMessage(message: {
  role: string
  content: string
  phase?: string
  kind?: string
  logicalTaskStatus?: string
}): boolean {
  return message.role === 'assistant' &&
    message.phase === 'final' &&
    message.kind === 'result' &&
    message.logicalTaskStatus === 'succeeded' &&
    message.content.trim().length > 0
}

function readStringStore(storageKey: string): StringStore {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const store: StringStore = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string' && value.trim()) store[key] = value.trim()
    }
    return store
  } catch {
    return {}
  }
}

function writeStringStoreValue(
  storageKey: string,
  entryKey: string,
  value: string,
  overwrite: boolean,
): void {
  if (typeof window === 'undefined') return
  const key = entryKey.trim()
  const normalizedValue = value.trim()
  if (!key || !normalizedValue) return
  try {
    const store = readStringStore(storageKey)
    if (!overwrite && store[key]) return
    store[key] = normalizedValue
    const keys = Object.keys(store)
    if (keys.length > CHAT_SESSION_STORE_LIMIT) {
      for (const drop of keys.slice(0, keys.length - CHAT_SESSION_STORE_LIMIT)) delete store[drop]
    }
    window.localStorage.setItem(storageKey, JSON.stringify(store))
  } catch {
    // Storage failure must not mutate the model request or generate a substitute title.
  }
}

export function readChatSessionTitle(key: string): string {
  const normalizedKey = key.trim()
  if (!normalizedKey) return ''
  const stored = readStringStore(CHAT_SESSION_TITLE_STORE_KEY)[normalizedKey] || ''
  return stored ? sanitizeSessionTitle(stored) : ''
}

export function writeChatSessionTitle(key: string, title: string): void {
  writeStringStoreValue(CHAT_SESSION_TITLE_STORE_KEY, key, sanitizeSessionTitle(title), true)
}

export function readChatSessionLanguageModel(key: string): string {
  const normalizedKey = getChatSessionConversationScope(key)
  return normalizedKey
    ? readStringStore(CHAT_SESSION_LANGUAGE_MODEL_STORE_KEY)[normalizedKey] || ''
    : ''
}

/**
 * Bind once to the stable conversation identity. Lane and skill suffixes may
 * change within one conversation and must not fork its first-turn provenance.
 */
export function bindChatSessionLanguageModel(key: string, model: string): void {
  writeStringStoreValue(
    CHAT_SESSION_LANGUAGE_MODEL_STORE_KEY,
    getChatSessionConversationScope(key),
    model,
    false,
  )
}

export function shouldBindChatSessionLanguageModel(
  messages: readonly { role: string; content: string }[],
): boolean {
  return !messages.some(
    (message) => message.role === 'user' && message.content.trim().length > 0,
  )
}

export function reconcileChatSessionTitleGenerationState(
  current: ChatSessionTitleGenerationState,
  nextKey: string,
): ChatSessionTitleGenerationState {
  const normalizedNextKey = nextKey.trim()
  const nextScope = getChatSessionConversationScope(normalizedNextKey)
  if (!nextScope || getChatSessionConversationScope(current.key) !== nextScope) {
    return { key: normalizedNextKey, state: 'idle' }
  }
  return { key: normalizedNextKey, state: current.state }
}

const STRUCTURED_TITLE_FIELDS = ['title', 'text', 'reply', 'content', 'message', 'answer', 'output'] as const
const MAX_STRUCTURED_TITLE_DEPTH = 3

function stripTitleCodeFence(raw: string): string {
  const trimmed = raw.trim()
  const fenced = trimmed.match(/^```(?:json|JSON)?\s*([\s\S]*?)\s*```$/)
  return (fenced ? fenced[1] : trimmed).trim()
}

function looksLikeStructuredJson(text: string): boolean {
  return text.startsWith('{') || text.startsWith('[')
}

function parseStructuredTitleValue(raw: string): unknown {
  const candidate = stripTitleCodeFence(raw)
  if (!candidate || !looksLikeStructuredJson(candidate)) return null
  try {
    return JSON.parse(candidate)
  } catch {
    const start = candidate.indexOf('{')
    const end = candidate.lastIndexOf('}')
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1))
      } catch {
        // fall through to loose string-field extraction
      }
    }
    const fieldMatch = /"(?:title|text|reply|content|message|answer|output)"\s*:\s*"((?:\\.|[^"\\])*)"/.exec(candidate)
    if (fieldMatch) {
      try {
        return { text: JSON.parse(`"${fieldMatch[1]}"`) }
      } catch {
        return null
      }
    }
    return null
  }
}

function extractStructuredTitleText(value: unknown, depth = 0): string {
  if (depth > MAX_STRUCTURED_TITLE_DEPTH || value == null) return ''
  if (typeof value === 'string') {
    const text = stripTitleCodeFence(value)
    if (!text) return ''
    if (looksLikeStructuredJson(text)) {
      const parsed = parseStructuredTitleValue(text)
      return parsed !== null ? extractStructuredTitleText(parsed, depth + 1) : ''
    }
    return text
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = extractStructuredTitleText(item, depth + 1)
      if (text) return text
    }
    return ''
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    for (const field of STRUCTURED_TITLE_FIELDS) {
      if (!(field in record)) continue
      const text = extractStructuredTitleText(record[field], depth + 1)
      if (text) return text
    }
  }
  return ''
}

function resolveSessionTitleText(raw: string): string {
  const text = stripTitleCodeFence(raw)
  if (!text) return ''
  if (!looksLikeStructuredJson(text)) return text
  const parsed = parseStructuredTitleValue(text)
  return parsed !== null ? extractStructuredTitleText(parsed) : ''
}

export function sanitizeSessionTitle(raw: string): string {
  const source = resolveSessionTitleText(raw)
  const cleaned = source
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/^(标题|title)\s*[:：]\s*/i, '')
    .replace(/^[`*_~#>]+/, '')
    .replace(/[`*_~#>]+$/, '')
    .replace(/^["'「『《【\[(（\s]+/, '')
    .replace(/["'」』》】\])）\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return ''
  if (looksLikeStructuredJson(cleaned) || /"mode"\s*:\s*"reply"/.test(cleaned)) return ''
  return cleaned.length > 18 ? `${cleaned.slice(0, 18)}…` : cleaned
}

export function buildSessionTitleLlmRequest(input: {
  model: string
  userText: string
  assistantText: string
}): SessionTitleLlmRequest {
  const model = input.model.trim()
  if (!model) throw new Error('会话标题缺少首轮语言模型事实')
  return {
    purpose: 'conversation_title',
    model,
    systemPrompt:
      '你是会话标题助手。根据用户与助手的对话，用简体中文生成一个不超过12个字、能概括主题的短标题。只输出标题本身，禁止引号、标点、前缀或任何解释。',
    userPrompt: `用户：${input.userText.trim().slice(0, 400)}\n助手：${input.assistantText.trim().slice(0, 400)}`,
    temperature: 0.3,
    maxTokens: 32,
  }
}
