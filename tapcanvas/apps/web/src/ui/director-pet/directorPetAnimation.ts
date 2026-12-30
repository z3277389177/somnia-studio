export type DirectorPetAnimationState =
  | 'idle'
  | 'working'
  | 'peek'
  | 'playful'
  | 'idea'
  | 'gacha'
  | 'gaming'

// 雪碧图原托管在上游对象存储，本地无帧图资源：统一使用已本地化的「小T」头像做静态占位。
export const DIRECTOR_PET_AVATAR_URL = '/team/xiaot.png'
