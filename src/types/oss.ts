// OSS 数据类型

// OSS 连接配置（STS 授权）
export interface OssConnectionConfig {
  id: string;
  name: string;
  // region 与 endpoint 二选一
  region?: string;      // 例如 oss-cn-hangzhou
  endpoint?: string;    // 例如 https://oss-cn-hangzhou.aliyuncs.com
  // 主账号 AccessKey（用于 STS AssumeRole）
  accessKeyId: string;
  accessKeySecret: string;
  // STS 角色
  roleArn: string;
  roleSessionName?: string;
  durationSeconds?: number;
  // 默认 Bucket（可选）
  bucket?: string;
}

export interface OssActiveConnection {
  id: string;
  name: string;
  region: string;
  endpoint: string;
  bucket: string;
  durationSeconds: number;
}

// OSS 对象（文件）
export interface OssObject {
  name: string;
  key: string;
  size: number;
  lastModified: string;
  etag: string;
  type: string;
}

// OSS 目录
export interface OssPrefix {
  key: string;
  name: string;
}

// 目录浏览结果
export interface OssListResult {
  objects: OssObject[];
  prefixes: OssPrefix[];
  isTruncated: boolean;
  nextMarker: string;
}

// Bucket 信息
export interface OssBucket {
  name: string;
  region: string;
  creationDate: string;
}
