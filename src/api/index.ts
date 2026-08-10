import { invoke } from '@tauri-apps/api/core';
import type {
  ApiResponse,
  ConnectionConfig,
  ActiveConnection,
  CreateTableParams,
  UpdateTableParams,
  TableInfo,
  PutRowParams,
  GetRowParams,
  UpdateRowParams,
  DeleteRowParams,
  GetRangeParams,
  GetRangeResult,
  BatchGetRowParams,
  BatchWriteRowParams,
  DataRow,
  CreateSearchIndexParams,
  SearchIndexInfo,
  CreateSecondaryIndexParams,
  SecondaryIndexInfo,
  SqlQueryParams,
  SqlQueryResult,
} from '../types/tablestore';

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

// ============ 连接管理 ============
export const connectionApi = {
  create: (config: Omit<ConnectionConfig, 'id'>) =>
    request<ActiveConnection>('POST', '/api/connection/create', config),

  test: (config: Omit<ConnectionConfig, 'id'>) =>
    request<{ tables: string[] }>('POST', '/api/connection/test', config),

  delete: (connectionId: string) =>
    request<void>('DELETE', `/api/connection/${connectionId}`),

  list: () =>
    request<ActiveConnection[]>('GET', '/api/connection/list'),

  // 恢复连接（Sidecar 重启后）
  restore: (config: ConnectionConfig) =>
    request<ActiveConnection>('POST', '/api/connection/restore', config),

  // 检查连接是否有效
  check: (connectionId: string) =>
    request<{ alive: boolean }>('GET', `/api/connection/check/${connectionId}`),
};

// ============ 数据表操作 ============
export const tableApi = {
  list: (connectionId: string) =>
    request<string[]>('GET', `/api/table/list?connectionId=${connectionId}`),

  create: (params: CreateTableParams) =>
    request<void>('POST', '/api/table/create', params),

  describe: (connectionId: string, tableName: string) =>
    request<TableInfo>('GET', `/api/table/describe?connectionId=${connectionId}&tableName=${tableName}`),

  update: (params: UpdateTableParams) =>
    request<void>('PUT', '/api/table/update', params),

  delete: (connectionId: string, tableName: string) =>
    request<void>('DELETE', `/api/table/delete?connectionId=${connectionId}&tableName=${tableName}`),
};

// ============ 数据操作 ============
export const dataApi = {
  putRow: (params: PutRowParams) =>
    request<void>('POST', '/api/data/put-row', params),

  getRow: (params: GetRowParams) =>
    request<DataRow | null>('POST', '/api/data/get-row', params),

  updateRow: (params: UpdateRowParams) =>
    request<void>('POST', '/api/data/update-row', params),

  deleteRow: (params: DeleteRowParams) =>
    request<void>('POST', '/api/data/delete-row', params),

  getRange: (params: GetRangeParams) =>
    request<GetRangeResult>('POST', '/api/data/get-range', params),

  count: (connectionId: string, tableName: string) =>
    request<{ count: number }>('GET', `/api/data/count?connectionId=${connectionId}&tableName=${tableName}`),

  batchGetRow: (params: BatchGetRowParams) =>
    request<{ tables: { tableName: string; rows: DataRow[] }[] }>('POST', '/api/data/batch-get-row', params),

  batchWriteRow: (params: BatchWriteRowParams) =>
    request<{ tables: { tableName: string; results: { success: boolean; error?: string }[] }[] }>('POST', '/api/data/batch-write-row', params),
};

// ============ 多元索引 ============
export const searchIndexApi = {
  create: (params: CreateSearchIndexParams) =>
    request<void>('POST', '/api/search-index/create', params),

  list: (connectionId: string, tableName: string) =>
    request<SearchIndexInfo[]>('GET', `/api/search-index/list?connectionId=${connectionId}&tableName=${tableName}`),

  describe: (connectionId: string, tableName: string, indexName: string) =>
    request<SearchIndexInfo>('GET', `/api/search-index/describe?connectionId=${connectionId}&tableName=${tableName}&indexName=${indexName}`),

  delete: (connectionId: string, tableName: string, indexName: string) =>
    request<void>('DELETE', `/api/search-index/delete?connectionId=${connectionId}&tableName=${tableName}&indexName=${indexName}`),

  search: (params: {
    connectionId: string;
    tableName: string;
    indexName: string;
    query: Record<string, unknown>;
    limit?: number;
    offset?: number;
    columnsToGet?: string[];
  }) =>
    request<{ rows: DataRow[]; totalCount: number }>('POST', '/api/search-index/search', params),
};

// ============ 二级索引 ============
export const secondaryIndexApi = {
  create: (params: CreateSecondaryIndexParams) =>
    request<void>('POST', '/api/secondary-index/create', params),

  list: (connectionId: string, tableName: string) =>
    request<SecondaryIndexInfo[]>('GET', `/api/secondary-index/list?connectionId=${connectionId}&tableName=${tableName}`),

  delete: (connectionId: string, tableName: string, indexName: string) =>
    request<void>('DELETE', `/api/secondary-index/delete?connectionId=${connectionId}&tableName=${tableName}&indexName=${indexName}`),
};

// ============ SQL 查询 ============
export const sqlApi = {
  query: (params: SqlQueryParams) =>
    request<SqlQueryResult>('POST', '/api/sql/query', params),

  explain: (params: SqlQueryParams) =>
    request<{ plan: string }>('POST', '/api/sql/explain', params),
};
