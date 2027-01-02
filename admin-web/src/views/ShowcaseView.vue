<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { Plus, Refresh } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { createShowcaseVersion, listShowcaseVersions, publishShowcaseVersion, rollbackShowcaseVersion } from '@/api/phaseB'
import {
  getHomepageCarousel,
  getHomepageDecoration,
  getHomepagePublishedAssets,
  getSiteShowcaseWeights,
  saveHomepageDecoration,
  type HomepageCarouselSlideDto,
  type HomepageDecorationDto,
  type HomepagePublishedAssetDto,
  type HomepageSkillCardDto,
} from '@/api/content'
import { formatDateTime } from '@/utils/format'
import { isPortalBaseUrlConfigured, resolvePortalBaseUrl } from '@/utils/portalBase'

const activeTab = ref<'versions' | 'decoration'>('versions')

// ---- 展示位版本 ----
const loading = ref(false)
const saving = ref(false)
const items = ref<Array<Record<string, any>>>([])
const slotFilter = ref('')
const form = reactive({ slot: 'home-ambient', assetIds: '', projectIds: '', weights: '{}', startAt: '', endAt: '', note: '' })

const slotLabels: Record<string, string> = {
  'login-video': '登录循环视频',
  'home-ambient': '首页氛围作品位',
  'hub-carousel': '广场轮播',
  'public-templates': '公开画布模板',
  'home-showcase': '首页精选成片',
}

function toLocalInput(iso?: string): string {
  const d = iso ? new Date(iso) : new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

async function load() {
  loading.value = true
  try { items.value = (await listShowcaseVersions(slotFilter.value || undefined)).items || [] }
  catch (err) { ElMessage.error(err instanceof Error ? err.message : '加载门面版本失败') }
  finally { loading.value = false }
}

async function createDraft() {
  saving.value = true
  try {
    let weights: Record<string, number> = {}
    try { weights = JSON.parse(form.weights || '{}') } catch { return ElMessage.warning('权重 JSON 格式不正确') }
    const res = await createShowcaseVersion({
      slot: form.slot,
      assetIds: form.assetIds.split(/[\s,]+/).map(s => s.trim()).filter(Boolean),
      projectIds: form.projectIds.split(/[\s,]+/).map(s => s.trim()).filter(Boolean),
      weights, startAt: new Date(form.startAt).toISOString(), endAt: new Date(form.endAt).toISOString(), note: form.note,
    })
    ElMessage.success(`已创建草稿 v${res.version}`)
    await load()
  } catch (err) { ElMessage.error(err instanceof Error ? err.message : '创建失败') }
  finally { saving.value = false }
}

async function publish(row: Record<string, any>) {
  try {
    const reason = await ElMessageBox.prompt('发布后将替换当前线上版本，并复核内容可见性。确认发布？', `发布门面 v${row.version}`, { inputPlaceholder: '发布原因', inputValidator: v => Boolean(v && v.trim()) || '请填写原因' }).then(r => r.value)
    const res = await publishShowcaseVersion(row.id, Number(row.version), reason)
    ElMessage.success(`已发布，移除不可见项 ${(res.removed as string[] | undefined)?.length || 0} 个`)
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err instanceof Error ? err.message : '发布失败')
  }
}

async function rollback(row: Record<string, any>) {
  try {
    await ElMessageBox.confirm('从该历史版本生成回滚草稿？草稿发布前会重新校验下架状态。', '回滚门面', { type: 'warning' })
    const res = await rollbackShowcaseVersion(row.id)
    ElMessage.success(`已生成回滚草稿 v${res.version}`)
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err instanceof Error ? err.message : '回滚失败')
  }
}

// ---- 首页装修 ----
const portalBase = resolvePortalBaseUrl()
const portalBaseConfigured = isPortalBaseUrlConfigured()
const previewUrl = `${portalBase}/neo-tv?tcHomepagePreview=1`
const portalOrigin = (() => {
  try { return new URL(portalBase).origin } catch { return window.location.origin }
})()
const decoLoading = ref(false)
const decoSaving = ref(false)
const previewFrame = ref<HTMLIFrameElement | null>(null)
const previewReady = ref(false)
const previewBusy = ref(false)
const loginVideos = ref<HomepageDecorationDto['loginVideos']>([])
const decoForm = reactive({
  greetingSubtitle: '',
  heroPlaceholder: '',
  skillCards: [] as HomepageSkillCardDto[],
})
const previewSlides = ref<HomepageCarouselSlideDto[]>([])
const previewShowcase = ref<HomepagePublishedAssetDto[]>([])
const previewWeights = ref<Record<string, number>>({})

function normalizeSkillCards(cards: HomepageSkillCardDto[]): HomepageSkillCardDto[] {
  return cards
    .map((card) => ({
      title: card.title.trim(),
      subtitle: card.subtitle?.trim() || null,
      imageUrl: card.imageUrl?.trim() || null,
      link: card.link?.trim() || null,
    }))
    .filter((card) => Boolean(card.title))
}

async function loadDecoration() {
  decoLoading.value = true
  try {
    const decoration = await getHomepageDecoration()
    decoForm.greetingSubtitle = decoration.greetingSubtitle || ''
    decoForm.heroPlaceholder = decoration.heroPlaceholder || ''
    decoForm.skillCards = decoration.skillCards.map((card) => ({ ...card }))
    loginVideos.value = decoration.loginVideos || []
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载首页装修失败')
  } finally {
    decoLoading.value = false
  }
}

async function loadPreviewContext() {
  previewBusy.value = true
  try {
    const [carousel, published, showcase] = await Promise.all([
      getHomepageCarousel().catch(() => ({ slides: [] as HomepageCarouselSlideDto[] })),
      getHomepagePublishedAssets().catch(() => [] as HomepagePublishedAssetDto[]),
      getSiteShowcaseWeights().catch(() => ({ items: {} as Record<string, { weights?: Record<string, number> }> })),
    ])
    previewSlides.value = (carousel.slides || []).filter((slide) => typeof slide?.imageUrl === 'string' && slide.imageUrl)
    previewShowcase.value = (Array.isArray(published) ? published : []).filter(
      (asset) => asset && typeof asset.id === 'string' && typeof asset.name === 'string' && typeof asset.url === 'string' && typeof asset.createdAt === 'string',
    )
    previewWeights.value = showcase.items?.['hub-carousel']?.weights || {}
    await postPreview()
  } finally {
    previewBusy.value = false
  }
}

async function postPreview() {
  if (!previewReady.value) return
  const target = previewFrame.value?.contentWindow
  if (!target) return
  const decoration = {
    greetingSubtitle: decoForm.greetingSubtitle.trim() || null,
    heroPlaceholder: decoForm.heroPlaceholder.trim() || null,
    skillCards: normalizeSkillCards(decoForm.skillCards).map((card) => ({ ...card })),
    loginVideos: loginVideos.value.map((video) => ({ ...video })),
  }
  target.postMessage(
    {
      type: 'tapcanvas:homepage-preview-snapshot',
      snapshot: {
        slides: previewSlides.value.map((slide) => ({ imageUrl: slide.imageUrl, title: slide.title ?? null, linkUrl: slide.linkUrl ?? null })),
        decoration,
        showcase: previewShowcase.value.map((asset) => ({ id: asset.id, name: asset.name, type: asset.type, url: asset.url, createdAt: asset.createdAt })),
        templateWeights: { ...previewWeights.value },
      },
    },
    portalOrigin,
  )
}

let previewTimer: ReturnType<typeof setTimeout> | null = null

function schedulePreview() {
  if (!previewReady.value) return
  if (previewTimer) clearTimeout(previewTimer)
  previewTimer = setTimeout(() => {
    previewTimer = null
    void postPreview()
  }, 200)
}

watch(decoForm, schedulePreview, { deep: true })

async function handlePreviewLoad() {
  previewReady.value = true
  await postPreview()
}

async function refreshPreview() {
  await loadPreviewContext()
}

function addSkillCard() {
  decoForm.skillCards.push({ title: '', subtitle: null, imageUrl: null, link: null })
}

function removeSkillCard(index: number) {
  decoForm.skillCards.splice(index, 1)
}

async function saveDecoration() {
  decoSaving.value = true
  try {
    const saved = await saveHomepageDecoration({
      greetingSubtitle: decoForm.greetingSubtitle.trim() || null,
      heroPlaceholder: decoForm.heroPlaceholder.trim() || null,
      skillCards: normalizeSkillCards(decoForm.skillCards),
    })
    decoForm.greetingSubtitle = saved.greetingSubtitle || ''
    decoForm.heroPlaceholder = saved.heroPlaceholder || ''
    decoForm.skillCards = saved.skillCards.map((card) => ({ ...card }))
    loginVideos.value = saved.loginVideos || loginVideos.value
    ElMessage.success('首页装修已保存')
    await nextTick()
    await postPreview()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    decoSaving.value = false
  }
}

function handleTabChange() {
  if (activeTab.value === 'decoration') {
    void loadDecoration().then(() => loadPreviewContext())
  } else {
    void load()
  }
}

function handlePreviewReady(event: MessageEvent) {
  if (event.origin !== portalOrigin || event.source !== previewFrame.value?.contentWindow) return
  if (event.data?.type === 'tapcanvas:homepage-preview-ready') void handlePreviewLoad()
}

onUnmounted(() => {
  window.removeEventListener('message', handlePreviewReady)
  if (previewTimer) clearTimeout(previewTimer)
})

onMounted(() => {
  window.addEventListener('message', handlePreviewReady)
  const start = new Date(); const end = new Date(Date.now() + 7 * 86400_000)
  form.startAt = toLocalInput(start.toISOString()); form.endAt = toLocalInput(end.toISOString())
  load()
})
</script>

<template>
  <div class="page-stack" v-loading="loading">
    <el-tabs v-model="activeTab" @tab-change="handleTabChange">
      <el-tab-pane label="展示位版本" name="versions">
        <div class="page-stack">
          <div class="surface-card">
            <div class="section-header"><div class="section-title">新建门面版本草稿</div></div>
            <div class="section-body">
              <el-form label-position="top">
                <div class="grid-2">
                  <el-form-item label="展示位">
                    <el-select v-model="form.slot" style="width: 100%">
                      <el-option v-for="(label, key) in slotLabels" :key="key" :label="label" :value="key" />
                    </el-select>
                  </el-form-item>
                  <el-form-item label="时间窗开始"><el-input v-model="form.startAt" type="datetime-local" /></el-form-item>
                </div>
                <div class="grid-2">
                  <el-form-item label="素材 ID（逗号分隔）"><el-input v-model="form.assetIds" /></el-form-item>
                  <el-form-item label="项目 ID（逗号分隔）"><el-input v-model="form.projectIds" /></el-form-item>
                </div>
                <div class="grid-2">
                  <el-form-item label="权重（JSON）"><el-input v-model="form.weights" placeholder='{"asset-id":10}' /></el-form-item>
                  <el-form-item label="时间窗结束"><el-input v-model="form.endAt" type="datetime-local" /></el-form-item>
                </div>
                <el-form-item label="备注"><el-input v-model="form.note" maxlength="200" /></el-form-item>
                <el-button type="primary" :loading="saving" @click="createDraft">保存草稿</el-button>
              </el-form>
            </div>
          </div>
          <div class="surface-card">
            <div class="section-header">
              <div class="section-title">门面版本</div>
              <el-select v-model="slotFilter" clearable placeholder="全部展示位" style="width: 180px" @change="load">
                <el-option v-for="(label, key) in slotLabels" :key="key" :label="label" :value="key" />
              </el-select>
            </div>
            <div class="section-body">
              <el-table :data="items" stripe>
                <el-table-column label="展示位" width="150"><template #default="{ row }">{{ slotLabels[row.slot] || row.slot }}</template></el-table-column>
                <el-table-column label="版本" width="70"><template #default="{ row }">v{{ row.version }}</template></el-table-column>
                <el-table-column label="内容" min-width="220"><template #default="{ row }">素材 {{ row.content?.assetIds?.length || 0 }} · 项目 {{ row.content?.projectIds?.length || 0 }}</template></el-table-column>
                <el-table-column label="时间窗" min-width="200"><template #default="{ row }">{{ formatDateTime(row.startAt) }} ~ {{ formatDateTime(row.endAt) }}</template></el-table-column>
                <el-table-column prop="state" label="状态" width="100" />
                <el-table-column label="操作" width="220">
                  <template #default="{ row }">
                    <el-button v-if="row.state === 'DRAFT'" size="small" type="primary" text @click="publish(row)">发布</el-button>
                    <el-button size="small" text @click="rollback(row)">回滚为草稿</el-button>
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="首页装修" name="decoration">
        <div class="decoration-layout" v-loading="decoLoading">
          <div class="surface-card">
            <div class="section-header">
              <div class="section-title">首页文案与技能卡</div>
              <el-button type="primary" size="small" :loading="decoSaving" @click="saveDecoration">保存并预览</el-button>
            </div>
            <div class="section-body">
              <el-form label-position="top">
                <el-form-item label="问候副标题">
                  <el-input v-model="decoForm.greetingSubtitle" maxlength="120" placeholder="说说你的创意" />
                </el-form-item>
                <el-form-item label="输入框占位文案">
                  <el-input v-model="decoForm.heroPlaceholder" maxlength="200" />
                </el-form-item>
                <div class="sub-section">
                  <div class="sub-section__head">
                    <span>技能卡片</span>
                    <el-button link type="primary" size="small" :icon="Plus" @click="addSkillCard">添加卡片</el-button>
                  </div>
                  <div v-for="(card, index) in decoForm.skillCards" :key="index" class="skill-card-editor">
                    <div class="grid-2">
                      <el-input v-model="card.title" placeholder="标题" />
                      <el-input v-model="card.subtitle" placeholder="副标题" />
                    </div>
                    <div class="grid-2">
                      <el-input v-model="card.imageUrl" placeholder="封面地址 /theme-assets/…" />
                      <div class="link-row">
                        <el-input v-model="card.link" placeholder="跳转链接 /skills" />
                        <el-button link type="danger" @click="removeSkillCard(index)">移除</el-button>
                      </div>
                    </div>
                  </div>
                  <div v-if="decoForm.skillCards.length === 0" class="empty-tip">暂无技能卡片</div>
                </div>
              </el-form>
            </div>
          </div>

          <div class="surface-card preview-card">
            <div class="section-header">
              <div class="section-title">作品广场 · 实时预览</div>
              <div class="page-toolbar-group">
                <el-button size="small" :icon="Refresh" :loading="previewBusy" @click="refreshPreview">刷新预览</el-button>
                <el-link :href="previewUrl" target="_blank" type="primary" :underline="false">新窗口打开</el-link>
              </div>
            </div>
            <div class="section-body preview-body">
              <el-alert
                v-if="!portalBaseConfigured"
                type="warning"
                :closable="false"
                show-icon
                title="未配置 VITE_PORTAL_BASE_URL，预览基址回退为当前站点"
                class="preview-alert"
              />
              <iframe
                ref="previewFrame"
                :src="previewUrl"
                class="preview-frame"
                title="作品广场装修预览"
                @load="handlePreviewLoad"
              />
            </div>
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style scoped>
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.decoration-layout { display: grid; grid-template-columns: minmax(360px, 440px) 1fr; gap: 16px; align-items: start; }
@media (max-width: 1180px) { .decoration-layout { grid-template-columns: 1fr; } }
.sub-section { border-top: 1px solid var(--border-subtle); padding-top: 12px; }
.sub-section__head { display: flex; align-items: center; justify-content: space-between; font-size: 13px; font-weight: 600; margin-bottom: 10px; }
.skill-card-editor { display: flex; flex-direction: column; gap: 8px; padding: 10px; border: 1px solid var(--border-subtle); border-radius: 8px; margin-bottom: 10px; }
.link-row { display: flex; align-items: center; gap: 8px; }
.empty-tip { font-size: 12px; color: var(--text-muted); padding: 8px 0; }
.preview-body { padding: 0; }
.preview-alert { margin: 12px; width: auto; }
.preview-frame { display: block; width: 100%; height: clamp(480px, calc(100dvh - 214px), 800px); border: none; border-radius: 0 0 12px 12px; background: #0a0a0b; }
</style>
