import React from 'react'
import { isHttpAssetUrl } from './homeComposerModel'
import { BROKEN_MEDIA_PLACEHOLDER, useMediaSource } from './useMediaSource'

type MediaAsset = { type: string | null; url: string; thumbnailUrl?: string | null; title?: string | null }

function HomeImage({ asset }: { asset: MediaAsset }): JSX.Element {
  const image = useMediaSource(asset.url, BROKEN_MEDIA_PLACEHOLDER)
  return (
    <a href={asset.url} target="_blank" rel="noreferrer">
      <img src={image.source} alt={asset.title || '生成图像'} loading="lazy" onError={image.onError} />
    </a>
  )
}

export function HomeMedia({ assets }: { assets: readonly MediaAsset[] }): JSX.Element | null {
  const viewable = assets.filter((asset) => isHttpAssetUrl(asset.url))
  if (!viewable.length) return null
  return (
    <div className="somnia-media">
      {viewable.map((asset) => {
        if (asset.type === 'video') return <video key={asset.url} src={asset.url} poster={asset.thumbnailUrl || undefined} preload="metadata" controls playsInline />
        if (asset.type === 'audio') return <audio key={asset.url} src={asset.url} preload="none" controls />
        if (asset.type !== 'image') return null
        return <HomeImage key={asset.url} asset={asset} />
      })}
    </div>
  )
}
