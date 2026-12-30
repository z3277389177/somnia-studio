import React from 'react'
import { Badge, Drawer, Group, Tabs } from '@mantine/core'
import AgentProjectContextContent from './AgentProjectContextContent'
import AgentStateStoragePanel from './AgentStateStoragePanel'
import AgentTaskExecutionContent from './agent-task-execution/AgentTaskExecutionContent'
import { useLiveChatRunStore } from './chat/liveChatRunStore'

type AgentAdminWorkbenchPanelProps = {
  className?: string
  opened: boolean
  projectId?: string | null
  bookId?: string | null
  chapterId?: string | null
  flowId?: string | null
  canEditGlobal?: boolean
  canEditProject?: boolean
  adminCapabilities: boolean
  onClose: () => void
}

export default function AgentAdminWorkbenchPanel(props: AgentAdminWorkbenchPanelProps): JSX.Element {
  const { className, opened, projectId, bookId, chapterId, flowId, canEditGlobal = false, canEditProject = false, adminCapabilities, onClose } = props
  const [tab, setTab] = React.useState<string>('execution')
  const activeLiveRun = useLiveChatRunStore((state) => state.activeRun)

  React.useEffect(() => {
    if (!adminCapabilities && tab !== 'execution' && tab !== 'context') setTab('execution')
  }, [adminCapabilities, tab])

  return (
    <Drawer
      className={className}
      opened={opened}
      onClose={onClose}
      title={chapterId ? 'AI 执行台 · 当前章节' : 'AI 执行台'}
      position="right"
      size="min(760px, 94vw)"
      padding="md"
      withinPortal={false}
    >
      <Tabs className="agent-admin-workbench-tabs" value={tab} onChange={(value) => setTab(value || 'execution')}>
        <Tabs.List className="agent-admin-workbench-tab-list">
          <Tabs.Tab className="agent-admin-workbench-tab" value="execution">
            <Group className="agent-admin-workbench-tab-label" gap={6} wrap="nowrap">
              <span className="agent-admin-workbench-tab-label-text">当前任务</span>
              {activeLiveRun?.status === 'active' ? (
                <Badge className="agent-admin-workbench-tab-live-badge" size="xs" color="orange" variant="light">
                  live
                </Badge>
              ) : null}
            </Group>
          </Tabs.Tab>
          <Tabs.Tab className="agent-admin-workbench-tab" value="context">项目上下文</Tabs.Tab>
          {adminCapabilities ? (
            <Tabs.Tab className="agent-admin-workbench-tab" value="state">状态存储</Tabs.Tab>
          ) : null}
        </Tabs.List>
        <Tabs.Panel className="agent-admin-workbench-tab-panel" value="execution" pt="md">
          <AgentTaskExecutionContent
            className="agent-admin-workbench-execution"
            opened={opened && tab === 'execution'}
            projectId={projectId}
            bookId={bookId}
            chapterId={chapterId}
            flowId={flowId}
            onReturnToChat={onClose}
          />
        </Tabs.Panel>
        <Tabs.Panel className="agent-admin-workbench-tab-panel" value="context" pt="md">
          <AgentProjectContextContent
            className="agent-admin-workbench-context"
            opened={opened && tab === 'context'}
            projectId={projectId}
            selection={null}
            canEditGlobal={canEditGlobal}
            canEditProject={canEditProject}
          />
        </Tabs.Panel>
        {adminCapabilities ? <Tabs.Panel className="agent-admin-workbench-tab-panel" value="state" pt="md">
          <AgentStateStoragePanel
            className="agent-admin-workbench-state-storage"
            opened={opened && tab === 'state'}
          />
        </Tabs.Panel> : null}
      </Tabs>
    </Drawer>
  )
}
