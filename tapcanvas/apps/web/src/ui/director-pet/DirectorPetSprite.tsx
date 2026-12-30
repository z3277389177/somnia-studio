import React from 'react'
import { ManagedImage } from '../../domain/resource-runtime/components/ManagedImage'
import { DIRECTOR_PET_AVATAR_URL, type DirectorPetAnimationState } from './directorPetAnimation'

type DirectorPetSpriteProps = {
  state: DirectorPetAnimationState
  mirrored?: boolean
}

export function DirectorPetSprite({ state, mirrored = false }: DirectorPetSpriteProps): JSX.Element {
  return (
    <div
      className={`director-pet-sprite director-pet-sprite--${state}${mirrored ? ' director-pet-sprite--mirrored' : ''}`}
      data-animation-state={state}
    >
      <ManagedImage
        className="director-pet-sprite__sheet"
        src={DIRECTOR_PET_AVATAR_URL}
        alt=""
        priority="critical"
        loading="eager"
        decoding="async"
        fetchPriority="high"
        draggable={false}
      />
    </div>
  )
}
