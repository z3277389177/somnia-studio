<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { Plus, Refresh } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  deleteAdminProject,
  deleteAgentSkill,
  deleteNodePreset,
  getPromptLibrarySummary,
  listAdminProjects,
  listAgentSkills,
  listBuiltInCapabilities,
  listKnowledgeCards,
  listNodePresets,
  listPromptLibraryCrawls,
  resumePromptLibraryCrawl,
  startPromptLibraryCrawl,
  syncKnowledgeBase,
  updateAdminProject,
  updateBuiltInCapability,
  upsertAgentSkill,
  upsertNodePreset,
  type AdminProjectDto,
  type AgentSkillDto,
  type BuiltInCapabilityDto,
  type KnowledgeCardDto,
  type NodePresetDto,
  type PromptLibraryCrawlRun,
  type PromptLibrarySummary,
} from '@/api/content'
import { formatDateTime, formatNumber } from '@/utils/format'

const activeTab = ref<'projects' | 'prompts' | 'skills' | 'knowledge'>('projects')
const loading = ref(false)

// 项目
const projectQuery = ref('')
const projects = ref<AdminProjectDto[]>([])

// 提示词采集
const promptSummary = ref<PromptLibrarySummary | null>(null)
const crawls = ref<PromptLibraryCrawlRun[]>([])

// Agent 技能 / 内置能力 / 预设
const skills = ref<AgentSkillDto[]>([])
const builtIns = ref<BuiltInCapabilityDto[]>([])
const presets = ref<NodePresetDto[]>([])
const skillDialog = ref(false)
const skillForm = reactive({
  id: '',
  key: '',
  name: '',
  category: '',
  description: '',
  content: '',
  enabled: true,
  visible: true,
})
const presetDialog = ref(false)
const presetForm = reactive({
  id: '',
  title: '',
  type: 'text' as 'text' | 'image' | 'video',
  prompt: '',
  description: '',
  enabled: true,
})

// 知识库
const knowledgeCards = ref<KnowledgeCardDto[]>([])
const knowledgeQuery = ref('')
const knowledgeError = ref('')
const syncingKnowledge = ref(false)

async function loadProjects() {
  loading.value = true
  try {
    projects.value = await listAdminProjects({ q: projectQuery.value.trim() || undefined, limit: 200 })
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载项目失败')
  } finally {
    loading.value = false
  }
}

async function handleTogglePublic(row: AdminProjectDto, val: boolean) {
  try {
    await updateAdminProject(row.id, { isPublic: val })
    row.isPublic = val
    ElMessage.success(val ? '已设为公开模板' : '已取消公开')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新失败')
  }
}

async function handleDeleteProject(row: AdminProjectDto) {
  await ElMessageBox.confirm(`确认删除项目「${row.name}」？`, '删除项目', { type: 'warning' })
  try {
    await deleteAdminProject(row.id)
    ElMessage.success('已删除')
    await loadProjects()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '删除失败')
  }
}

async function loadPrompts() {
  loading.value = true
  try {
    const [s, c] = await Promise.all([getPromptLibrarySummary(), listPromptLibraryCrawls()])
    promptSummary.value = s
    crawls.value = c
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载提示词库失败')
  } finally {
    loading.value = false
  }
}

async function handleStartCrawl() {
  try {
    await startPromptLibraryCrawl()
    ElMessage.success('采集任务已启动')
    await loadPrompts()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '启动失败')
  }
}

async function handleResumeCrawl(id: string) {
  try {
    await resumePromptLibraryCrawl(id)
    ElMessage.success('已触发断点续采')
    await loadPrompts()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '续采失败')
  }
}

async function loadSkills() {
  loading.value = true
  try {
    const [s, b, p] = await Promise.all([
      listAgentSkills(),
      listBuiltInCapabilities(),
      listNodePresets(),
    ])
    skills.value = s
    builtIns.value = b
    presets.value = p
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载能力配置失败')
  } finally {
    loading.value = false
  }
}

function openSkillDialog(row?: AgentSkillDto) {
  skillForm.id = row?.id || ''
  skillForm.key = row?.key || ''
  skillForm.name = row?.name || ''
  skillForm.category = row?.category || ''
  skillForm.description = row?.description || ''
  skillForm.content = row?.content || ''
  skillForm.enabled = row?.enabled ?? true
  skillForm.visible = row?.visible ?? true
  skillDialog.value = true
}

async function handleSaveSkill() {
  if (!skillForm.name.trim()) return ElMessage.warning('请输入技能名称')
  try {
    await upsertAgentSkill({
      id: skillForm.id || undefined,
      key: skillForm.key.trim() || undefined,
      name: skillForm.name.trim(),
      category: skillForm.category.trim() || undefined,
      description: skillForm.description.trim() || undefined,
      content: skillForm.content,
      enabled: skillForm.enabled,
      visible: skillForm.visible,
    })
    ElMessage.success('技能已保存')
    skillDialog.value = false
    await loadSkills()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  }
}

async function handleDeleteSkill(row: AgentSkillDto) {
  await ElMessageBox.confirm(`确认删除技能「${row.name}」？`, '删除技能', { type: 'warning' })
  try {
    await deleteAgentSkill(row.id)
    ElMessage.success('已删除')
    await loadSkills()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '删除失败')
  }
}

async function handleToggleBuiltIn(row: BuiltInCapabilityDto, enabled: boolean) {
  try {
    await updateBuiltInCapability(row.key, enabled)
    row.enabled = enabled
    ElMessage.success('能力状态已更新')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新失败')
  }
}

function openPresetDialog(row?: NodePresetDto) {
  presetForm.id = row?.id || ''
  presetForm.title = row?.title || ''
  presetForm.type = row?.type || 'text'
  presetForm.prompt = row?.prompt || ''
  presetForm.description = row?.description || ''
  presetForm.enabled = row?.enabled ?? true
  presetDialog.value = true
}

async function handleSavePreset() {
  if (!presetForm.title.trim() || !presetForm.prompt.trim()) return ElMessage.warning('请填写标题和 Prompt')
  try {
    await upsertNodePreset({
      id: presetForm.id || undefined,
      title: presetForm.title.trim(),
      type: presetForm.type,
      prompt: presetForm.prompt,
      description: presetForm.description.trim() || undefined,
      enabled: presetForm.enabled,
    })
    ElMessage.success('预设已保存')
    presetDialog.value = false
    await loadSkills()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  }
}

async function handleDeletePreset(row: NodePresetDto) {
  await ElMessageBox.confirm(`确认删除预设「${row.title}」？`, '删除预设', { type: 'warning' })
  try {
    await deleteNodePreset(row.id)
    ElMessage.success('已删除')
    await loadSkills()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '删除失败')
  }
}

async function loadKnowledge() {
  loading.value = true
  knowledgeError.value = ''
  try {
    const res = await listKnowledgeCards({ query: knowledgeQuery.value.trim() || undefined, page: 1, pageSize: 50 })
    knowledgeCards.value = res.cards
  } catch (err) {
    knowledgeCards.value = []
    knowledgeError.value = err instanceof Error ? err.message : '加载知识库失败'
  } finally {
    loading.value = false
  }
}

async function handleSyncKnowledge() {
  syncingKnowledge.value = true
  try {
    const res = await syncKnowledgeBase()
    ElMessage.success(`同步完成（${res.indexedCards ?? 0}/${res.totalCards ?? 0}）`)
    await loadKnowledge()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '同步失败')
  } finally {
    syncingKnowledge.value = false
  }
}

function handleTabChange() {
  if (activeTab.value === 'projects') loadProjects()
  else if (activeTab.value === 'prompts') loadPrompts()
  else if (activeTab.value === 'skills') loadSkills()
  else loadKnowledge()
}

onMounted(loadProjects)
</script>

<template>
  <div class="page-stack" v-loading="loading">
    <el-tabs v-model="activeTab" @tab-change="handleTabChange">
      <el-tab-pane label="项目与模板" name="projects">
        <div class="surface-card">
          <div class="section-header">
            <div class="page-toolbar-group">
              <el-input v-model="projectQuery" size="small" clearable placeholder="搜索项目名" style="width: 220px" @keyup.enter="loadProjects" />
              <el-button type="primary" size="small" @click="loadProjects">搜索</el-button>
            </div>
            <el-button size="small" :icon="Refresh" @click="loadProjects">刷新</el-button>
          </div>
          <div class="section-body">
            <el-table :data="projects" stripe>
              <el-table-column prop="name" label="项目名称" min-width="180" />
              <el-table-column label="作者" width="140">
                <template #default="{ row }">{{ row.ownerName || row.owner || row.ownerId }}</template>
              </el-table-column>
              <el-table-column label="公开模板" width="95">
                <template #default="{ row }">
                  <el-switch :model-value="row.isPublic" @change="(v: string | number | boolean) => handleTogglePublic(row, Boolean(v))" />
                </template>
              </el-table-column>
              <el-table-column prop="cloneCount" label="复用" width="80" align="right" />
              <el-table-column prop="sortWeight" label="权重" width="80" align="right" />
              <el-table-column label="更新时间" width="165">
                <template #default="{ row }">{{ formatDateTime(row.updatedAt) }}</template>
              </el-table-column>
              <el-table-column label="操作" width="90" fixed="right">
                <template #default="{ row }">
                  <el-button link type="danger" size="small" @click="handleDeleteProject(row)">删除</el-button>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="提示词库采集" name="prompts">
        <div class="page-stack">
          <div v-if="promptSummary" class="kpi-grid">
            <div class="kpi-card"><div class="kpi-card__label">词条总数</div><div class="kpi-card__value">{{ formatNumber(promptSummary.entryCount) }}</div></div>
            <div class="kpi-card"><div class="kpi-card__label">媒体素材</div><div class="kpi-card__value">{{ formatNumber(promptSummary.mediaCount) }}</div></div>
            <div class="kpi-card"><div class="kpi-card__label">来源数</div><div class="kpi-card__value">{{ formatNumber(promptSummary.sourceCount) }}</div></div>
            <div class="kpi-card"><div class="kpi-card__label">覆盖模型</div><div class="kpi-card__value">{{ formatNumber(promptSummary.modelCount) }}</div></div>
          </div>

          <div class="surface-card">
            <div class="section-header">
              <div class="section-title">采集任务历史</div>
              <div class="page-toolbar-group">
                <el-button type="primary" size="small" @click="handleStartCrawl">发起采集</el-button>
                <el-button size="small" :icon="Refresh" @click="loadPrompts">刷新</el-button>
              </div>
            </div>
            <div class="section-body">
              <el-table :data="crawls" stripe>
                <el-table-column prop="id" label="ID" width="160" show-overflow-tooltip />
                <el-table-column prop="status" label="状态" width="110" />
                <el-table-column label="导入 / 发现" width="130">
                  <template #default="{ row }">{{ row.importedCount }} / {{ row.discoveredCount }}</template>
                </el-table-column>
                <el-table-column prop="failedCount" label="失败" width="80" />
                <el-table-column label="创建时间" width="165">
                  <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
                </el-table-column>
                <el-table-column label="操作" width="100" fixed="right">
                  <template #default="{ row }">
                    <el-button link type="primary" size="small" @click="handleResumeCrawl(row.id)">续采</el-button>
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="技能与节点预设" name="skills">
        <div class="page-stack">
          <div class="surface-card">
            <div class="section-header">
              <div class="section-title">内置能力开关</div>
            </div>
            <div class="section-body">
              <el-table :data="builtIns" stripe size="small">
                <el-table-column prop="key" label="能力 Key" width="220" />
                <el-table-column prop="name" label="名称" min-width="160" />
                <el-table-column label="启用" width="90">
                  <template #default="{ row }">
                    <el-switch :model-value="row.enabled" @change="(v: string | number | boolean) => handleToggleBuiltIn(row, Boolean(v))" />
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </div>

          <div class="surface-card">
            <div class="section-header">
              <div class="section-title">Agent Skills ({{ skills.length }})</div>
              <el-button type="primary" size="small" :icon="Plus" @click="openSkillDialog()">新增技能</el-button>
            </div>
            <div class="section-body">
              <el-table :data="skills" stripe size="small">
                <el-table-column prop="name" label="名称" min-width="150" />
                <el-table-column prop="key" label="Key" width="150" />
                <el-table-column prop="category" label="分类" width="120" />
                <el-table-column label="状态" width="90">
                  <template #default="{ row }">
                    <el-tag :type="row.enabled ? 'success' : 'info'" size="small">{{ row.enabled ? '启用' : '停用' }}</el-tag>
                  </template>
                </el-table-column>
                <el-table-column label="操作" width="130" fixed="right">
                  <template #default="{ row }">
                    <el-button link type="primary" size="small" @click="openSkillDialog(row)">编辑</el-button>
                    <el-button link type="danger" size="small" @click="handleDeleteSkill(row)">删除</el-button>
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </div>

          <div class="surface-card">
            <div class="section-header">
              <div class="section-title">AI 节点预设 ({{ presets.length }})</div>
              <el-button type="primary" size="small" :icon="Plus" @click="openPresetDialog()">新增预设</el-button>
            </div>
            <div class="section-body">
              <el-table :data="presets" stripe size="small">
                <el-table-column prop="title" label="标题" min-width="160" />
                <el-table-column prop="type" label="类型" width="90" />
                <el-table-column prop="prompt" label="Prompt" min-width="240" show-overflow-tooltip />
                <el-table-column label="操作" width="130" fixed="right">
                  <template #default="{ row }">
                    <el-button link type="primary" size="small" @click="openPresetDialog(row)">编辑</el-button>
                    <el-button link type="danger" size="small" @click="handleDeletePreset(row)">删除</el-button>
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="知识库" name="knowledge">
        <div class="surface-card">
          <div class="section-header">
            <div class="page-toolbar-group">
              <el-input v-model="knowledgeQuery" size="small" clearable placeholder="检索知识卡片" style="width: 240px" @keyup.enter="loadKnowledge" />
              <el-button type="primary" size="small" @click="loadKnowledge">检索</el-button>
            </div>
            <el-button type="primary" plain size="small" :loading="syncingKnowledge" @click="handleSyncKnowledge">同步索引</el-button>
          </div>
          <div class="section-body">
            <el-alert v-if="knowledgeError" :title="knowledgeError" type="error" show-icon :closable="false" />
            <el-table v-else v-loading="loading" :data="knowledgeCards" stripe>
              <el-table-column prop="id" label="ID" width="180" show-overflow-tooltip />
              <el-table-column prop="title" label="标题" min-width="200" />
              <el-table-column prop="domain" label="领域" width="130" />
              <el-table-column prop="facet" label="维度" width="130" />
            </el-table>
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="skillDialog" title="Agent 技能" width="520px">
      <el-form label-position="top">
        <el-form-item label="名称"><el-input v-model="skillForm.name" /></el-form-item>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
          <el-form-item label="Key"><el-input v-model="skillForm.key" /></el-form-item>
          <el-form-item label="分类"><el-input v-model="skillForm.category" /></el-form-item>
        </div>
        <el-form-item label="描述"><el-input v-model="skillForm.description" /></el-form-item>
        <el-form-item label="内容"><el-input v-model="skillForm.content" type="textarea" :rows="5" /></el-form-item>
        <div style="display: flex; gap: 20px">
          <el-checkbox v-model="skillForm.enabled">启用</el-checkbox>
          <el-checkbox v-model="skillForm.visible">可见</el-checkbox>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="skillDialog = false">取消</el-button>
        <el-button type="primary" @click="handleSaveSkill">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="presetDialog" title="AI 节点预设" width="500px">
      <el-form label-position="top">
        <el-form-item label="标题"><el-input v-model="presetForm.title" /></el-form-item>
        <el-form-item label="类型">
          <el-select v-model="presetForm.type" style="width: 100%">
            <el-option label="文本 (text)" value="text" />
            <el-option label="图片 (image)" value="image" />
            <el-option label="视频 (video)" value="video" />
          </el-select>
        </el-form-item>
        <el-form-item label="Prompt"><el-input v-model="presetForm.prompt" type="textarea" :rows="5" /></el-form-item>
        <el-form-item label="启用"><el-switch v-model="presetForm.enabled" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="presetDialog = false">取消</el-button>
        <el-button type="primary" @click="handleSavePreset">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>
