import {
  fetchSiteShowcase,
  listHomepageCarouselSlides,
  listPublishedVideos,
  type CarouselSlide,
  type PublicAssetDto,
  type ShowcaseSlotContent,
} from '../api/server'

let carouselRequest: Promise<CarouselSlide[]> | null = null
let homeShowcaseRequest: Promise<ShowcaseSlotContent | null> | null = null
const publishedVideoRequests = new Map<string, Promise<PublicAssetDto[]>>()

export function loadPortalCarouselSlides(): Promise<CarouselSlide[]> {
  if (carouselRequest) return carouselRequest
  const request = listHomepageCarouselSlides().finally(() => {
    if (carouselRequest === request) carouselRequest = null
  })
  carouselRequest = request
  return request
}

// 登录态首页「精选横滑」的门面内容位；管理端未配置 LIVE 版本时返回 null。
export function loadHomeShowcase(): Promise<ShowcaseSlotContent | null> {
  if (homeShowcaseRequest) return homeShowcaseRequest
  const request = fetchSiteShowcase('home-showcase').finally(() => {
    if (homeShowcaseRequest === request) homeShowcaseRequest = null
  })
  homeShowcaseRequest = request
  return request
}

export function loadPortalPublishedVideos(
  authScope: string | null,
  limit: number,
  surface?: 'homepage',
): Promise<PublicAssetDto[]> {
  const key = `${authScope || 'anonymous'}:${limit}:${surface || 'all'}`
  const current = publishedVideoRequests.get(key)
  if (current) return current
  const request = listPublishedVideos(limit, surface).finally(() => {
    if (publishedVideoRequests.get(key) === request) publishedVideoRequests.delete(key)
  })
  publishedVideoRequests.set(key, request)
  return request
}
