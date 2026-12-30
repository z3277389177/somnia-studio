import { describe, expect, it } from 'vitest'
import { DIRECTOR_PET_AVATAR_URL } from './directorPetAnimation'

describe('director pet animation', () => {
  it('pins the pet to the local team avatar instead of a remote object storage URL', () => {
    expect(DIRECTOR_PET_AVATAR_URL).toBe('/team/xiaot.png')
  })
})
