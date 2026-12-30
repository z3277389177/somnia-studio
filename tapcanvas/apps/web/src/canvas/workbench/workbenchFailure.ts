export const internalWorkflowDetail = /workflow-asset:|workflow-execution-|::family::|runtimeNodeId|::item::|::step::|[a-f0-9]{32,}/i

export function workbenchFailureMessage(failure: unknown): string {
  const message = failure instanceof Error ? failure.message : String(failure)
  if (/session expired|no accounts available|no enabled accounts/i.test(message)) {
    return '生成服务暂不可用，请联系管理员检查账号登录状态后重试。'
  }
  if (/selected video model does not declare reference image support/i.test(message)) {
    return '未能确认视频模型的参考图能力，请重试或更换模型。'
  }
  if (/invalid (image|video) generate to canvas request/i.test(message)) return '生成参数不完整，请检查素材设置后重试。'
  return internalWorkflowDetail.test(message) ? '生成未完成，请刷新画布查看最新结果后重试。' : message
}
