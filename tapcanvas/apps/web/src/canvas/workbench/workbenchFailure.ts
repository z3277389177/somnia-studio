export const internalWorkflowDetail = /workflow-asset:|workflow-execution-|::family::|runtimeNodeId|::item::|::step::|[a-f0-9]{32,}/i

export function workbenchFailureMessage(failure: unknown): string {
  const message = failure instanceof Error ? failure.message : String(failure)
  return internalWorkflowDetail.test(message) ? '生成未完成，请刷新画布查看最新结果后重试。' : message
}
