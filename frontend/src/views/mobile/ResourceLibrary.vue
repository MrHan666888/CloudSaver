<template>
  <div class="m-lib">
    <van-search
      v-model="keyword"
      class="m-lib__search"
      shape="round"
      placeholder="搜索我的资源…"
      @search="loadResources"
      @clear="loadResources"
    />

    <div class="m-lib__chips">
      <button
        class="m-chip"
        :class="{ active: activeCategory === '全部' }"
        @click="selectCategory('全部')"
      >
        全部
      </button>
      <button
        v-for="category in categories"
        :key="category.name"
        class="m-chip"
        :class="{ active: activeCategory === category.name }"
        @click="selectCategory(category.name)"
      >
        {{ category.name }} {{ category.count }}
      </button>
    </div>

    <div class="m-lib__stats">
      共 {{ total }} 条资源 · {{ formatSize(totalSize) }}
    </div>

    <p v-if="errorMsg" class="m-lib__error">{{ errorMsg }}</p>

    <div v-if="loading" class="m-lib__state">
      <van-loading size="22px" />
      <span>正在整理资源…</span>
    </div>

    <div v-else-if="items.length === 0" class="m-lib__state m-lib__state--empty">
      <span class="empty-icon">📦</span>
      <p>{{ hasFilter ? "没有匹配的资源" : "资源库还是空的，可在电脑端同步或新增" }}</p>
    </div>

    <div v-else class="m-lib__list">
      <div
        v-for="item in items"
        :key="item.resourceId"
        class="m-res"
        @click="openItem(item)"
      >
        <div class="m-res__icon">{{ iconForResource(item) }}</div>
        <div class="m-res__body">
          <div class="m-res__title">{{ item.title }}</div>
          <div class="m-res__meta">
            <span class="m-pill">{{ item.category }}</span>
            <span v-if="item.storageType" class="m-pill m-pill--storage">
              {{ storageLabel(item.storageType) }}
            </span>
            <span v-if="item.size" class="m-res__muted">{{ formatSize(item.size) }}</span>
            <span v-if="item.fileExt" class="m-res__muted">
              {{ item.fileExt.toUpperCase() }}
            </span>
          </div>
          <div v-if="item.description" class="m-res__desc">{{ item.description }}</div>
          <div v-if="item.tags.length" class="m-res__tags">
            <span v-for="tag in item.tags" :key="tag">#{{ tag }}</span>
          </div>
        </div>
        <van-icon
          v-if="item.kind !== 'note' && item.url"
          name="arrow"
          class="m-res__arrow"
        />
      </div>
    </div>

    <!-- 笔记/资源详情弹层 -->
    <van-popup
      v-model:show="detailVisible"
      round
      position="bottom"
      :style="{ padding: '18px 16px 30px', maxHeight: '82vh' }"
    >
      <div v-if="viewing" class="m-detail">
        <h3 class="m-detail__title">{{ viewing.title }}</h3>
        <div class="m-detail__meta">
          <span class="m-pill">{{ viewing.category }}</span>
          <span v-if="viewing.storageType" class="m-pill m-pill--storage">
            {{ storageLabel(viewing.storageType) }}
          </span>
          <span v-if="viewing.tags.length" class="m-detail__tags">
            {{ viewing.tags.map((tag) => `#${tag}`).join(" ") }}
          </span>
        </div>
        <p v-if="viewing.description" class="m-detail__desc">{{ viewing.description }}</p>
        <pre v-if="viewing.content" class="m-detail__content">{{ viewing.content }}</pre>
        <van-button
          v-if="viewing.url"
          type="primary"
          block
          round
          class="m-detail__btn"
          @click="openUrl(viewing.url)"
        >
          {{ viewing.kind === "netdisk_folder" ? "打开文件夹" : "打开资源" }}
        </van-button>
      </div>
    </van-popup>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import {
  formatSize,
  iconForResource,
  libraryApi,
  storageLabel,
  type LibraryFacet,
  type LibraryResource,
} from "@/api/resources";

const items = ref<LibraryResource[]>([]);
const categories = ref<LibraryFacet[]>([]);
const total = ref(0);
const totalSize = ref(0);
const loading = ref(false);
const errorMsg = ref("");
const keyword = ref("");
const activeCategory = ref("全部");
const detailVisible = ref(false);
const viewing = ref<LibraryResource | null>(null);

const hasFilter = computed(
  () => Boolean(keyword.value.trim()) || activeCategory.value !== "全部"
);

async function loadResources() {
  loading.value = true;
  errorMsg.value = "";
  try {
    const res = await libraryApi.list({
      q: keyword.value.trim() || undefined,
      category: activeCategory.value === "全部" ? undefined : activeCategory.value,
    });
    if (res.code === 0 && res.data) {
      items.value = res.data.items;
      categories.value = res.data.categories;
      total.value = res.data.total;
      totalSize.value = res.data.totalSize;
    } else {
      errorMsg.value = ("message" in res && res.message) || "加载失败";
    }
  } catch {
    errorMsg.value = "加载资源失败";
  } finally {
    loading.value = false;
  }
}

function selectCategory(name: string) {
  activeCategory.value = name;
  loadResources();
}

function openItem(item: LibraryResource) {
  if (item.kind === "note" || !item.url) {
    viewing.value = item;
    detailVisible.value = true;
    return;
  }
  openUrl(item.url);
}

function openUrl(url: string) {
  window.open(url, "_blank", "noopener,noreferrer");
}

onMounted(() => {
  loadResources();
});
</script>

<style lang="scss" scoped>
.m-lib {
  padding: 0 12px 84px;

  &__search {
    padding: 8px 0 4px;
    background: transparent;
  }

  &__chips {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    padding: 6px 0 8px;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }
  }

  &__stats {
    font-size: 12px;
    color: #6b7280;
    margin-bottom: 10px;
  }

  &__error {
    color: #ff4d4f;
    font-size: 12px;
  }

  &__state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 48px 0;
    color: #6b7280;
    font-size: 13px;

    &--empty .empty-icon {
      font-size: 38px;
    }
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
}

.m-chip {
  flex: 0 0 auto;
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid rgba(0, 0, 0, 0.1);
  background: transparent;
  color: #6b7280;
  font-size: 12px;

  &.active {
    border-color: var(--theme-primary, #409eff);
    background: rgba(64, 158, 255, 0.12);
    color: var(--theme-primary, #409eff);
  }
}

.m-res {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px;
  border-radius: 14px;
  border: 1px solid rgba(0, 0, 0, 0.07);
  background: var(--theme-card-bg, #fff);

  &__icon {
    width: 38px;
    height: 38px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 10px;
    background: rgba(64, 158, 255, 0.1);
    font-size: 20px;
  }

  &__body {
    flex: 1;
    min-width: 0;
  }

  &__title {
    font-size: 14px;
    font-weight: 600;
    line-height: 1.4;
    margin-bottom: 5px;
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
    gap: 5px;
    font-size: 11px;
  }

  &__muted {
    color: #6b7280;
  }

  &__desc {
    margin-top: 5px;
    font-size: 12px;
    color: #6b7280;
    line-height: 1.5;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  &__tags {
    margin-top: 5px;
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    font-size: 11px;
    color: var(--theme-primary, #409eff);
  }

  &__arrow {
    align-self: center;
    color: #c0c4cc;
  }
}

.m-pill {
  display: inline-flex;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.06);
  font-size: 10px;
  color: #4b5563;

  &--storage {
    background: rgba(64, 158, 255, 0.12);
    color: var(--theme-primary, #409eff);
  }
}

.m-detail {
  &__title {
    margin: 0 0 8px;
    font-size: 17px;
    line-height: 1.4;
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    margin-bottom: 10px;
  }

  &__tags {
    color: var(--theme-primary, #409eff);
  }

  &__desc {
    margin: 0 0 10px;
    font-size: 13px;
    color: #6b7280;
    line-height: 1.6;
  }

  &__content {
    margin: 0;
    padding: 12px;
    max-height: 42vh;
    overflow: auto;
    border-radius: 10px;
    background: rgba(15, 23, 42, 0.04);
    font-family: inherit;
    font-size: 13px;
    line-height: 1.75;
    white-space: pre-wrap;
    word-break: break-word;
  }

  &__btn {
    margin-top: 14px;
  }
}
</style>
