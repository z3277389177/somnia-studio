import { describe, expect, it } from 'vitest'
import {
  appendTraceCode,
  formatTraceMessage,
  maskTraceCode,
  splitTraceCode,
  traceIdFromError,
} from './traceCode'

describe('traceCode', () => {
  it('masks long ids for display while keeping prefix and tail', () => {
    expect(maskTraceCode('fe_1234567890abcdef1234567890abcdef')).toBe('fe_12345…abcdef')
    expect(maskTraceCode('public-chat-turn:14da1fd220166dbd00423c86d5f01f3b2b413408fc027b507529a251e77d0952'))
      .toBe('public-chat-turn:14da1fd2…7d0952')
    expect(maskTraceCode('short-id')).toBe('short-id')
    expect(maskTraceCode('')).toBe('')
  })

  it('appends full trace id to message and splits it back without duplication', () => {
    const full = 'fe_1234567890abcdef1234567890abcdef'
    const message = appendTraceCode('下单失败', full)
    expect(message).toBe(`下单失败（追踪码：${full}）`)
    expect(appendTraceCode(message, full)).toBe(message)
    expect(splitTraceCode(message)).toEqual({ text: '下单失败', code: full })
    expect(formatTraceMessage(message)).toBe('下单失败（追踪码：fe_12345…abcdef）')
    expect(splitTraceCode('普通错误')).toEqual({ text: '普通错误', code: '' })
  })

  it('extracts trace id from errors and nested details', () => {
    expect(traceIdFromError({ requestId: 'fe_abc' })).toBe('fe_abc')
    expect(traceIdFromError({ details: { requestId: 'public-chat-turn:xyz' } })).toBe('public-chat-turn:xyz')
    expect(traceIdFromError(new Error('失败（追踪码：fe_from_message）'))).toBe('fe_from_message')
    expect(traceIdFromError(new Error('普通错误'))).toBe('')
  })
})
