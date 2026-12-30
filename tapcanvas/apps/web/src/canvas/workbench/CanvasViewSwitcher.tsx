import { IconLayoutDashboard, IconSchema } from '@tabler/icons-react'
import { useWorkbenchViewStore } from './workbenchViewStore'
import './workbench.css'

/** Segmented switch between the free canvas and the five-step pipeline; both views share one graph. */
export function CanvasViewSwitcher(): JSX.Element {
  const view = useWorkbenchViewStore((state) => state.view)
  const setView = useWorkbenchViewStore((state) => state.setView)
  return (
    <div className="tc-view-switch" role="group" aria-label="工作区视图">
      <button className="tc-view-switch__option" type="button" aria-pressed={view === 'canvas'} onClick={() => setView('canvas')}>
        <IconSchema className="tc-view-switch__icon" size={15} />画布
      </button>
      <button className="tc-view-switch__option" type="button" aria-pressed={view === 'workbench'}
        onMouseEnter={() => { void import('./CanvasWorkbench').catch(() => undefined) }} onClick={() => setView('workbench')}>
        <IconLayoutDashboard className="tc-view-switch__icon" size={15} />流水线
      </button>
    </div>
  )
}
