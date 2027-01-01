import React, { useState } from 'react'
import { Modal, Button, Checkbox, Select, Group, Stack, Switch, Textarea, SegmentedControl, Text } from '@mantine/core'
import type { ChapterCanvasIntent } from '@tapcanvas/chapter-canvas-intents'
import { useModelOptions } from '../../../config/useModelOptions'
import { resolveIntentImageControls } from './intentImageOptions'
import './IntentConfigModal.css'

const SHOT_DURATION_OPTIONS = [
  { label: '5s', value: '5' },
  { label: '10s', value: '10' },
  { label: '15s', value: '15' },
  { label: '30s', value: '30' },
]

const DEFAULT_SHOT_DURATION = '15'
const SELECT_CLASS_NAMES = {
  dropdown: 'intent-config-modal-dropdown',
  option: 'intent-config-modal-option',
}

type Props = {
  opened: boolean
  intent?: ChapterCanvasIntent
  onConfirm: (params: {
    imageModel: string
    imageSize?: string
    imageAspect?: string
    rebuildSceneReferences?: boolean
    userHints?: string
    lineArtMode?: boolean
    shotDuration?: number
  }) => void
  onCancel: () => void
}

export function IntentConfigModal({ opened, intent, onConfirm, onCancel }: Props) {
  // 该 Modal 常驻挂载于 TaskNode：只在打开时才拉模型目录（只读/未登录画布会 401）
  const imageModels = useModelOptions('imageEdit', { enabled: opened })
  const resolvedModels = imageModels.map((model) => {
    const value = (model.modelKey || model.value || '').trim()
    const label = (model.label || value).trim()
    return {
      option: model,
      value,
      label: label === value ? label : `${label}（${value}）`,
    }
  }).filter((entry) => entry.value)
  const modelOptions = resolvedModels.map(({ value, label }) => ({ value, label }))
  const defaultModel = resolvedModels[0]?.value ?? ''

  const [imageModel, setImageModel] = useState(defaultModel)
  const [imageSize, setImageSize] = useState('')
  const [imageAspect, setImageAspect] = useState('')
  const [rebuildSceneReferences, setRebuildSceneReferences] = useState(false)
  const [userHints, setUserHints] = useState('')
  const [lineArtMode, setLineArtMode] = useState(false)
  const [shotDuration, setShotDuration] = useState(DEFAULT_SHOT_DURATION)

  const selectedEntry = resolvedModels.find((entry) => entry.value === imageModel) ?? resolvedModels[0] ?? null
  const effectiveModel = selectedEntry?.value ?? ''
  const controls = resolveIntentImageControls(selectedEntry?.option, { intent })
  const effectiveImageSize = controls.resolutionOptions.some((option) => option.value === imageSize)
    ? imageSize
    : controls.defaultResolution
  const effectiveImageAspect = controls.aspectRatioOptions.some((option) => option.value === imageAspect)
    ? imageAspect
    : controls.defaultAspectRatio

  const canRebuildSceneReferences = intent === 'generate_scene_references'
  const isShotPlaceholders = intent === 'generate_shot_placeholders'

  React.useEffect(() => {
    if (opened) {
      setRebuildSceneReferences(false)
      setUserHints('')
      setLineArtMode(false)
      setShotDuration(DEFAULT_SHOT_DURATION)
    }
  }, [opened, intent])

  return (
    <Modal
      className="intent-config-modal"
      opened={opened}
      onClose={onCancel}
      title="生成参数"
      size="sm"
      centered
    >
      <Stack className="intent-config-modal-stack" gap="md">
        <Select
          className="intent-config-modal-model-select"
          classNames={SELECT_CLASS_NAMES}
          label="图片模型"
          data={modelOptions}
          value={effectiveModel || null}
          onChange={(v) => setImageModel(v ?? '')}
          placeholder={imageModels.length === 0 ? '加载中…' : '暂无可选模型'}
          disabled={imageModels.length === 0}
        />
        <Select
          className="intent-config-modal-size-select"
          classNames={SELECT_CLASS_NAMES}
          label="分辨率"
          data={controls.resolutionOptions}
          value={effectiveImageSize || null}
          onChange={(v) => setImageSize(v ?? '')}
          placeholder={selectedEntry ? '当前模型未声明可选分辨率' : '先选择图片模型'}
          disabled={!selectedEntry || controls.resolutionOptions.length === 0}
        />
        <Select
          className="intent-config-modal-aspect-select"
          classNames={SELECT_CLASS_NAMES}
          label="比例"
          data={controls.aspectRatioOptions}
          value={effectiveImageAspect || null}
          onChange={(v) => setImageAspect(v ?? '')}
          placeholder={selectedEntry ? '当前模型未声明可选比例' : '先选择图片模型'}
          disabled={!selectedEntry || controls.aspectRatioOptions.length === 0}
        />

        {isShotPlaceholders && (
          <>
            <Stack gap={6}>
              <Text size="sm" fw={500}>单镜时长</Text>
              <SegmentedControl
                fullWidth
                value={shotDuration}
                onChange={setShotDuration}
                data={SHOT_DURATION_OPTIONS}
              />
            </Stack>

            <Switch
              label="线稿风格"
              description="生成线稿 / 草图占位图，轻量快速"
              checked={lineArtMode}
              onChange={(e) => setLineArtMode(e.currentTarget.checked)}
            />
          </>
        )}

        {canRebuildSceneReferences && (
          <Checkbox
            className="intent-config-modal-rebuild-checkbox"
            checked={rebuildSceneReferences}
            onChange={(event) => setRebuildSceneReferences(event.currentTarget.checked)}
            label="重建参考图"
            description="勾选后忽略书籍元数据中的已有参考图 URL，重新创建待生成节点。"
          />
        )}

        <Textarea
          label="附加提示词（可选）"
          description="追加到生成提示，可描述整体风格、场景基调等"
          placeholder="例：冷色调，极简构图"
          value={userHints}
          onChange={(e) => setUserHints(e.currentTarget.value)}
          minRows={2}
          maxRows={4}
          autosize
        />

        <Group className="intent-config-modal-actions" justify="flex-end" mt="xs">
          <Button className="intent-config-modal-cancel-button" variant="subtle" color="gray" onClick={onCancel}>取消</Button>
          <Button
            className="intent-config-modal-submit-button"
            disabled={!effectiveModel}
            onClick={() => onConfirm({
              imageModel: controls.modelKey || effectiveModel,
              ...(effectiveImageSize ? { imageSize: effectiveImageSize } : {}),
              ...(effectiveImageAspect ? { imageAspect: effectiveImageAspect } : {}),
              ...(canRebuildSceneReferences && rebuildSceneReferences ? { rebuildSceneReferences: true } : {}),
              ...(userHints.trim() ? { userHints: userHints.trim() } : {}),
              ...(isShotPlaceholders && lineArtMode ? { lineArtMode: true } : {}),
              ...(isShotPlaceholders ? { shotDuration: Number(shotDuration) } : {}),
            })}
          >
            开始生成
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
