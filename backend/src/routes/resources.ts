import { Request, Response, Router } from "express";
import { Op, WhereOptions } from "sequelize";
import Resource, { type ResourceCreationAttributes } from "../models/Resource";
import { ApiResponse } from "../core/ApiResponse";

// JynTau-资源屋：个人资源库接口（列表/搜索/分类筛选 + 管理员录入/编辑/删除 + OpenList 同步 upsert）
const router = Router();

const RESOURCE_KINDS = ["netdisk_file", "netdisk_folder", "doc_link", "note"];
const MAX_LIST_SIZE = 2000;

interface ResourceDto {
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
  createdAt: Date;
  updatedAt: Date;
}

/** 把数组或逗号分隔字符串统一为去重后的标签数组。 */
function normalizeTags(input: unknown): string[] {
  const raw =
    typeof input === "string"
      ? input.split(/[,，\s]+/)
      : Array.isArray(input)
        ? (input as unknown[]).map((item) => String(item))
        : [];
  return Array.from(new Set(raw.map((item) => item.trim()).filter(Boolean))).slice(0, 12);
}

/** 把数据库行转为前端友好的 DTO（tags 解析为数组、size 转为数字）。 */
function toDto(row: Resource): ResourceDto {
  let tags: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.tags || "[]");
    tags = Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    tags = [];
  }
  return {
    resourceId: row.resourceId,
    title: row.title,
    kind: row.kind,
    category: row.category,
    tags,
    storageType: row.storageType,
    sourceKey: row.sourceKey,
    url: row.url,
    fileExt: row.fileExt,
    size: row.size === null || row.size === undefined ? null : Number(row.size),
    description: row.description,
    content: row.content,
    status: row.status,
    isFavorite: row.isFavorite,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** 校验管理员身份；失败时直接写出 403 并返回 false。 */
function ensureAdmin(req: Request, res: Response): boolean {
  if (!req.user || req.user.role !== 1) {
    res.status(403).json(ApiResponse.error("需要管理员权限", 403));
    return false;
  }
  return true;
}

/** 包装异步路由处理器，统一捕获异常并按现有 ApiResponse 格式返回。 */
function asyncHandler(
  handler: (req: Request, res: Response) => Promise<void>
): (req: Request, res: Response) => void {
  return (req, res) => {
    handler(req, res).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "未知错误";
      res.status(200).json(ApiResponse.error(message));
    });
  };
}

/** 从请求体提取允许写入的资源字段（新增/编辑共用）。 */
function buildPayload(body: Record<string, unknown>) {
  const payload: Partial<Resource> = {};
  if (typeof body.title === "string") payload.title = body.title.trim().slice(0, 500);
  if (typeof body.kind === "string" && RESOURCE_KINDS.includes(body.kind)) payload.kind = body.kind;
  if (typeof body.category === "string") payload.category = body.category.trim().slice(0, 64) || "未分类";
  if (body.tags !== undefined) payload.tags = JSON.stringify(normalizeTags(body.tags));
  if (typeof body.storageType === "string") payload.storageType = body.storageType.trim().slice(0, 32);
  if (typeof body.sourceKey === "string") payload.sourceKey = body.sourceKey.trim().slice(0, 1024) || null;
  if (typeof body.url === "string") payload.url = body.url.trim();
  if (typeof body.fileExt === "string") payload.fileExt = body.fileExt.trim().slice(0, 32);
  if (body.size !== undefined && body.size !== null && body.size !== "") {
    const parsed = Number(body.size);
    if (Number.isFinite(parsed) && parsed >= 0) payload.size = Math.floor(parsed);
  }
  if (typeof body.description === "string") payload.description = body.description.trim();
  if (typeof body.content === "string") payload.content = body.content;
  if (typeof body.status === "string" && ["active", "archived"].includes(body.status)) payload.status = body.status;
  if (typeof body.isFavorite === "boolean") payload.isFavorite = body.isFavorite;
  return payload;
}

// GET /resources：资源库列表（关键词搜索 + 分类/类型/网盘筛选 + 统计）
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const category = String(req.query.category ?? "").trim();
    const kind = String(req.query.kind ?? "").trim();
    const storageType = String(req.query.storageType ?? "").trim();
    const status = String(req.query.status ?? "active").trim();
    const where: WhereOptions = { status };
    if (category && category !== "全部") Object.assign(where, { category });
    if (kind) Object.assign(where, { kind });
    if (storageType) Object.assign(where, { storageType });
    if (q) {
      Object.assign(where, {
        [Op.or]: [
          { title: { [Op.like]: `%${q}%` } },
          { description: { [Op.like]: `%${q}%` } },
          { sourceKey: { [Op.like]: `%${q}%` } },
          { tags: { [Op.like]: `%${q}%` } },
          { content: { [Op.like]: `%${q}%` } },
        ],
      });
    }
    const rows = await Resource.findAll({
      where,
      order: [
        ["isFavorite", "DESC"],
        ["updatedAt", "DESC"],
      ],
      limit: MAX_LIST_SIZE,
    });
    const items = rows.map(toDto);
    // 分类/网盘/类型分布基于全部在用资源，不受当前筛选影响，便于做筛选器
    const allActive = await Resource.findAll({
      where: { status: "active" },
      attributes: ["category", "storageType", "kind", "size"],
    });
    const facet = (key: "category" | "storageType" | "kind") => {
      const counter = new Map<string, number>();
      allActive.forEach((row) => {
        const value = String(row.get(key) || "");
        if (!value) return;
        counter.set(value, (counter.get(value) || 0) + 1);
      });
      return Array.from(counter.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count);
    };
    const totalSize = allActive.reduce((sum, row) => sum + (row.size ? Number(row.size) : 0), 0);
    res.json(
      ApiResponse.success({
        items,
        total: items.length,
        totalSize,
        categories: facet("category"),
        storages: facet("storageType"),
        kinds: facet("kind"),
      })
    );
  })
);

// POST /resources：管理员手动录入资源（文档链接/笔记等）
router.post(
  "/",
  asyncHandler(async (req, res) => {
    if (!ensureAdmin(req, res)) return;
    const body = req.body as Record<string, unknown>;
    const payload = buildPayload(body);
    if (!payload.title) {
      res.status(200).json(ApiResponse.error("标题不能为空"));
      return;
    }
    const created = await Resource.create(payload as unknown as ResourceCreationAttributes);
    res.json(ApiResponse.success(toDto(created), "创建成功"));
  })
);

// PUT /resources/:resourceId：管理员编辑资源
router.put(
  "/:resourceId",
  asyncHandler(async (req, res) => {
    if (!ensureAdmin(req, res)) return;
    const row = await Resource.findOne({ where: { resourceId: req.params.resourceId } });
    if (!row) {
      res.status(404).json(ApiResponse.error("资源不存在", 404));
      return;
    }
    const payload = buildPayload(req.body as Record<string, unknown>);
    if (payload.title !== undefined && !payload.title) {
      res.status(200).json(ApiResponse.error("标题不能为空"));
      return;
    }
    await row.update(payload);
    res.json(ApiResponse.success(toDto(row), "更新成功"));
  })
);

// DELETE /resources/:resourceId：管理员删除资源
router.delete(
  "/:resourceId",
  asyncHandler(async (req, res) => {
    if (!ensureAdmin(req, res)) return;
    const row = await Resource.findOne({ where: { resourceId: req.params.resourceId } });
    if (!row) {
      res.status(404).json(ApiResponse.error("资源不存在", 404));
      return;
    }
    await row.destroy();
    res.json(ApiResponse.success({ resourceId: req.params.resourceId }, "删除成功"));
  })
);

// POST /resources/upsert：OpenList 同步专用（X-Sync-Token 鉴权，按 sourceKey 幂等写入）
router.post(
  "/upsert",
  asyncHandler(async (req, res) => {
    const expected = process.env.JYNTAU_SYNC_TOKEN || "";
    const provided = String(req.headers["x-sync-token"] || "");
    if (!expected || provided !== expected) {
      res.status(401).json(ApiResponse.error("无效的同步令牌", 401));
      return;
    }
    const body = req.body as Record<string, unknown>;
    const sourceKey = typeof body.sourceKey === "string" ? body.sourceKey.trim() : "";
    if (!sourceKey) {
      res.status(200).json(ApiResponse.error("sourceKey 不能为空"));
      return;
    }
    const payload = buildPayload(body);
    payload.sourceKey = sourceKey;
    const existing = await Resource.findOne({ where: { sourceKey } });
    if (existing) {
      await existing.update(payload);
      res.json(ApiResponse.success({ action: "updated", resource: toDto(existing) }));
      return;
    }
    const created = await Resource.create(payload as unknown as ResourceCreationAttributes);
    res.json(ApiResponse.success({ action: "created", resource: toDto(created) }));
  })
);

export default router;
