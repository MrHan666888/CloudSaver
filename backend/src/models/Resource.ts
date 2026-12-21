import { DataTypes, Model, Optional } from "sequelize";
import sequelize from "../config/database";

// JynTau-资源屋：个人资源库条目（统一承载网盘文件/文件夹、文档链接、笔记）
export interface ResourceAttributes {
  id: number;
  resourceId: string;
  title: string;
  kind: string; // netdisk_file | netdisk_folder | doc_link | note
  category: string;
  tags: string; // JSON 数组字符串，例如 ["来自：分享","安装包"]
  storageType: string; // quark / aliyun / baidu / ...（手动文档为空）
  sourceKey: string | null; // 同步幂等键（OpenList 路径）；手动录入为 null
  url: string;
  fileExt: string;
  size: number | null;
  description: string;
  content: string; // 笔记/文档正文（纯文本或 Markdown）
  status: string; // active | archived
  isFavorite: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ResourceCreationAttributes
  extends Optional<
    ResourceAttributes,
    | "id"
    | "resourceId"
    | "category"
    | "tags"
    | "storageType"
    | "sourceKey"
    | "url"
    | "fileExt"
    | "size"
    | "description"
    | "content"
    | "status"
    | "isFavorite"
  > {}

class Resource
  extends Model<ResourceAttributes, ResourceCreationAttributes>
  implements ResourceAttributes
{
  public id!: number;
  public resourceId!: string;
  public title!: string;
  public kind!: string;
  public category!: string;
  public tags!: string;
  public storageType!: string;
  public sourceKey!: string | null;
  public url!: string;
  public fileExt!: string;
  public size!: number | null;
  public description!: string;
  public content!: string;
  public status!: string;
  public isFavorite!: boolean;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

Resource.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
      allowNull: false,
    },
    resourceId: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      unique: true,
      allowNull: false,
    },
    title: {
      type: DataTypes.STRING(512),
      allowNull: false,
    },
    kind: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: "netdisk_file",
    },
    category: {
      type: DataTypes.STRING(64),
      allowNull: false,
      defaultValue: "未分类",
    },
    tags: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: "[]",
    },
    storageType: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: "",
    },
    sourceKey: {
      type: DataTypes.STRING(1024),
      allowNull: true,
      unique: true,
    },
    url: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: "",
    },
    fileExt: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: "",
    },
    size: {
      type: DataTypes.BIGINT,
      allowNull: true,
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: "",
    },
    content: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: "",
    },
    status: {
      type: DataTypes.STRING(16),
      allowNull: false,
      defaultValue: "active",
    },
    isFavorite: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
  },
  {
    sequelize,
    modelName: "Resource",
    tableName: "resources",
    timestamps: true,
  }
);

export default Resource;
