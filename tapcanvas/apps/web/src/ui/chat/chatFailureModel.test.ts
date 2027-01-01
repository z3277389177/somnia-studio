import { describe, expect, it } from 'vitest'
import { extractChatRequestId, normalizeChatRequestId, resolveChatFailureCard } from './chatFailureModel'

describe('chatFailureModel', () => {
  it('splits a failed turn reply into title, reason and masked request id', () => {
    const model = resolveChatFailureCard({
      role: 'assistant',
      kind: 'error',
      logicalTaskStatus: 'failed',
      content: '小 T 当前回合失败：本轮回复未通过交付校验，请稍后重试（请求 ID：public-chat-turn:14da1fd2…7d0952）',
      turnVerdict: { status: 'failed', reasons: ['deepseek_harness_provider_error'] },
    })
    expect(model).toEqual({
      tone: 'error',
      title: '本轮执行失败',
      reason: '本轮回复未通过交付校验，请稍后重试',
      detail: '',
      requestId: 'public-chat-turn:14da1fd2…7d0952',
    })
  })

  it('keeps technical detail lines and masks a raw request id', () => {
    const model = resolveChatFailureCard({
      role: 'assistant',
      kind: 'error',
      content: '（错误）模型服务暂时不可用，请稍后重试\ncode=deepseek_harness_provider_error\nrequestId: public-chat-turn:14da1fd220166dbd00423c86d5f01f3b2b413408fc027b507529a251e77d0952',
    })
    expect(model?.reason).toBe('模型服务暂时不可用，请稍后重试')
    expect(model?.detail).toContain('code=deepseek_harness_provider_error')
    expect(model?.requestId).toBe('public-chat-turn:14da1fd2…7d0952')
  })

  it('falls back to the verdict summary for placeholder failures', () => {
    const model = resolveChatFailureCard({
      role: 'assistant',
      kind: 'error',
      logicalTaskStatus: 'failed',
      content: '本轮执行失败，未返回可用回复。',
    }, '执行失败：模型服务响应超时，请稍后重试')
    expect(model?.reason).toBe('模型服务响应超时，请稍后重试')
  })

  it('renders cancelled replies as a neutral stop card', () => {
    const model = resolveChatFailureCard({
      role: 'assistant',
      kind: 'error',
      logicalTaskStatus: 'cancelled',
      content: '已中断本次对话。',
    })
    expect(model).toMatchObject({
      tone: 'cancelled',
      title: '本轮已停止',
      reason: '已中断本次对话。',
    })
  })

  it('does not replace substantive assistant content when a verdict failed', () => {
    expect(resolveChatFailureCard({
      role: 'assistant',
      logicalTaskStatus: 'failed',
      turnVerdict: { status: 'failed', reasons: ['diagnostic_flags_present'] },
      content: '## 分镜方案\n\n| 镜头 | 画面 |\n| --- | --- |\n| 1 | 街道 |',
    })).toBeNull()
  })

  it('prefers full trace id and turn id when provided by the response trace', () => {
    const full = 'public-chat-turn:14da1fd220166dbd00423c86d5f01f3b2b413408fc027b507529a251e77d0952'
    const model = resolveChatFailureCard({
      role: 'assistant',
      kind: 'error',
      logicalTaskStatus: 'failed',
      content: '本轮执行失败：模型服务暂时不可用（追踪码：fe_1234567890abcdef1234567890abcdef）',
      traceRequestId: 'fe_1234567890abcdef1234567890abcdef',
      turnId: full,
    })
    expect(model?.requestId).toBe('fe_12345…abcdef')
    expect(model?.rawRequestId).toBe('fe_1234567890abcdef1234567890abcdef')
    expect(model?.turnId).toBe('public-chat-turn:14da1fd2…7d0952')
    expect(model?.rawTurnId).toBe(full)
    expect(model?.reason).toBe('模型服务暂时不可用')
  })

  it('ignores user messages and extracts inline request ids', () => {
    expect(resolveChatFailureCard({ role: 'user', kind: 'error', content: '（错误）对话流异常结束' })).toBeNull()
    expect(extractChatRequestId('执行失败（请求 ID：public-chat-turn:bc8fc08a…11f4b5）'))
      .toBe('public-chat-turn:bc8fc08a…11f4b5')
    expect(normalizeChatRequestId('public-chat-turn:14da1fd220166dbd00423c86d5f01f3b2'))
      .toBe('public-chat-turn:14da1fd2…01f3b2')
  })
})
