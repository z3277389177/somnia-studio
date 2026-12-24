/**
 * 画布相关常量定义
 * 参考雅虎军规：常量集中管理，避免魔法数字
 */

// 画布配置
export const CANVAS_CONFIG = {
  // 布局配置
  GRID_SIZE: 20,
  NODE_SPACING_X: 200,
  NODE_SPACING_Y: 150,
  DEFAULT_NODE_WIDTH: 200,
  DEFAULT_NODE_HEIGHT: 80,

  // 拖拽配置
  DRAG_THRESHOLD: 5,
  SCROLL_STEP: 100,

  // 选择配置
  SELECTION_THRESHOLD: 30,
  MULTI_SELECT_THRESHOLD: 10,

  // 性能配置
  MAX_HISTORY_LENGTH: 50,
  BATCH_UPDATE_DELAY: 100,
  RENDER_THRESHOLD: 500,

  // 动画配置
  ANIMATION_DURATION: 300,
  TRANSITION_EASING: 'cubic-bezier(0.4, 0, 0.2, 1)',
} as const;
