import { describe, expect, it } from 'vitest'
import { resolvePortalAuthEntry, resolvePortalPageRoute } from './PortalRouter'

describe('resolvePortalPageRoute', () => {
  it('routes the asset library at /assets only', () => {
    expect(resolvePortalPageRoute('/assets')).toBe('asset-library')
    expect(resolvePortalPageRoute('/assets/')).toBe('asset-library')
    expect(resolvePortalPageRoute('/assets/image-1')).toBeNull()
    expect(resolvePortalPageRoute('/asset')).toBeNull()
  })

  it('keeps /canvas as the only project-library route', () => {
    expect(resolvePortalPageRoute('/canvas')).toBe('canvas-hub')
    expect(resolvePortalPageRoute('/canvas/')).toBe('canvas-hub')
    expect(resolvePortalPageRoute('/workflows')).toBeNull()
    expect(resolvePortalPageRoute('/workflows/')).toBeNull()
  })

  it('keeps the exact /projects route assigned to Neo TV', () => {
    expect(resolvePortalPageRoute('/projects')).toBe('neo-tv')
    expect(resolvePortalPageRoute('/projects/')).toBe('neo-tv')
    expect(resolvePortalPageRoute('/projects/project-1')).toBeNull()
  })

  it('routes the prompt library and individual prompt pages through the portal runtime', () => {
    expect(resolvePortalPageRoute('/prompts')).toBe('prompts')
    expect(resolvePortalPageRoute('/prompts/')).toBe('prompts')
    expect(resolvePortalPageRoute('/prompts/prompt-1')).toBe('prompt-detail')
    expect(resolvePortalPageRoute('/prompts/prompt-1/extra')).toBeNull()
  })

  it('routes the character & world workbench at /world only', () => {
    expect(resolvePortalPageRoute('/world')).toBe('world')
    expect(resolvePortalPageRoute('/world/')).toBe('world')
    expect(resolvePortalPageRoute('/world/extra')).toBeNull()
    expect(resolvePortalPageRoute('/worlds')).toBeNull()
  })

  it('opens the login overlay view for the auth entry routes without falling through to the workspace', () => {
    expect(resolvePortalAuthEntry('/login')).toBe('login')
    expect(resolvePortalAuthEntry('/register/')).toBe('register')
    expect(resolvePortalAuthEntry('/forgot-password')).toBe('forgot')
    expect(resolvePortalAuthEntry('/signin')).toBeNull()
    expect(resolvePortalAuthEntry('/register/other')).toBeNull()

    for (const pathname of ['/login', '/register', '/forgot-password']) {
      expect(resolvePortalPageRoute(pathname)).toBe('home')
    }
    expect(resolvePortalPageRoute('/login/other')).toBeNull()
  })

  it('falls back to the portal home for the retired /voices bookmark instead of a 404', () => {
    expect(resolvePortalPageRoute('/voices')).toBe('home')
    expect(resolvePortalPageRoute('/voices/')).toBe('home')
    expect(resolvePortalPageRoute('/voices/other')).toBeNull()
  })
})
