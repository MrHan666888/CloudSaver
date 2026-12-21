import request from "@/utils/request";
import type { RequestResult } from "@/types/response";

export interface LibraryResource {
  resourceId: string;
  title: string;
  kind: string;
  category: string;
  tags: string[];
  storageType: string;
  sourceKey: string | null;
  url: string;
  fileExt: string;
  size: number | null;
  description: string;
  content: string;
  status: string;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryFacet {
  name: string;
  count: number;
}

export interface LibraryListData {
  items: LibraryResource[];
  total: number;
  totalSize: number;
  categories: LibraryFacet[];
  storages: LibraryFacet[];
  kinds: LibraryFacet[];
}

export interface LibraryQuery {
  q?: string;
  category?: string;
  kind?: string;
  storageType?: string;
  status?: string;
}

export interface LibraryPayload {
  title: string;
  kind?: string;
  category?: string;
  tags?: string[];
  storageType?: string;
  url?: string;
  description?: string;
  content?: string;
  status?: string;
  isFavorite?: boolean;
}

export const libraryApi = {
  list(query: LibraryQuery = {}) {
    return request.get<LibraryListData>("/api/resources", { params: query });
  },
  create(payload: LibraryPayload) {
    return request.post<LibraryResource>("/api/resources", payload);
  },
  update(resourceId: string, payload: Partial<LibraryPayload>) {
    return request.put(
      `/api/resources/${resourceId}`,
      payload
    ) as unknown as Promise<RequestResult<LibraryResource>>;
  },
  remove(resourceId: string) {
    return request.delete(`/api/resources/${resourceId}`) as unknown as Promise<
      RequestResult<{ resourceId: string }>
    >;
  },
};

export const STORAGE_LABELS: Record<string, string> = {
  quark: "夸克网盘",
  aliyun: "阿里云盘",
  baidu: "百度网盘",
  cloud115: "115网盘",
  cloud123: "123云盘",
  tianyi: "天翼云盘",
  xunlei: "迅雷网盘",
  pikpak: "PikPak",
  onedrive: "OneDrive",
  gdrive: "Google Drive",
  local: "本地存储",
};

export const KIND_LABELS: Record<string, string> = {
  netdisk_file: "网盘文件",
  netdisk_folder: "网盘文件夹",
  doc_link: "文档链接",
  note: "笔记文档",
};

export function storageLabel(value: string): string {
  return STORAGE_LABELS[value] || value || "未标注网盘";
}

export function formatSize(bytes: number | null): string {
  if (!bytes) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value >= 100 || unitIndex === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
}

export function iconForResource(item: Pick<LibraryResource, "title" | "kind" | "fileExt">): string {
  if (item.kind === "netdisk_folder") return "📁";
  if (item.kind === "doc_link") return "🔗";
  if (item.kind === "note") return "📝";
  const ext = (item.fileExt || item.title.split(".").pop() || "").toLowerCase();
  if (["mp4", "mkv", "flv", "avi", "mov", "wmv", "ts", "rmvb", "m4v"].includes(ext)) return "🎬";
  if (["mp3", "flac", "wav", "aac", "m4a", "ogg"].includes(ext)) return "🎵";
  if (["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg"].includes(ext)) return "🖼️";
  if (["pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "txt", "md"].includes(ext)) return "📄";
  if (["epub", "mobi", "azw3"].includes(ext)) return "📚";
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return "🗜️";
  if (["apk", "exe", "msi", "dmg"].includes(ext)) return "📦";
  return "📄";
}

/** 从本地 token 解析当前用户角色（1=管理员，0=普通用户）。 */
export function getCurrentUserRole(): number {
  try {
    const token = localStorage.getItem("token");
    if (!token) return 0;
    const payload = token.split(".")[1] || "";
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const parsed = JSON.parse(atob(normalized)) as { role?: number };
    return Number(parsed.role ?? 0);
  } catch {
    return 0;
  }
}
