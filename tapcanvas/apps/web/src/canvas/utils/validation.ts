/**
 * 验证工具函数
 * 参考雅虎军规：输入验证严格，错误信息明确，边界条件处理
 */

/**
 * 检查连接类型是否有效
 * @param sourceType 源类型
 * @param targetType 目标类型
 * @returns 是否有效
 */
export function isValidConnectionType(sourceType: string, targetType: string): boolean {
  // 相同类型总是可以连接
  if (sourceType === targetType) return true;

  // 'any' 类型可以连接到任何类型
  if (sourceType === 'any' || targetType === 'any') return true;

  // 定义兼容性矩阵
  const compatibilityMatrix: Record<string, string[]> = {
    text: ['subtitle'],
    subtitle: ['video'],
    storyboard: ['image', 'video'],
    image: ['video'],
    audio: ['video'],
    video: [],
    any: ['text', 'image', 'storyboard', 'video', 'audio', 'subtitle'],
  };

  return compatibilityMatrix[sourceType]?.includes(targetType) || false;
}
