import { afterEach, describe, expect, it, vi } from 'vitest'
import { getLoginErrorMessage } from '../auth/authForm'
import { loginWithCredentials } from './server'

function stubLoginResponse(status: number, body: unknown): void {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })))
}

async function loginFailure(username: string, password: string): Promise<unknown> {
  return loginWithCredentials(username, password).catch((reason: unknown) => reason)
}

describe('loginWithCredentials', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('signs in over the session cookie endpoint', async () => {
    stubLoginResponse(200, { authenticated: true, user: { sub: 'user-1', login: 'admin' } })

    await expect(loginWithCredentials('admin', '123456')).resolves.toMatchObject({
      authenticated: true,
      user: { login: 'admin' },
    })
  })

  it.each([
    [400, { error: '请求参数不合法' }],
    [401, { success: false, error: '账号或密码错误' }],
    [401, {}],
  ])('lets the sign-in form show a wrong account or password for an unlabelled %i response', async (status, body) => {
    stubLoginResponse(status, body)

    expect(getLoginErrorMessage(await loginFailure('admin', '12345'))).toBe('账号或密码错误')
  })

  it('keeps the server explanation for failures that carry a reason code', async () => {
    stubLoginResponse(401, { success: false, error: '该账号尚未设置密码', code: 'password_not_set' })

    expect(getLoginErrorMessage(await loginFailure('creator', '123456'))).toBe('该账号尚未设置密码')
  })
})
