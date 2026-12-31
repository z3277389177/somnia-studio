export const loadNeoHomePage = () => import('./NeoHomePage')
export const loadNeoTvPage = () => import('./NeoTvPage')
export const loadCanvasHubPage = () => import('./CanvasHubPage')
export const loadAssetLibraryPage = () => import('./AssetLibraryPage')
export const loadWorldPage = () => import('./WorldPage')
export const loadSkillPortalPage = () => import('./SkillPortalPage')
export const loadPromptLibraryPage = () => import('./PromptLibraryPage')
export const loadPromptDetailPage = () => import('./PromptDetailPage')
export const loadVoiceLibraryPage = () => import('./VoiceLibraryPage')
export const loadMemoryPage = () => import('./MemoryPage')

export type PortalModuleRoute = 'home' | 'neo-tv' | 'prompts' | 'projects' | 'skills' | 'assets' | 'world' | 'voices' | 'memory'

export function preloadPortalRoute(route: PortalModuleRoute): Promise<unknown> {
  if (route === 'home') return loadNeoHomePage()
  if (route === 'neo-tv') return loadNeoTvPage()
  if (route === 'prompts') return loadPromptLibraryPage()
  if (route === 'skills') return loadSkillPortalPage()
  if (route === 'assets') return loadAssetLibraryPage()
  if (route === 'world') return loadWorldPage()
  if (route === 'voices') return loadVoiceLibraryPage()
  if (route === 'memory') return loadMemoryPage()
  return loadCanvasHubPage()
}
