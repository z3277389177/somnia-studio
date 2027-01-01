import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'

const toastMock = vi.hoisted(() => vi.fn())
vi.mock('./toast', () => ({ toast: toastMock }))

import { TraceErrorText } from './TraceErrorText'
import { ChatFailureCard } from './chat/ChatFailureCard'

const FULL_ID = 'fe_1234567890abcdef1234567890abcdef'
const TURN_ID = 'public-chat-turn:14da1fd220166dbd00423c86d5f01f3b2b413408fc027b507529a251e77d0952'

function installClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  return writeText
}

describe('trace code copy surfaces', () => {
  afterEach(() => {
    cleanup()
    toastMock.mockClear()
  })

  it('inline error shows masked trace code and copies the full request id', async () => {
    const writeText = installClipboard()
    const { container, getByLabelText } = render(
      <TraceErrorText message={`下单失败（追踪码：${FULL_ID}）`} />,
    )
    expect(container.textContent).toContain('下单失败')
    expect(container.textContent).toContain('追踪码 fe_12345…abcdef')
    expect(container.textContent).not.toContain(FULL_ID)
    fireEvent.click(getByLabelText('复制追踪码'))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(FULL_ID))
    await waitFor(() => expect(toastMock).toHaveBeenCalledWith('追踪码已复制', 'success'))
  })

  it('renders the turn id chip when it differs from the trace code', () => {
    const { container } = render(
      <TraceErrorText message="执行失败" traceCode={FULL_ID} turnId={TURN_ID} />,
    )
    expect(container.textContent).toContain('追踪码 fe_12345…abcdef')
    expect(container.textContent).toContain('回合 ID public-chat-turn:14da1fd2…7d0952')
  })

  it('failure card always shows trace rows and copies full ids', async () => {
    const writeText = installClipboard()
    const { container, getByLabelText } = render(
      <ChatFailureCard
        model={{
          tone: 'error',
          title: '本轮执行失败',
          reason: '模型服务暂时不可用，请稍后重试',
          detail: '',
          requestId: 'fe_12345…abcdef',
          rawRequestId: FULL_ID,
          turnId: 'public-chat-turn:14da1fd2…7d0952',
          rawTurnId: TURN_ID,
        }}
      />,
    )
    expect(container.textContent).toContain('fe_12345…abcdef')
    expect(container.textContent).toContain('回合 ID')
    fireEvent.click(getByLabelText('复制追踪码'))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(FULL_ID))
    await waitFor(() => expect(toastMock).toHaveBeenCalledWith('追踪码已复制', 'success'))
  })
})
