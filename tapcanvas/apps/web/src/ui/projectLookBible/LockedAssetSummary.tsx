import React from 'react'
import { IconLock } from '@tabler/icons-react'
import { listMaterialAssets, type MaterialAssetDto } from '../../api/server'
import type { LockedStyle } from '../../canvas/projectImageSettingsStore'
import { ManagedImage } from '../../domain/resource-runtime/components/ManagedImage'
import { buildLockedAssetSummary } from './lockedAssetSummaryModel'
import './LockedAssetSummary.css'

export type LockedAssetSummaryProps = {
  active: boolean
  style: LockedStyle | null
}

export function LockedAssetSummary({ active, style }: LockedAssetSummaryProps): JSX.Element | null {
  const [assets, setAssets] = React.useState<MaterialAssetDto[]>([])

  React.useEffect(() => {
    if (!active) return
    let cancelled = false
    void listMaterialAssets()
      .then((items) => {
        if (!cancelled) setAssets(items)
      })
      .catch(() => {
        if (!cancelled) setAssets([])
      })
    return () => { cancelled = true }
  }, [active])

  const summary = React.useMemo(
    () => buildLockedAssetSummary({ style, assets }),
    [assets, style],
  )

  if (!summary.style && summary.characters.length === 0) return null

  return (
    <section className="locked-asset-summary" aria-label="已锁定资产">
      {summary.style ? (
        <div className="locked-asset-summary__item">
          {summary.style.imageUrl ? (
            <ManagedImage
              className="locked-asset-summary__thumb"
              src={summary.style.imageUrl}
              alt=""
              priority="visible"
            />
          ) : (
            <span className="locked-asset-summary__thumb locked-asset-summary__thumb--empty" aria-hidden="true">
              <IconLock size={14} />
            </span>
          )}
          <div className="locked-asset-summary__copy">
            <span className="locked-asset-summary__label">{summary.style.label}</span>
            <span className="locked-asset-summary__name">{summary.style.name}</span>
          </div>
        </div>
      ) : null}
      {summary.characters.map((character) => (
        <div
          className="locked-asset-summary__item"
          key={character.id}
          title={character.identityAnchors.join(' / ') || character.name}
        >
          {character.imageUrl ? (
            <ManagedImage
              className="locked-asset-summary__thumb locked-asset-summary__thumb--small"
              src={character.imageUrl}
              alt=""
              priority="visible"
            />
          ) : null}
          <div className="locked-asset-summary__copy">
            <span className="locked-asset-summary__label">{character.label}</span>
            <span className="locked-asset-summary__name">{character.name}</span>
          </div>
        </div>
      ))}
    </section>
  )
}
