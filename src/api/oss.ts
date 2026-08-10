import { invoke } from '@tauri-apps/api/core';
import type {
  OssConnectionConfig,
  OssActiveConnection,
  OssListResult,
  OssBucket,
  OssObject,
} from '../types/oss';

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

// 通用请求方法
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const result = await invoke<ApiResponse<T>>('proxy_request', {
    method,
    path,
    body: body ? JSON.stringify(body) : null,
  });
  if (!result.success) {
    throw new Error(result.error || '请求失败');
  }
  return result.data as T;
}

// 拼接查询参数
function query(params: Record<string, string | number | undefined>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

export const ossApi = {
  // ============ 连接管理 ============
  test: (config: Omit<OssConnectionConfig, 'id'>) =>
    request<{ buckets: OssBucket[]; stsExpiration: string }>('POST', '/api/oss/connection/test', config),

  create: (config: Omit<OssConnectionConfig, 'id'>) =>
    request<OssActiveConnection>('POST', '/api/oss/connection/create', config),

  listConnections: () => request<OssActiveConnection[]>('GET', '/api/oss/connection/list'),

  delete: (connectionId: string) =>
    request<void>('DELETE', `/api/oss/connection/${connectionId}`),

  restore: (config: OssConnectionConfig) =>
    request<OssActiveConnection>('POST', '/api/oss/connection/restore', config),

  check: (connectionId: string) =>
    request<{ alive: boolean }>('GET', `/api/oss/connection/check/${connectionId}`),

  // ============ Bucket 与对象 ============
  listBuckets: (connectionId: string) =>
    request<{ buckets: OssBucket[] }>('GET', `/api/oss/bucket/list?connectionId=${connectionId}`),

  listObjects: (params: { connectionId: string; bucket: string; prefix?: string; marker?: string; maxKeys?: number; search?: string }) =>
    request<OssListResult>(
      'GET',
      `/api/oss/list${query({
        connectionId: params.connectionId,
        bucket: params.bucket,
        prefix: params.prefix,
        marker: params.marker,
        maxKeys: params.maxKeys,
        search: params.search,
      })}`
    ),

  download: (params: { connectionId: string; bucket: string; key: string; localPath: string }) =>
    request<{ key: string; localPath: string; size: number }>(
      'GET',
      `/api/oss/download${query({
        connectionId: params.connectionId,
        bucket: params.bucket,
        key: params.key,
        localPath: params.localPath,
      })}`
    ),

  upload: (params: { connectionId: string; bucket: string; key: string; localPath: string }) =>
    request<{ key: string; etag: string; size: number }>('POST', '/api/oss/upload', params),

  deleteObject: (params: { connectionId: string; bucket: string; key: string }) =>
    request<{ key: string }>(
      'DELETE',
      `/api/oss/object${query({
        connectionId: params.connectionId,
        bucket: params.bucket,
        key: params.key,
      })}`
    ),

  deleteDirectory: (params: { connectionId: string; bucket: string; prefix: string }) =>
    request<{ total: number; deleted: number; failed: number }>('POST', '/api/oss/delete-directory', params),
};

export type { OssObject, OssBucket, OssActiveConnection };
