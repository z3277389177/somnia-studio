<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { Plus, Refresh, Search } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  createAdminPromptEntry,
  deleteAdminPromptEntry,
  importSeedPromptEntries,
  listAdminPromptEntries,
  setAdminPromptEntryVisibility,
  updateAdminPromptEntry,
  type PromptLibraryAdminEntryDto,
  type PromptLibraryAdminEntryInput,
} from '@/api/content'
import { formatDateTime } from '@/utils/format'
import { isPortalBaseUrlConfigured, resolvePortalBaseUrl } from '@/utils/portalBase'

const loading = ref(false)
const saving = ref(false)
const importing = ref(false)
const items = ref<PromptLibraryAdminEntryDto[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const filter = reactive({ query: '', mediaType: '' })
const dialogVisible = ref(false)
const editing = ref<PromptLibraryAdminEntryDto | null>(null)

const form = reactive({
  id: '',
  key: '',
  title: '',
  description: '',
  promptText: '',
  mediaType: 'image' as 'image' | 'video',
  categories: '',
  sourceUrl: '',
  models: [{ slug: '', name: '' }],
  media: [{ kind: 'image' as 'image' | 'video', url: '', thumbnailUrl: '' }],
})

async function load(targetPage = page.value) {
  loading.value = true
  try {
    const result = await listAdminPromptEntries({
      query: filter.query.trim() || undefined,
      mediaType: filter.mediaType || undefined,
      page: targetPage,
      pageSize: pageSize.value,
    })
    items.value = result.items
    total.value = result.total
    page.value = result.page
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载提示词失败')
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editing.value = null
  Object.assign(form, {
    id: '',
    key: '',
    title: '',
    description: '',
    promptText: '',
    mediaType: 'image',
    categories: '',
    sourceUrl: '',
    models: [{ slug: 'muse-image-2.0', name: 'Muse Image 2.0' }],
    media: [{ kind: 'image', url: '', thumbnailUrl: '' }],
  })
  dialogVisible.value = true
}

function openEdit(row: PromptLibraryAdminEntryDto) {
  editing.value = row
  Object.assign(form, {
    id: row.id,
    key: row.key || '',
    title: row.title,
    description: row.description || '',
    promptText: row.promptText,
    mediaType: row.mediaType,
    categories: row.categories.join('、'),
    sourceUrl: row.sourceUrl || '',
    models: row.models.length > 0 ? row.models.map((model) => ({ ...model })) : [{ slug: '', name: '' }],
    media: row.media.length > 0
      ? row.media.map((media) => ({ kind: media.kind, url: media.url, thumbnailUrl: media.thumbnailUrl || '' }))
      : [{ kind: 'image', url: '', thumbnailUrl: '' }],
  })
  dialogVisible.value = true
}

function buildPayload(): PromptLibraryAdminEntryInput | null {
  const title = form.title.trim()
  const promptText = form.promptText.trim()
  if (!title) {
    ElMessage.warning('请输入标题')
    return null
  }
  if (!promptText) {
    ElMessage.warning('请输入提示词')
    return null
  }
  const models = form.models
    .map((model) => ({ slug: model.slug.trim(), name: model.name.trim() || model.slug.trim() }))
    .filter((model) => model.slug)
  const media = form.media
    .map((item, index) => ({
      kind: item.kind,
      url: item.url.trim(),
      thumbnailUrl: item.thumbnailUrl.trim() || null,
      order: index,
    }))
    .filter((item) => item.url)
  const sourceUrl = form.sourceUrl.trim()
  if (sourceUrl) {
    try {
      new URL(sourceUrl)
    } catch {
      ElMessage.warning('来源链接需为合法 URL')
      return null
    }
  }
  const existing = editing.value
  return {
    ...(form.key.trim() ? { key: form.key.trim() } : {}),
    title,
    description: form.description.trim() || null,
    promptText,
    mediaType: form.mediaType,
    categories: form.categories.split(/[、,，\n]/).map((item) => item.trim()).filter(Boolean),
    models,
    media,
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(existing
      ? {
        authorLabel: existing.authorLabel,
        publishedAt: existing.publishedAt,
        promptTextOriginal: existing.promptTextOriginal,
        sourceSite: existing.sourceSite,
        originalLanguage: existing.originalLanguage,
        metrics: existing.metrics,
      }
      : {}),
  }
}

async function handleSave() {
  const payload = buildPayload()
  if (!payload) return
  saving.value = true
  try {
    if (form.id) {
      await updateAdminPromptEntry(form.id, payload)
      ElMessage.success('提示词已更新')
    } else {
      await createAdminPromptEntry(payload)
      ElMessage.success('提示词已创建')
    }
    dialogVisible.value = false
    await load()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    saving.value = false
  }
}

async function handleToggleVisibility(row: PromptLibraryAdminEntryDto, value: boolean) {
  try {
    const updated = await setAdminPromptEntryVisibility(row.id, value)
    Object.assign(row, updated)
    ElMessage.success(value ? '已上架' : '已下架')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新上下架状态失败')
    await load()
  }
}

async function handleDelete(row: PromptLibraryAdminEntryDto) {
  try {
    await ElMessageBox.confirm(`确认删除提示词「${row.title}」？`, '删除提示词', { type: 'warning' })
    await deleteAdminPromptEntry(row.id)
    ElMessage.success('已删除')
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err instanceof Error ? err.message : '删除失败')
  }
}

async function handleImportSeeds() {
  try {
    await ElMessageBox.confirm('幂等导入内置 28 条中文提示词种子，已存在的条目会被更新。', '导入内置种子', { type: 'info' })
    importing.value = true
    const result = await importSeedPromptEntries()
    ElMessage.success(`导入完成：新增 ${result.created} 条，更新 ${result.updated} 条`)
    await load(1)
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err instanceof Error ? err.message : '导入失败')
  } finally {
    importing.value = false
  }
}

function addModel() {
  form.models.push({ slug: '', name: '' })
}

function removeModel(index: number) {
  form.models.splice(index, 1)
  if (form.models.length === 0) form.models.push({ slug: '', name: '' })
}

function addMedia() {
  form.media.push({ kind: form.mediaType, url: '', thumbnailUrl: '' })
}

function removeMedia(index: number) {
  form.media.splice(index, 1)
  if (form.media.length === 0) form.media.push({ kind: form.mediaType, url: '', thumbnailUrl: '' })
}

const portalBase = resolvePortalBaseUrl()
const portalBaseConfigured = isPortalBaseUrlConfigured()

function resolveMediaUrl(url: string): string {
  if (!url) return ''
  if (/^(https?:|data:|blob:)/i.test(url)) return url
  return `${portalBase}${url.startsWith('/') ? url : `/${url}`}`
}

function coverUrl(row: PromptLibraryAdminEntryDto): string {
  const media = row.media[0]
  return media ? resolveMediaUrl(media.thumbnailUrl || media.url) : ''
}

function modelSlugs(row: PromptLibraryAdminEntryDto): string {
  return row.models.map((model) => model.slug).join(', ') || '—'
}

onMounted(() => load(1))
</script>

<template>
  <div class="page-stack" v-loading="loading">
    <div class="surface-card">
      <div class="section-header">
        <div class="page-toolbar-group">
          <el-input v-model="filter.query" clearable size="small" placeholder="搜索标题 / 描述 / 提示词" :prefix-icon="Search" style="width: 220px" @keyup.enter="load(1)" />
          <el-select v-model="filter.mediaType" clearable size="small" placeholder="全部类型" style="width: 120px" @change="load(1)">
            <el-option label="图片" value="image" />
            <el-option label="视频" value="video" />
          </el-select>
          <el-button size="small" :icon="Search" @click="load(1)">查询</el-button>
          <el-button size="small" :icon="Refresh" @click="load()">刷新</el-button>
          <el-button size="small" :loading="importing" @click="handleImportSeeds">导入内置种子</el-button>
          <el-button type="primary" size="small" :icon="Plus" @click="openCreate">新建提示词</el-button>
        </div>
      </div>
      <div class="section-body">
        <el-alert
          v-if="!portalBaseConfigured"
          type="warning"
          :closable="false"
          show-icon
          title="未配置 VITE_PORTAL_BASE_URL，相对封面地址按当前站点解析"
          class="portal-alert"
        />
        <el-table :data="items" row-key="id" stripe>
          <el-table-column label="封面" width="92">
            <template #default="{ row }">
              <el-image
                v-if="coverUrl(row)"
                :src="coverUrl(row)"
                :preview-src-list="[coverUrl(row)]"
                fit="cover"
                preview-teleported
                class="prompt-cover"
              />
              <div v-else class="prompt-cover prompt-cover--empty">无图</div>
            </template>
          </el-table-column>
          <el-table-column label="标题" min-width="200">
            <template #default="{ row }">
              <div class="prompt-title">{{ row.title }}</div>
              <div class="prompt-desc">{{ row.description || '—' }}</div>
            </template>
          </el-table-column>
          <el-table-column label="类型" width="80">
            <template #default="{ row }">
              <el-tag size="small" :type="row.mediaType === 'video' ? 'warning' : 'primary'" effect="light">
                {{ row.mediaType === 'video' ? '视频' : '图片' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="分类" min-width="120">
            <template #default="{ row }">
              <el-tag v-for="category in row.categories" :key="category" size="small" effect="plain" class="tag-gap">{{ category }}</el-tag>
              <span v-if="row.categories.length === 0">—</span>
            </template>
          </el-table-column>
          <el-table-column label="模型" min-width="130">
            <template #default="{ row }">
              <span class="mono-text">{{ modelSlugs(row) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="点赞 / 评论" width="96" align="right">
            <template #default="{ row }"><span class="tabular-nums">{{ row.likes }} / {{ row.comments }}</span></template>
          </el-table-column>
          <el-table-column label="上架" width="64" align="center">
            <template #default="{ row }">
              <el-switch :model-value="row.enabled" @change="(value: string | number | boolean) => handleToggleVisibility(row, Boolean(value))" />
            </template>
          </el-table-column>
          <el-table-column label="更新时间" width="150">
            <template #default="{ row }"><span class="tabular-nums">{{ formatDateTime(row.updatedAt) }}</span></template>
          </el-table-column>
          <el-table-column label="操作" width="130" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" size="small" @click="openEdit(row)">编辑</el-button>
              <el-button link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div class="pager-row">
          <el-pagination
            v-model:current-page="page"
            :page-size="pageSize"
            :total="total"
            layout="total, prev, pager, next"
            @current-change="(value: number) => load(value)"
          />
        </div>
      </div>
    </div>

    <el-dialog v-model="dialogVisible" :title="form.id ? '编辑提示词' : '新建提示词'" width="760px">
      <el-form label-position="top">
        <div class="grid-2">
          <el-form-item label="标题">
            <el-input v-model="form.title" maxlength="200" />
          </el-form-item>
          <el-form-item label="类型">
            <el-select v-model="form.mediaType" style="width: 100%">
              <el-option label="图片" value="image" />
              <el-option label="视频" value="video" />
            </el-select>
          </el-form-item>
        </div>
        <div class="grid-2">
          <el-form-item label="Key">
            <el-input v-model="form.key" placeholder="可选，留空自动生成" />
          </el-form-item>
          <el-form-item label="分类">
            <el-input v-model="form.categories" placeholder="国风漫剧、角色定妆" />
          </el-form-item>
        </div>
        <el-form-item label="描述">
          <el-input v-model="form.description" type="textarea" :rows="2" maxlength="1000" />
        </el-form-item>
        <el-form-item label="提示词">
          <el-input v-model="form.promptText" type="textarea" :rows="5" maxlength="20000" />
        </el-form-item>
        <el-form-item label="来源链接">
          <el-input v-model="form.sourceUrl" placeholder="https://…" />
        </el-form-item>

        <div class="sub-section">
          <div class="sub-section__head">
            <span>模型</span>
            <el-button link type="primary" size="small" :icon="Plus" @click="addModel">添加模型</el-button>
          </div>
          <div v-for="(model, index) in form.models" :key="index" class="row-line">
            <el-input v-model="model.slug" placeholder="slug" />
            <el-input v-model="model.name" placeholder="显示名称" />
            <el-button link type="danger" @click="removeModel(index)">移除</el-button>
          </div>
        </div>

        <div class="sub-section">
          <div class="sub-section__head">
            <span>媒体</span>
            <el-button link type="primary" size="small" :icon="Plus" @click="addMedia">添加媒体</el-button>
          </div>
          <div v-for="(media, index) in form.media" :key="index" class="row-line row-line--media">
            <el-select v-model="media.kind" style="width: 96px">
              <el-option label="图片" value="image" />
              <el-option label="视频" value="video" />
            </el-select>
            <el-input v-model="media.url" placeholder="/skill-cases/covers/… 或 https://…" />
            <el-input v-model="media.thumbnailUrl" placeholder="缩略图（可选）" />
            <el-button link type="danger" @click="removeMedia(index)">移除</el-button>
          </div>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="handleSave">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.prompt-cover { width: 56px; height: 40px; border-radius: 6px; display: block; }
.prompt-cover--empty { display: grid; place-items: center; background: var(--surface-canvas); color: var(--text-muted); font-size: 11px; }
.prompt-title { font-weight: 600; font-size: 13px; }
.prompt-desc { font-size: 12px; color: var(--text-secondary); margin-top: 2px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.tag-gap { margin-right: 4px; margin-bottom: 2px; }
.pager-row { display: flex; justify-content: flex-end; margin-top: 14px; }
.portal-alert { margin-bottom: 12px; }
.sub-section { border-top: 1px solid var(--border-subtle); padding-top: 12px; margin-bottom: 12px; }
.sub-section__head { display: flex; align-items: center; justify-content: space-between; font-size: 13px; font-weight: 600; margin-bottom: 8px; }
.row-line { display: grid; grid-template-columns: 1fr 1fr auto; gap: 8px; align-items: center; margin-bottom: 8px; }
.row-line--media { grid-template-columns: 96px 1fr 1fr auto; }
</style>
