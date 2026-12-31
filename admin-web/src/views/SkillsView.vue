<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { Plus, Refresh, Search } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  deleteAgentSkill,
  listAgentSkills,
  upsertAgentSkill,
  type AgentSkillDto,
  type AgentSkillUpsertBody,
} from '@/api/content'
import { formatDateTime } from '@/utils/format'

const loading = ref(false)
const saving = ref(false)
const skills = ref<AgentSkillDto[]>([])
const filter = reactive({ query: '', category: '', status: '' })
const dialogVisible = ref(false)
const form = reactive({
  id: '',
  key: '',
  name: '',
  category: '系统技能',
  description: '',
  logoUrl: '',
  sortOrder: null as number | null,
  enabled: true,
  visible: true,
  content: '',
})

const categoryOptions = computed(() =>
  Array.from(new Set(skills.value.map((item) => item.category).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
)

const filteredSkills = computed(() => {
  const query = filter.query.trim().toLowerCase()
  return skills.value.filter((item) => {
    if (filter.category && item.category !== filter.category) return false
    if (filter.status === 'enabled' && !item.enabled) return false
    if (filter.status === 'disabled' && item.enabled) return false
    if (filter.status === 'hidden' && item.visible) return false
    if (!query) return true
    return [item.name, item.key, item.category, item.description || ''].some((value) =>
      value.toLowerCase().includes(query),
    )
  })
})

async function load() {
  loading.value = true
  try {
    skills.value = await listAgentSkills()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载技能失败')
  } finally {
    loading.value = false
  }
}

function openCreate() {
  Object.assign(form, {
    id: '',
    key: '',
    name: '',
    category: filter.category || '系统技能',
    description: '',
    logoUrl: '',
    sortOrder: null,
    enabled: true,
    visible: true,
    content: '',
  })
  dialogVisible.value = true
}

function openEdit(row: AgentSkillDto) {
  Object.assign(form, {
    id: row.id,
    key: row.key,
    name: row.name,
    category: row.category,
    description: row.description || '',
    logoUrl: row.logoUrl || '',
    sortOrder: row.sortOrder ?? null,
    enabled: row.enabled,
    visible: row.visible,
    content: row.content,
  })
  dialogVisible.value = true
}

async function handleSave() {
  if (!form.name.trim()) return ElMessage.warning('请输入技能名称')
  if (!form.content.trim()) return ElMessage.warning('请输入技能内容')
  const logoUrl = form.logoUrl.trim()
  if (logoUrl) {
    try {
      const parsed = new URL(logoUrl)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('invalid')
    } catch {
      return ElMessage.warning('Logo 地址需为 http(s) 链接')
    }
  }
  saving.value = true
  try {
    const payload: AgentSkillUpsertBody = {
      ...(form.id ? { id: form.id } : {}),
      ...(form.key.trim() ? { key: form.key.trim() } : {}),
      name: form.name.trim(),
      description: form.description.trim() || null,
      logoUrl: logoUrl || null,
      category: form.category.trim() || '系统技能',
      enabled: form.enabled,
      visible: form.visible,
      sortOrder: form.sortOrder === null || Number.isNaN(form.sortOrder) ? null : Math.trunc(form.sortOrder),
      content: form.content,
    }
    await upsertAgentSkill(payload)
    ElMessage.success(form.id ? '技能已更新' : '技能已创建')
    dialogVisible.value = false
    await load()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    saving.value = false
  }
}

async function handleToggle(row: AgentSkillDto, field: 'enabled' | 'visible', value: boolean) {
  try {
    const updated = await upsertAgentSkill({ id: row.id, [field]: value })
    Object.assign(row, updated)
    ElMessage.success(value ? '已开启' : '已关闭')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新失败')
    await load()
  }
}

async function handleDelete(row: AgentSkillDto) {
  try {
    await ElMessageBox.confirm(`确认删除技能「${row.name}」？`, '删除技能', { type: 'warning' })
    await deleteAgentSkill(row.id)
    ElMessage.success('已删除')
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err instanceof Error ? err.message : '删除失败')
  }
}

onMounted(load)
</script>

<template>
  <div class="page-stack" v-loading="loading">
    <div class="surface-card">
      <div class="section-header">
        <div class="section-title">技能管理</div>
        <div class="page-toolbar-group">
          <el-input v-model="filter.query" clearable size="small" placeholder="搜索名称 / Key / 分类" :prefix-icon="Search" style="width: 220px" />
          <el-select v-model="filter.category" clearable size="small" placeholder="全部分类" style="width: 140px">
            <el-option v-for="category in categoryOptions" :key="category" :label="category" :value="category" />
          </el-select>
          <el-select v-model="filter.status" clearable size="small" placeholder="全部状态" style="width: 120px">
            <el-option label="已启用" value="enabled" />
            <el-option label="已停用" value="disabled" />
            <el-option label="未公开" value="hidden" />
          </el-select>
          <el-button size="small" :icon="Refresh" @click="load">刷新</el-button>
          <el-button type="primary" size="small" :icon="Plus" @click="openCreate">新建技能</el-button>
        </div>
      </div>
      <div class="section-body">
        <el-table :data="filteredSkills" row-key="id" stripe>
          <el-table-column label="技能" min-width="240">
            <template #default="{ row }">
              <div class="skill-cell">
                <el-avatar :size="34" shape="square" :src="row.logoUrl || undefined">{{ Array.from(row.name)[0] }}</el-avatar>
                <div class="skill-cell__text">
                  <div class="skill-cell__name">{{ row.name }}</div>
                  <div class="mono-text skill-cell__key">{{ row.key }}</div>
                </div>
              </div>
            </template>
          </el-table-column>
          <el-table-column prop="category" label="分类" width="120" />
          <el-table-column label="描述" min-width="220">
            <template #default="{ row }">
              <span class="skill-desc">{{ row.description || '—' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="排序" width="80" align="right">
            <template #default="{ row }"><span class="tabular-nums">{{ row.sortOrder ?? '—' }}</span></template>
          </el-table-column>
          <el-table-column label="启用" width="80" align="center">
            <template #default="{ row }">
              <el-switch :model-value="row.enabled" @change="(value: string | number | boolean) => handleToggle(row, 'enabled', Boolean(value))" />
            </template>
          </el-table-column>
          <el-table-column label="公开" width="80" align="center">
            <template #default="{ row }">
              <el-switch :model-value="row.visible" @change="(value: string | number | boolean) => handleToggle(row, 'visible', Boolean(value))" />
            </template>
          </el-table-column>
          <el-table-column label="更新时间" width="170">
            <template #default="{ row }"><span class="tabular-nums">{{ formatDateTime(row.updatedAt) }}</span></template>
          </el-table-column>
          <el-table-column label="操作" width="130" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" size="small" @click="openEdit(row)">编辑</el-button>
              <el-button link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </div>

    <el-dialog v-model="dialogVisible" :title="form.id ? '编辑技能' : '新建技能'" width="640px" top="6vh">
      <el-form label-position="top">
        <div class="grid-2">
          <el-form-item label="名称">
            <el-input v-model="form.name" maxlength="120" />
          </el-form-item>
          <el-form-item label="Key">
            <el-input v-model="form.key" :disabled="Boolean(form.id)" placeholder="留空自动生成" />
          </el-form-item>
        </div>
        <div class="grid-2">
          <el-form-item label="分类">
            <el-select v-model="form.category" filterable allow-create default-first-option style="width: 100%">
              <el-option v-for="category in categoryOptions" :key="category" :label="category" :value="category" />
            </el-select>
          </el-form-item>
          <el-form-item label="排序">
            <el-input-number v-model="form.sortOrder" :min="-9999" :max="9999" controls-position="right" style="width: 100%" />
          </el-form-item>
        </div>
        <el-form-item label="Logo 地址">
          <el-input v-model="form.logoUrl" placeholder="https://…" />
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="form.description" type="textarea" :rows="2" maxlength="400" />
        </el-form-item>
        <el-form-item label="技能内容（SKILL.md）">
          <el-input v-model="form.content" type="textarea" :rows="10" class="mono-input" />
        </el-form-item>
        <div class="switch-row">
          <el-form-item label="启用"><el-switch v-model="form.enabled" /></el-form-item>
          <el-form-item label="公开"><el-switch v-model="form.visible" /></el-form-item>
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
.switch-row { display: flex; gap: 28px; }
.skill-cell { display: flex; align-items: center; gap: 10px; }
.skill-cell__text { min-width: 0; }
.skill-cell__name { font-weight: 600; font-size: 13px; }
.skill-cell__key { color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skill-desc { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 12px; color: var(--text-secondary); }
.mono-input :deep(textarea) { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; }
</style>
