<template>
  <div class="library">
    <header class="library__head">
      <div>
        <p class="library__eyebrow">JynTau Resource Hub</p>
        <h1 class="library__title">资源库</h1>
        <p class="library__subtitle">
          网盘资源与个人文档统一收录 · 共 {{ total }} 条 · {{ formatSize(totalSize) }}
        </p>
      </div>
    </header>

    <section class="library__toolbar">
      <el-input
        v-model="keyword"
        class="library__search"
        placeholder="搜索标题、路径、标签或说明…"
        clearable
        :prefix-icon="Search"
        @keyup.enter="loadResources"
        @clear="loadResources"
      />
      <div class="library__filters">
        <button
          class="chip"
          :class="{ active: activeCategory === '全部' }"
          @click="selectCategory('全部')"
        >
          全部
        </button>
        <button
          v-for="category in categories"
          :key="category.name"
          class="chip"
          :class="{ active: activeCategory === category.name }"
          @click="selectCategory(category.name)"
        >
          {{ category.name }} <span class="chip__count">{{ category.count }}</span>
        </button>
      </div>
      <div class="library__actions">
        <el-select
          v-model="activeKind"
          placeholder="全部类型"
          clearable
          style="width: 130px"
          @change="loadResources"
        >
          <el-option
            v-for="(label, value) in KIND_LABELS"
            :key="value"
            :label="label"
            :value="value"
          />
        </el-select>
        <el-select
          v-model="activeStorage"
          placeholder="全部网盘"
          clearable
          style="width: 130px"
          @change="loadResources"
        >
          <el-option
            v-for="storage in storages"
            :key="storage.name"
            :label="storageLabel(storage.name)"
            :value="storage.name"
          />
        </el-select>
        <el-button :icon="Search" @click="loadResources">搜索</el-button>
        <el-button v-if="isAdmin" type="primary" :icon="Plus" @click="openCreate">
          新增文档
        </el-button>
      </div>
    </section>

    <div v-if="loading" class="library__state">
      <el-icon class="is-loading"><Loading /></el-icon>
      <span>正在整理资源…</span>
    </div>

    <div v-else-if="items.length === 0" class="library__state library__state--empty">
      <span class="empty-icon">📦</span>
      <p class="empty-title">{{ hasFilter ? "没有匹配的资源" : "资源库还是空的" }}</p>
      <p class="empty-desc">
        {{
          hasFilter
            ? "换个关键词或清除筛选条件试试。"
            : "在服务器执行 OpenList 同步脚本，或点击右上角「新增文档」开始收录。"
        }}
      </p>
    </div>

    <div v-else class="library__grid">
      <article
        v-for="item in items"
        :key="item.resourceId"
        class="res-card"
        @click="openItem(item)"
      >
        <div class="res-card__top">
          <div class="res-card__icon">{{ iconForResource(item) }}</div>
          <div class="res-card__heading">
            <h2 class="res-card__title" :title="item.title">{{ item.title }}</h2>
            <div class="res-card__meta">
              <span class="pill">{{ item.category }}</span>
              <span v-if="item.storageType" class="pill pill--storage">
                {{ storageLabel(item.storageType) }}
              </span>
              <span v-if="item.size" class="muted">{{ formatSize(item.size) }}</span>
              <span v-if="item.fileExt" class="muted">{{ item.fileExt.toUpperCase() }}</span>
              <span v-else class="muted">{{ KIND_LABELS[item.kind] || item.kind }}</span>
            </div>
          </div>
          <el-dropdown v-if="isAdmin" trigger="click" @command="handleCommand($event, item)">
            <el-button text circle :icon="MoreFilled" @click.stop />
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="edit">编辑</el-dropdown-item>
                <el-dropdown-item command="delete" divided>删除</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>

        <p v-if="item.description" class="res-card__desc">{{ item.description }}</p>
        <p v-if="item.sourceKey" class="res-card__path" :title="item.sourceKey">
          {{ item.sourceKey }}
        </p>

        <div v-if="item.tags.length" class="res-card__tags">
          <span v-for="tag in item.tags" :key="tag" class="tag"># {{ tag }}</span>
        </div>

        <footer class="res-card__footer">
          <el-button
            v-if="item.kind === 'note'"
            size="small"
            type="primary"
            @click.stop="viewNote(item)"
          >
            查看内容
          </el-button>
          <el-button
            v-else-if="item.url"
            size="small"
            type="primary"
            :icon="LinkIcon"
            @click.stop="openUrl(item.url)"
          >
            {{ item.kind === "netdisk_folder" ? "打开文件夹" : "打开资源" }}
          </el-button>
          <el-button v-else size="small" disabled>暂无链接</el-button>
          <span class="res-card__date">{{ formatDate(item.updatedAt) }}</span>
        </footer>
      </article>
    </div>

    <!-- 新增/编辑弹窗 -->
    <el-dialog
      v-model="dialogVisible"
      :title="dialogMode === 'create' ? '收录新资源' : '编辑资源'"
      width="560px"
      destroy-on-close
    >
      <el-form label-position="top" class="library-form">
        <el-form-item label="标题" required>
          <el-input v-model="form.title" placeholder="文档或资源的标题" maxlength="120" />
        </el-form-item>
        <div class="library-form__row">
          <el-form-item label="类型">
            <el-select v-model="form.kind" style="width: 100%">
              <el-option
                v-for="(label, value) in KIND_LABELS"
                :key="value"
                :label="label"
                :value="value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="分类">
            <el-select
              v-model="form.category"
              filterable
              allow-create
              default-first-option
              placeholder="选择或输入新分类"
              style="width: 100%"
            >
              <el-option v-for="category in categories" :key="category.name" :label="category.name" :value="category.name" />
            </el-select>
          </el-form-item>
        </div>
        <el-form-item label="标签（逗号或空格分隔）">
          <el-input v-model="form.tagsText" placeholder="如：AI工具, 教程, 待整理" />
        </el-form-item>
        <el-form-item v-if="form.kind === 'doc_link' || form.kind === 'netdisk_file' || form.kind === 'netdisk_folder'" label="资源链接">
          <el-input v-model="form.url" placeholder="https://..." />
        </el-form-item>
        <el-form-item label="一句话说明 / 收录理由">
          <el-input v-model="form.description" type="textarea" :rows="2" placeholder="它是什么、为什么值得收藏" />
        </el-form-item>
        <el-form-item v-if="form.kind === 'note'" label="文档正文（支持 Markdown 文本）">
          <el-input v-model="form.content" type="textarea" :rows="8" placeholder="在这里直接写笔记或粘贴文档内容" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="saveResource">保存</el-button>
      </template>
    </el-dialog>

    <!-- 笔记查看弹窗 -->
    <el-dialog v-model="noteVisible" :title="viewing?.title || '文档内容'" width="720px">
      <div v-if="viewing" class="note-view">
        <div class="note-view__meta">
          <span class="pill">{{ viewing.category }}</span>
          <span v-for="tag in viewing.tags" :key="tag" class="tag"># {{ tag }}</span>
        </div>
        <p v-if="viewing.description" class="note-view__desc">{{ viewing.description }}</p>
        <pre class="note-view__content">{{ viewing.content || "（暂无正文）" }}</pre>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  Link as LinkIcon,
  Loading,
  MoreFilled,
  Plus,
  Search,
} from "@element-plus/icons-vue";
import {
  KIND_LABELS,
  formatSize,
  getCurrentUserRole,
  iconForResource,
  libraryApi,
  storageLabel,
  type LibraryFacet,
  type LibraryResource,
} from "@/api/resources";

const items = ref<LibraryResource[]>([]);
const categories = ref<LibraryFacet[]>([]);
const storages = ref<LibraryFacet[]>([]);
const total = ref(0);
const totalSize = ref(0);
const loading = ref(false);
const keyword = ref("");
const activeCategory = ref("全部");
const activeKind = ref("");
const activeStorage = ref("");
const isAdmin = ref(false);

const dialogVisible = ref(false);
const dialogMode = ref<"create" | "edit">("create");
const editingId = ref("");
const saving = ref(false);
const form = reactive({
  title: "",
  kind: "doc_link",
  category: "未分类",
  tagsText: "",
  url: "",
  description: "",
  content: "",
});

const noteVisible = ref(false);
const viewing = ref<LibraryResource | null>(null);

const hasFilter = computed(
  () =>
    Boolean(keyword.value.trim()) ||
    activeCategory.value !== "全部" ||
    Boolean(activeKind.value) ||
    Boolean(activeStorage.value)
);

/** 日期格式化：YYYY-MM-DD */
function formatDate(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** 拉取资源列表与筛选项 */
async function loadResources() {
  loading.value = true;
  try {
    const res = await libraryApi.list({
      q: keyword.value.trim() || undefined,
      category: activeCategory.value === "全部" ? undefined : activeCategory.value,
      kind: activeKind.value || undefined,
      storageType: activeStorage.value || undefined,
    });
    if (res.code === 0 && res.data) {
      items.value = res.data.items;
      categories.value = res.data.categories;
      storages.value = res.data.storages;
      total.value = res.data.total;
      totalSize.value = res.data.totalSize;
    } else {
      ElMessage.error(("message" in res && res.message) || "加载失败");
    }
  } catch {
    ElMessage.error("加载资源失败");
  } finally {
    loading.value = false;
  }
}

/** 切换分类 chip */
function selectCategory(name: string) {
  activeCategory.value = name;
  loadResources();
}

/** 打开资源：笔记弹详情，其余直接打开外链 */
function openItem(item: LibraryResource) {
  if (item.kind === "note" || !item.url) {
    viewNote(item);
    return;
  }
  openUrl(item.url);
}

function viewNote(item: LibraryResource) {
  viewing.value = item;
  noteVisible.value = true;
}

function openUrl(url: string) {
  window.open(url, "_blank", "noopener,noreferrer");
}

function openCreate() {
  dialogMode.value = "create";
  editingId.value = "";
  Object.assign(form, {
    title: "",
    kind: "doc_link",
    category: activeCategory.value !== "全部" ? activeCategory.value : "未分类",
    tagsText: "",
    url: "",
    description: "",
    content: "",
  });
  dialogVisible.value = true;
}

function openEdit(item: LibraryResource) {
  dialogMode.value = "edit";
  editingId.value = item.resourceId;
  Object.assign(form, {
    title: item.title,
    kind: item.kind,
    category: item.category,
    tagsText: item.tags.join(", "),
    url: item.url,
    description: item.description,
    content: item.content,
  });
  dialogVisible.value = true;
}

/** 解析标签文本为数组 */
function parseTags(text: string): string[] {
  return Array.from(
    new Set(
      text
        .split(/[,，\s]+/)
        .map((tag) => tag.trim())
        .filter(Boolean)
    )
  );
}

async function saveResource() {
  if (!form.title.trim()) {
    ElMessage.warning("请填写标题");
    return;
  }
  saving.value = true;
  const payload = {
    title: form.title.trim(),
    kind: form.kind,
    category: form.category.trim() || "未分类",
    tags: parseTags(form.tagsText),
    url: form.url.trim(),
    description: form.description.trim(),
    content: form.content,
  };
  try {
    const res =
      dialogMode.value === "create"
        ? await libraryApi.create(payload)
        : await libraryApi.update(editingId.value, payload);
    if (res.code === 0) {
      ElMessage.success(dialogMode.value === "create" ? "已收录" : "已保存");
      dialogVisible.value = false;
      await loadResources();
    } else {
      ElMessage.error(("message" in res && res.message) || "保存失败");
    }
  } catch {
    ElMessage.error("保存失败");
  } finally {
    saving.value = false;
  }
}

async function removeResource(item: LibraryResource) {
  try {
    await ElMessageBox.confirm(`确定删除「${item.title}」吗？`, "删除确认", {
      type: "warning",
      confirmButtonText: "删除",
      cancelButtonText: "取消",
    });
  } catch {
    return;
  }
  const res = await libraryApi.remove(item.resourceId);
  if (res.code === 0) {
    ElMessage.success("已删除");
    await loadResources();
  } else {
    ElMessage.error(("message" in res && res.message) || "删除失败");
  }
}

function handleCommand(command: string, item: LibraryResource) {
  if (command === "edit") {
    openEdit(item);
  } else if (command === "delete") {
    removeResource(item);
  }
}

onMounted(() => {
  isAdmin.value = getCurrentUserRole() === 1;
  loadResources();
});
</script>

<style lang="scss" scoped>
.library {
  min-height: 100%;
  padding: 4px 4px 24px;
  color: var(--theme-text-primary, #1f2937);

  &__eyebrow {
    margin: 0 0 6px;
    font-size: 12px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--theme-primary, #409eff);
  }

  &__title {
    margin: 0;
    font-size: 26px;
    font-weight: 700;
  }

  &__subtitle {
    margin: 6px 0 0;
    font-size: 13px;
    color: var(--theme-text-regular, #6b7280);
  }

  &__toolbar {
    margin-top: 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  &__search {
    max-width: 460px;
  }

  &__filters {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  &__state {
    margin-top: 48px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    color: var(--theme-text-regular, #6b7280);

    &--empty .empty-icon {
      font-size: 42px;
    }

    .empty-title {
      margin: 0;
      font-size: 16px;
      font-weight: 600;
      color: var(--theme-text-primary, #1f2937);
    }

    .empty-desc {
      margin: 0;
      font-size: 13px;
    }
  }

  &__grid {
    margin-top: 18px;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 14px;
  }
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid rgba(0, 0, 0, 0.1);
  background: transparent;
  color: var(--theme-text-regular, #6b7280);
  font-size: 13px;
  cursor: pointer;
  transition: all 0.18s ease;

  &:hover {
    border-color: var(--theme-primary, #409eff);
    color: var(--theme-primary, #409eff);
  }

  &.active {
    border-color: var(--theme-primary, #409eff);
    background: rgba(64, 158, 255, 0.12);
    color: var(--theme-primary, #409eff);
  }

  &__count {
    font-size: 11px;
    opacity: 0.7;
  }
}

.res-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border-radius: 16px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  background: var(--theme-card-bg, #ffffff);
  cursor: pointer;
  transition: all 0.2s ease;

  &:hover {
    transform: translateY(-2px);
    border-color: rgba(64, 158, 255, 0.45);
    box-shadow: 0 10px 26px rgba(15, 23, 42, 0.08);
  }

  &__top {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }

  &__icon {
    width: 42px;
    height: 42px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 12px;
    background: rgba(64, 158, 255, 0.1);
    font-size: 22px;
  }

  &__heading {
    flex: 1;
    min-width: 0;
  }

  &__title {
    margin: 0 0 6px;
    font-size: 15px;
    font-weight: 600;
    line-height: 1.4;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    word-break: break-word;
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 12px;

    .muted {
      color: var(--theme-text-regular, #6b7280);
    }
  }

  &__desc {
    margin: 0;
    font-size: 13px;
    line-height: 1.55;
    color: var(--theme-text-regular, #6b7280);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  &__path {
    margin: 0;
    font-size: 11px;
    color: #94a3b8;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  &__footer {
    margin-top: auto;
    padding-top: 8px;
    border-top: 1px solid rgba(0, 0, 0, 0.06);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  &__date {
    font-size: 11px;
    color: #94a3b8;
  }
}

.pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.06);
  font-size: 11px;
  color: var(--theme-text-regular, #4b5563);

  &--storage {
    background: rgba(64, 158, 255, 0.12);
    color: var(--theme-primary, #409eff);
  }
}

.tag {
  display: inline-flex;
  padding: 2px 8px;
  border-radius: 6px;
  background: rgba(64, 158, 255, 0.08);
  color: var(--theme-primary, #409eff);
  font-size: 11px;
}

.library-form {
  &__row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
}

.note-view {
  &__meta {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 10px;
  }

  &__desc {
    margin: 0 0 12px;
    font-size: 13px;
    color: #6b7280;
  }

  &__content {
    margin: 0;
    padding: 14px;
    max-height: 55vh;
    overflow: auto;
    border-radius: 12px;
    background: rgba(15, 23, 42, 0.04);
    font-family: inherit;
    font-size: 13.5px;
    line-height: 1.75;
    white-space: pre-wrap;
    word-break: break-word;
  }
}
</style>
