// @vitest-environment jsdom

import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RouteEntrypoint from './RouteEntrypoint'

vi.mock('./utils/mediaPlayback', () => ({
	installPageMediaLifecycle: () => () => undefined,
}))

vi.mock('./runtime/PricingRuntime', async () => {
	const ReactModule = await import('react')
	return {
		default: () => ReactModule.createElement('div', { className: 'pricing-runtime-probe' }, 'pricing-runtime-ready'),
	}
})

vi.mock('./portal/portalRouteModules', async () => {
	const ReactModule = await import('react')
	const { useMantineTheme } = await import('@mantine/core')
	const MantineContextProbe = (): React.ReactElement => {
		useMantineTheme()
		return ReactModule.createElement('div', { className: 'mantine-context-probe' }, 'mantine-context-ready')
	}
	const loadProbe = async () => ({ default: MantineContextProbe })
	// 首页经 HomeRoute 直接渲染 PortalRouter（不经 PortalRuntime），探针只确认落到首页路由。
	const loadHomeProbe = async () => ({ default: () => ReactModule.createElement('div', { className: 'home-route-probe' }, 'home-route-ready') })
	return {
		loadAssetLibraryPage: loadProbe,
		loadWorldPage: loadProbe,
		loadCanvasHubPage: loadProbe,
		loadNeoHomePage: loadHomeProbe,
		loadNeoTvPage: loadProbe,
		loadSkillPortalPage: loadProbe,
		loadPromptLibraryPage: loadProbe,
		loadPromptDetailPage: loadProbe,
		loadMemoryPage: loadProbe,
	}
})

Object.defineProperty(window, 'matchMedia', {
	configurable: true,
	value: vi.fn((query: string): MediaQueryList => ({
		matches: false,
		media: query,
		onchange: null,
		addListener: vi.fn(),
		removeListener: vi.fn(),
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
		dispatchEvent: vi.fn(() => false),
	})),
})

describe('RouteEntrypoint', () => {
	beforeEach(() => window.history.replaceState({}, '', '/neo-tv'))
	afterEach(() => cleanup())

	it('provides Mantine context to portal routes', async () => {
		render(React.createElement(RouteEntrypoint))

		expect(await screen.findByText('mantine-context-ready', {}, { timeout: 10_000 })).not.toBeNull()
	}, 15_000)

	it('wraps the asset library in the same portal runtime', async () => {
		window.history.replaceState({}, '', '/assets')
		render(React.createElement(RouteEntrypoint))

		expect(await screen.findByText('mantine-context-ready', {}, { timeout: 10_000 })).not.toBeNull()
	}, 15_000)

	it('lazy-loads the standalone pricing runtime at /pricing', async () => {
		window.history.replaceState({}, '', '/pricing')
		render(React.createElement(RouteEntrypoint))

		expect(await screen.findByText('pricing-runtime-ready', {}, { timeout: 10_000 })).not.toBeNull()
	}, 15_000)

	it('renders a clean 404 for unknown portal paths instead of falling through to the workspace', async () => {
		window.history.replaceState({}, '', '/projetcs')
		render(React.createElement(RouteEntrypoint))

		expect(screen.getByRole('main', { name: '页面不存在' })).not.toBeNull()
		expect(screen.getByRole('button', { name: '返回首页' })).not.toBeNull()
		expect(screen.getByRole('button', { name: '我的画布' })).not.toBeNull()
	})

	it('falls back to the portal home when opening the retired /voices bookmark', async () => {
		window.history.replaceState({}, '', '/voices')
		render(React.createElement(RouteEntrypoint))

		expect(await screen.findByText('home-route-ready', {}, { timeout: 10_000 })).not.toBeNull()
		expect(window.location.pathname).toBe('/home')
		expect(screen.queryByRole('main', { name: '页面不存在' })).toBeNull()
	}, 15_000)

	it('also accepts the trailing slash form of /pricing/', async () => {
		window.history.replaceState({}, '', '/pricing/')
		render(React.createElement(RouteEntrypoint))

		expect(await screen.findByText('pricing-runtime-ready', {}, { timeout: 10_000 })).not.toBeNull()
	}, 15_000)
})
