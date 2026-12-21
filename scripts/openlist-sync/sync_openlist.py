#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenList → CloudSaver（JynTau-资源屋）资源同步脚本（Python 标准库，无第三方依赖）。

功能：
  1. 登录 OpenList，按给定根路径递归枚举文件（可限制深度/数量）。
  2. 对每个文件调用 CloudSaver 扩展接口 POST /api/resources/upsert 幂等写入资源库：
     标题、分类（网盘名）、标签（目录段+文件类型）、链接（OpenList 公网地址）、大小等。

用法示例：
  python3 sync_openlist.py --list                                 # 查看 OpenList 根目录挂载
  python3 sync_openlist.py --root "/quark/来自：分享" --depth 2 --dry-run
  python3 sync_openlist.py --root "/quark/来自：分享" --depth 2
  python3 sync_openlist.py --root "/阿里云盘/电子书" --root "/quark/课程" --depth 1

配置（环境变量或 --env-file，默认 /opt/cloudsaver/openlist_sync.env）：
  OPENLIST_BASE_URL=http://127.0.0.1:5244
  OPENLIST_USERNAME=...
  OPENLIST_PASSWORD=...
  CLOUDSAVER_BASE_URL=http://127.0.0.1:8008
  CLOUDSYNC_TOKEN=...                  # 与 CloudSaver 的 JYNTAU_SYNC_TOKEN 一致
  OPENLIST_PUBLIC_URL=...              # 书签/资源链接使用的 OpenList 公网地址
"""

import argparse
import json
import os
import posixpath
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Iterator

# 挂载名关键词 → 网盘存储类型标识
STORAGE_KEYWORDS = [
    ("baidu", ("百度", "baidu")),
    ("quark", ("夸克", "uc", "quark")),
    ("aliyun", ("阿里", "alipan", "aliyun")),
    ("cloud115", ("115",)),
    ("cloud123", ("123",)),
    ("tianyi", ("天翼", "189", "tianyi")),
    ("xunlei", ("迅雷", "xunlei")),
    ("pikpak", ("pikpak",)),
    ("onedrive", ("onedrive", "one drive")),
    ("gdrive", ("google", "gdrive")),
    ("local", ("local", "本地")),
]

STORAGE_LABELS = {
    "baidu": "百度网盘",
    "quark": "夸克网盘",
    "aliyun": "阿里云盘",
    "cloud115": "115网盘",
    "cloud123": "123网盘",
    "tianyi": "天翼云盘",
    "xunlei": "迅雷网盘",
    "pikpak": "PikPak",
    "onedrive": "OneDrive",
    "gdrive": "Google Drive",
    "local": "本地存储",
    "other": "其他网盘",
}

FILE_TYPE_TAGS = [
    ("视频", (".mp4", ".mkv", ".avi", ".mov", ".flv", ".wmv", ".ts", ".m4v", ".rmvb")),
    ("音频", (".mp3", ".flac", ".wav", ".aac", ".m4a", ".ogg")),
    ("图片", (".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".svg", ".heic")),
    ("电子书", (".epub", ".mobi", ".azw3", ".azw")),
    ("文档", (".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".txt", ".md", ".csv")),
    ("压缩包", (".zip", ".rar", ".7z", ".tar", ".gz", ".xz", ".bz2")),
    ("安装包", (".exe", ".apk", ".msi", ".dmg", ".deb", ".rpm")),
    ("代码", (".py", ".js", ".ts", ".tsx", ".go", ".java", ".c", ".cpp", ".sh", ".bat", ".json", ".yaml", ".yml", ".sql")),
]

DEFAULT_PER_PAGE = 200
MAX_LIST_PAGES = 50
HTTP_TIMEOUT_SECONDS = 30


def load_env_file(path: str) -> None:
    """读取 KEY=VALUE 格式的配置文件并写入环境变量（不覆盖已存在的环境变量）。"""
    if not path or not os.path.exists(path):
        return
    with open(path, "r", encoding="utf-8") as fp:
        for raw_line in fp:
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value


def http_json(
    method: str,
    url: str,
    payload: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
) -> Any:
    """发送 HTTP JSON 请求并返回解析后的 JSON；非 2xx 抛异常。"""
    data = None
    request_headers = {"Accept": "application/json"}
    if headers:
        request_headers.update(headers)
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        request_headers["Content-Type"] = "application/json; charset=utf-8"
    request = urllib.request.Request(url, data=data, method=method, headers=request_headers)
    try:
        with urllib.request.urlopen(request, timeout=HTTP_TIMEOUT_SECONDS) as response:
            body = response.read().decode("utf-8")
            return json.loads(body) if body else {}
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:500]
        raise RuntimeError(f"HTTP {exc.code} {method} {url}: {detail}") from exc


class OpenListClient:
    """OpenList API 客户端：登录换取 token，按目录分页列出文件。"""

    def __init__(self, base_url: str, username: str, password: str) -> None:
        self.base_url = base_url.rstrip("/")
        login_resp = http_json(
            "POST",
            f"{self.base_url}/api/auth/login",
            {"username": username, "password": password},
        )
        if int(login_resp.get("code") or 0) != 200:
            raise RuntimeError(f"OpenList 登录失败：{login_resp.get('message')}")
        self.token = str((login_resp.get("data") or {}).get("token") or "")
        if not self.token:
            raise RuntimeError("OpenList 登录响应缺少 token")

    def list_dir(self, path: str) -> list[dict[str, Any]]:
        """分页列出目录下全部条目（文件与文件夹）。"""
        items: list[dict[str, Any]] = []
        page = 1
        while page <= MAX_LIST_PAGES:
            resp = http_json(
                "POST",
                f"{self.base_url}/api/fs/list",
                {
                    "path": path,
                    "password": "",
                    "page": page,
                    "per_page": DEFAULT_PER_PAGE,
                    "refresh": False,
                    "order_by": "name",
                    "order_direction": "asc",
                },
                {"Authorization": self.token},
            )
            if int(resp.get("code") or 0) != 200:
                raise RuntimeError(f"OpenList 列目录失败({path})：{resp.get('message')}")
            data = resp.get("data") or {}
            content = data.get("content") or []
            items.extend(content)
            total = int(data.get("total") or 0)
            if not content or len(items) >= total:
                break
            page += 1
        return items


class CloudSaverClient:
    """CloudSaver 资源库扩展接口客户端（X-Sync-Token 鉴权）。"""

    def __init__(self, base_url: str, sync_token: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.sync_token = sync_token

    def upsert_entity(self, payload: dict[str, Any]) -> dict[str, Any]:
        """调用 /api/resources/upsert 幂等写入一条资源。"""
        for attempt in range(3):
            resp = http_json(
                "POST",
                f"{self.base_url}/api/resources/upsert",
                payload,
                {"X-Sync-Token": self.sync_token},
            )
            if resp.get("success") or resp.get("code") == 0:
                return resp.get("data") or {}
            message = str(resp.get("message") or "未知错误")
            # 触发限流时稍等重试
            if "频繁" in message and attempt < 2:
                time.sleep(3)
                continue
            raise RuntimeError(f"upsert 失败：{message}")
        raise RuntimeError("upsert 重试后仍失败")


def infer_storage_type(path: str, forced: str | None) -> str:
    """按路径首个挂载段的关键词推断网盘类型；forced 非空时直接使用。"""
    if forced:
        return forced
    mount_name = (path.strip("/").split("/") or [""])[0].lower()
    for storage_type, keywords in STORAGE_KEYWORDS:
        if any(keyword in mount_name for keyword in keywords):
            return storage_type
    return "other"


def file_type_tag(name: str) -> str | None:
    """按扩展名返回文件类型标签（未知类型返回 None）。"""
    ext = posixpath.splitext(name)[1].lower()
    if not ext:
        return None
    for label, extensions in FILE_TYPE_TAGS:
        if ext in extensions:
            return label
    return None


def build_tags(full_path: str, is_folder: bool, name: str) -> list[str]:
    """生成同步标签：目录分段（最多 2 个）+ 文件类型（网盘分类由 category 承载）。"""
    tags: list[str] = []
    segments = [seg for seg in full_path.strip("/").split("/") if seg]
    dir_segments = segments[1:] if is_folder else segments[1:-1]
    for segment in dir_segments[:2]:
        if 1 <= len(segment) <= 24:
            tags.append(segment)
    if not is_folder:
        type_tag = file_type_tag(name)
        if type_tag:
            tags.append(type_tag)
    return list(dict.fromkeys(tags))


def build_public_url(public_base: str, full_path: str) -> str:
    """拼接 OpenList Web 可访问路径 URL（资源外链）。"""
    quoted = urllib.parse.quote(full_path.lstrip("/"), safe="/")
    return f"{public_base.rstrip('/')}/{quoted}"


def walk_entries(
    client: OpenListClient,
    root: str,
    max_depth: int,
    include_folders: bool,
    max_items: int,
) -> Iterator[dict[str, Any]]:
    """深度优先遍历目录树，产出待同步条目（达到 max_items 后停止）。"""
    yielded = 0
    stack: list[tuple[str, int]] = [(root, 0)]
    while stack and yielded < max_items:
        current, depth = stack.pop()
        entries = client.list_dir(current)
        for entry in entries:
            name = str(entry.get("name") or "").strip()
            if not name:
                continue
            is_folder = bool(entry.get("is_dir"))
            full_path = posixpath.join(current, name)
            if not is_folder or include_folders:
                yield {**entry, "name": name, "is_dir": is_folder, "full_path": full_path}
                yielded += 1
                if yielded >= max_items:
                    return
            if is_folder and depth + 1 < max_depth:
                stack.append((full_path, depth + 1))


def build_upsert_payload(
    entry: dict[str, Any],
    storage_override: str | None,
    public_base: str,
    reason: str | None,
) -> dict[str, Any]:
    """把 OpenList 条目转换为 CloudSaver upsert 请求体。"""
    full_path = entry["full_path"]
    is_folder = bool(entry["is_dir"])
    name = entry["name"]
    storage_type = infer_storage_type(full_path, storage_override)
    ext = "" if is_folder else posixpath.splitext(name)[1].lower().lstrip(".")
    payload: dict[str, Any] = {
        "sourceKey": full_path,
        "title": name,
        "kind": "netdisk_folder" if is_folder else "netdisk_file",
        "category": STORAGE_LABELS.get(storage_type, "其他网盘"),
        "tags": build_tags(full_path, is_folder, name),
        "storageType": storage_type,
        "url": build_public_url(public_base, full_path),
        "fileExt": ext,
        "size": None if is_folder else int(entry.get("size") or 0),
        "description": reason or "",
        "status": "active",
    }
    return payload


def parse_args() -> argparse.Namespace:
    """解析命令行参数。"""
    parser = argparse.ArgumentParser(description="同步 OpenList 网盘资源到 CloudSaver 资源库")
    parser.add_argument("--env-file", default=os.environ.get("OPENLIST_SYNC_ENV", "/opt/cloudsaver/openlist_sync.env"))
    parser.add_argument("--root", action="append", help="要同步的 OpenList 目录，可多次指定；默认 /")
    parser.add_argument("--depth", type=int, default=2, help="最大递归深度（1=仅根目录直接子项）")
    parser.add_argument("--max-items", type=int, default=500, help="本次最多同步条目数（安全上限）")
    parser.add_argument("--storage", default=None, help="强制指定网盘类型（如 quark / aliyun），默认自动推断")
    parser.add_argument("--reason", default=None, help="给本次同步条目的默认说明/收录理由")
    parser.add_argument("--include-folders", action="store_true", help="把文件夹也登记为资源条目")
    parser.add_argument("--list", action="store_true", help="只列出 OpenList 根目录挂载，不做同步")
    parser.add_argument("--dry-run", action="store_true", help="只打印将要写入的内容，不调用 CloudSaver")
    return parser.parse_args()


def main() -> int:
    """主流程：加载配置 → 枚举 OpenList → 逐条 upsert 到 CloudSaver。"""
    args = parse_args()
    load_env_file(args.env_file)

    openlist_base = os.environ.get("OPENLIST_BASE_URL", "http://127.0.0.1:5244")
    openlist_user = os.environ.get("OPENLIST_USERNAME", "")
    openlist_password = os.environ.get("OPENLIST_PASSWORD", "")
    if not openlist_user or not openlist_password:
        print("缺少 OPENLIST_USERNAME / OPENLIST_PASSWORD（请在 openlist_sync.env 中配置）", file=sys.stderr)
        return 2
    openlist = OpenListClient(openlist_base, openlist_user, openlist_password)

    if args.list:
        print("OpenList 根目录挂载：")
        for entry in openlist.list_dir("/"):
            kind = "目录" if entry.get("is_dir") else "文件"
            storage_type = infer_storage_type("/" + str(entry.get("name") or ""), None)
            print(f"  [{kind}] /{entry.get('name')}  → 推断网盘类型: {storage_type} ({STORAGE_LABELS[storage_type]})")
        return 0

    cloudsaver_base = os.environ.get("CLOUDSAVER_BASE_URL", "http://127.0.0.1:8008")
    sync_token = os.environ.get("CLOUDSYNC_TOKEN", "")
    if not args.dry_run and not sync_token:
        print("缺少 CLOUDSYNC_TOKEN（需与 CloudSaver 的 JYNTAU_SYNC_TOKEN 一致）", file=sys.stderr)
        return 2
    cloudsaver = CloudSaverClient(cloudsaver_base, sync_token)
    public_base = os.environ.get("OPENLIST_PUBLIC_URL", openlist_base)
    roots = args.root or ["/"]

    totals = {"created": 0, "updated": 0, "failed": 0, "seen": 0}
    for root in roots:
        print(f"开始同步目录：{root}（depth={args.depth}, max_items={args.max_items}）")
        for entry in walk_entries(openlist, root, args.depth, args.include_folders, args.max_items):
            totals["seen"] += 1
            payload = build_upsert_payload(entry, args.storage, public_base, args.reason)
            if args.dry_run:
                if totals["seen"] <= 12:
                    print(json.dumps(payload, ensure_ascii=False))
                continue
            try:
                result = cloudsaver.upsert_entity(payload)
                if result.get("action") == "created":
                    totals["created"] += 1
                else:
                    totals["updated"] += 1
            except Exception as exc:  # noqa: BLE001 - 单条失败不中断整个同步
                totals["failed"] += 1
                if totals["failed"] <= 5:
                    print(f"[失败] {entry['full_path']}: {exc}", file=sys.stderr)
            time.sleep(0.15)
    print(
        f"同步完成：扫描 {totals['seen']} 条，新建 {totals['created']}，更新 {totals['updated']}，失败 {totals['failed']}"
    )
    return 0 if totals["failed"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
