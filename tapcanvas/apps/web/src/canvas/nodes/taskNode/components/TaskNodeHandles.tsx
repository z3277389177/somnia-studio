import React from 'react'
import { Handle, Position } from '@xyflow/react'
import { getHandleTypeLabel } from '../../../utils/handleLabels'
import { buildHandleStyle, getHandlePositionName, HANDLE_HORIZONTAL_OFFSET, HANDLE_VERTICAL_OFFSET } from '../../taskNodeHelpers'
import { useRefreshNodeHandles } from '../../../hooks/useRefreshNodeHandles'

type HandleDef = { id: string; type: string; pos: Position; label?: string; previewUrl?: string }

type TaskNodeHandlesProps = {
  targets: HandleDef[]
  sources: HandleDef[]
  layout: Map<string, { top?: string; left?: string }>
  defaultInputType: string
  defaultOutputType: string
  wideHandleBase: React.CSSProperties
  showHandles?: boolean
  showWideHandles?: boolean
  handleOffsets?: Readonly<{ horizontal: number; vertical: number }>
}

const THUMB_SIZE = 26
const THUMB_GAP = 8

function buildHandleThumbStyle(
  handle: HandleDef,
  layout: Map<string, { top?: string; left?: string }>,
  offsets: Readonly<{ horizontal: number; vertical: number }>,
): React.CSSProperties {
  const coords = layout.get(handle.id) || {}
  const style: React.CSSProperties = {
    position: 'absolute',
    pointerEvents: 'none',
    width: THUMB_SIZE,
    height: THUMB_SIZE,
  }
  const pos = handle.pos ?? Position.Left
  if (pos === Position.Left) {
    style.left = -(offsets.horizontal + THUMB_SIZE + THUMB_GAP)
    style.top = coords.top ?? '50%'
    style.transform = 'translateY(-50%)'
  } else if (pos === Position.Right) {
    style.right = -(offsets.horizontal + THUMB_SIZE + THUMB_GAP)
    style.top = coords.top ?? '50%'
    style.transform = 'translateY(-50%)'
  } else if (pos === Position.Top) {
    style.top = -(offsets.vertical + THUMB_SIZE + THUMB_GAP)
    style.left = coords.left ?? '50%'
    style.transform = 'translateX(-50%)'
  } else {
    style.bottom = -(offsets.vertical + THUMB_SIZE + THUMB_GAP)
    style.left = coords.left ?? '50%'
    style.transform = 'translateX(-50%)'
  }
  return style
}

export function TaskNodeHandles({
  targets,
  sources,
  layout,
  defaultInputType,
  defaultOutputType,
  wideHandleBase,
  showHandles = true,
  showWideHandles = true,
  handleOffsets,
}: TaskNodeHandlesProps) {
  // LOD only changes affordance visibility. Edges still need these exact handle
  // ids and measurable bounds at every zoom, including wide-handle connections.
  const geometryKey = JSON.stringify({ targets, sources, layout: [...layout], showWideHandles, handleOffsets })
  useRefreshNodeHandles(geometryKey)
  const offsets = handleOffsets ?? { horizontal: HANDLE_HORIZONTAL_OFFSET, vertical: HANDLE_VERTICAL_OFFSET }
  return (
    <div
      className="tc-handle-layer"
      aria-hidden={!showHandles || undefined}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', visibility: showHandles ? undefined : 'hidden' }}
    >
      {targets.map((h) => {
        const handleLabel = h.label ?? getHandleTypeLabel(h.type)
        const handlePositionName = getHandlePositionName(h.pos)
        return (
          <React.Fragment key={h.id}>
            <Handle
              id={h.id}
              className="tc-handle"
              type="target"
              position={h.pos}
              style={buildHandleStyle(h, layout, handleOffsets)}
              data-handle-type={h.type}
              data-handle-position={handlePositionName}
              data-has-preview={h.previewUrl ? 'true' : undefined}
              title={`输入: ${handleLabel}`}
              aria-label={`输入: ${handleLabel}`}
            />
            {h.previewUrl ? (
              <div
                className="tc-handle-thumb"
                style={buildHandleThumbStyle(h, layout, offsets)}
                title={`${handleLabel}参考图`}
                data-handle-preview={h.id}
              >
                <img src={h.previewUrl} alt={`${handleLabel}参考图`} loading="lazy" decoding="async" draggable={false} />
              </div>
            ) : null}
          </React.Fragment>
        )
      })}
      {sources.map((h) => {
        const handleLabel = h.label ?? getHandleTypeLabel(h.type)
        const handlePositionName = getHandlePositionName(h.pos)
        return (
          <Handle
            key={h.id}
            id={h.id}
            className="tc-handle"
            type="source"
            position={h.pos}
            style={buildHandleStyle(h, layout, handleOffsets)}
            data-handle-type={h.type}
            data-handle-position={handlePositionName}
            title={`输出: ${handleLabel}`}
            aria-label={`输出: ${handleLabel}`}
          />
        )
      })}
      {showWideHandles && (
        <>
          <Handle
            id={`in-${defaultInputType}-wide`}
            className="tc-handle tc-handle--wide"
            type="target"
            position={Position.Left}
            style={{ ...wideHandleBase, left: -HANDLE_HORIZONTAL_OFFSET, transform: 'translate(-50%, -50%)' }}
            data-handle-type={defaultInputType}
            data-handle-position="left"
            title={`输入: ${getHandleTypeLabel(defaultInputType)}`}
            aria-label={`输入: ${getHandleTypeLabel(defaultInputType)}`}
          />
          <Handle
            id={`out-${defaultOutputType}-wide`}
            className="tc-handle tc-handle--wide"
            type="source"
            position={Position.Right}
            style={{ ...wideHandleBase, right: -HANDLE_HORIZONTAL_OFFSET, transform: 'translate(50%, -50%)' }}
            data-handle-type={defaultOutputType}
            data-handle-position="right"
            title={`输出: ${getHandleTypeLabel(defaultOutputType)}`}
            aria-label={`输出: ${getHandleTypeLabel(defaultOutputType)}`}
          />
        </>
      )}
    </div>
  )
}
