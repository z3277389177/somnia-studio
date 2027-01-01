import { describe, expect, it } from 'vitest'
import { getLoginErrorMessage, getErrorMessage } from './authForm'

describe('authForm error helpers', () => {
  it('keeps the generic credential message while appending the trace code', () => {
    const error = Object.assign(new Error('账号或密码错误（追踪码：fe_full_trace_id）'), {
      status: 401,
      requestId: 'fe_full_trace_id',
    })
    expect(getLoginErrorMessage(error)).toBe('账号或密码错误（追踪码：fe_full_trace_id）')
  })

  it('keeps plain credential message when no trace id exists', () => {
    expect(getLoginErrorMessage(Object.assign(new Error('请求参数不合法'), { status: 400 }))).toBe('账号或密码错误')
    expect(getLoginErrorMessage(Object.assign(new Error('该账号尚未设置密码'), { status: 401, code: 'password_not_set' }))).toBe('该账号尚未设置密码')
    expect(getErrorMessage(new Error('失败'), '兜底')).toBe('失败')
  })
})
