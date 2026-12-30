import React from 'react'
import {
  fetchHomepageDecoration,
  EMPTY_HOMEPAGE_DECORATION,
  type CarouselSlide,
  type HomepageDecoration,
  type ProjectDto,
  type PublicAssetDto,
} from '../api/server'
import { useProjectLibrary } from './useProjectLibrary'
import { loadPortalCarouselSlides, loadPortalPublishedVideos } from './portalDataLoader'

function resolveErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message.trim() : fallback
}

export type NeoTvData = {
  projects: ProjectDto[]
  projectCovers: Record<string, string>
  projectsLoading: boolean
  projectsError: string
  slides: CarouselSlide[]
  slidesLoading: boolean
  slidesError: string
  decoration: HomepageDecoration
  decorationLoading: boolean
  decorationError: string
  videos: PublicAssetDto[]
  videosLoading: boolean
  videosError: string
  updateVideoFavorite: (assetId: string, favorited: boolean) => void
  createProject: (name: string) => Promise<ProjectDto>
  registerProject: (project: ProjectDto) => void
  unregisterProject: (projectId: string) => void
  reloadProjects: () => void
}

export function useNeoTvData(authToken: string | null): NeoTvData {
  const projectLibrary = useProjectLibrary(authToken, 18)
  const [slides, setSlides] = React.useState<CarouselSlide[]>([])
  const [slidesLoading, setSlidesLoading] = React.useState(true)
  const [slidesError, setSlidesError] = React.useState('')
  const [decoration, setDecoration] = React.useState<HomepageDecoration>(EMPTY_HOMEPAGE_DECORATION)
  const [decorationLoading, setDecorationLoading] = React.useState(true)
  const [decorationError, setDecorationError] = React.useState('')
  const [videos, setVideos] = React.useState<PublicAssetDto[]>([])
  const [videosLoading, setVideosLoading] = React.useState(true)
  const [videosError, setVideosError] = React.useState('')
  const updateVideoFavorite = React.useCallback((assetId: string, favorited: boolean): void => {
    setVideos((current) => current.map((asset) => {
      if (asset.id !== assetId) return asset
      const currentCount = asset.favoriteCount ?? 0
      return {
        ...asset,
        favorited,
        favoriteCount: Math.max(0, currentCount + (favorited ? 1 : -1)),
      }
    }))
  }, [])
  React.useEffect(() => {
    let active = true
    setSlidesLoading(true)
    void loadPortalCarouselSlides()
      .then((items) => {
        if (!active) return
        setSlides(items)
        setSlidesError('')
      })
      .catch((error: unknown) => {
        if (!active) return
        setSlides([])
        setSlidesError(resolveErrorMessage(error, '活动内容加载失败'))
      })
      .finally(() => {
        if (active) setSlidesLoading(false)
      })
    return () => { active = false }
  }, [])

  React.useEffect(() => {
    let active = true
    setDecorationLoading(true)
    void fetchHomepageDecoration()
      .then((value) => {
        if (!active) return
        setDecoration(value)
        setDecorationError('')
      })
      .catch((error: unknown) => {
        if (!active) return
        setDecorationError(resolveErrorMessage(error, '首页装修加载失败'))
      })
      .finally(() => {
        if (active) setDecorationLoading(false)
      })
    return () => { active = false }
  }, [])

  React.useEffect(() => {
    let active = true
    setVideosLoading(true)
    void loadPortalPublishedVideos(authToken, 60)
      .then((items) => {
        if (!active) return
        setVideos(items)
        setVideosError('')
      })
      .catch((error: unknown) => {
        if (!active) return
        setVideos([])
        setVideosError(resolveErrorMessage(error, '作品广场加载失败'))
      })
      .finally(() => {
        if (active) setVideosLoading(false)
      })
    return () => { active = false }
  }, [authToken])

  return {
    projects: projectLibrary.projects,
    projectCovers: projectLibrary.projectCovers,
    projectsLoading: projectLibrary.loading,
    projectsError: projectLibrary.error,
    slides,
    slidesLoading,
    slidesError,
    decoration,
    decorationLoading,
    decorationError,
    videos,
    videosLoading,
    videosError,
    updateVideoFavorite,
    createProject: projectLibrary.createProject,
    registerProject: projectLibrary.registerProject,
    unregisterProject: projectLibrary.unregisterProject,
    reloadProjects: projectLibrary.reload,
  }
}
