// Tablestore 数据类型
export type PrimaryKeyType = 'STRING' | 'INTEGER' | 'BINARY';
export type AttributeType = 'STRING' | 'INTEGER' | 'DOUBLE' | 'BOOLEAN' | 'BINARY';
export type IndexType = 'GLOBAL' | 'LOCAL';

// 连接配置
export interface ConnectionConfig {
  id: string;
  name: string;
  endpoint: string;
  instanceName: string;
  accessKeyId: string;
  accessKeySecret: string;
}

export interface ActiveConnection {
  id: string;
  name: string;
  endpoint: string;
  instanceName: string;
}

// 主键列定义
export interface PrimaryKeySchema {
  name: string;
  type: PrimaryKeyType;
  option?: 'AUTO_INCREMENT' | 'NONE';
}

// 主键值
export interface PrimaryKeyValue {
  name: string;
  type: PrimaryKeyType;
  value: string | number | null; // null for AUTO_INCREMENT
}

// 属性列
export interface AttributeColumn {
  name: string;
  type: AttributeType;
  value: string | number | boolean | null;
  timestamp?: number;
}

// 表配置
export interface TableMeta {
  tableName: string;
  primaryKey: PrimaryKeySchema[];
}

export interface TableOptions {
  timeToLive?: number; // -1 表示永不过期
  maxVersions?: number;
  maxTimeDeviation?: number;
  allowUpdate?: boolean;
}

export interface ReservedThroughput {
  read: number;
  write: number;
}

export interface CreateTableParams {
  connectionId: string;
  tableMeta: TableMeta;
  tableOptions: TableOptions;
  reservedThroughput: ReservedThroughput;
}

export interface UpdateTableParams {
  connectionId: string;
  tableName: string;
  tableOptions?: TableOptions;
  reservedThroughput?: ReservedThroughput;
}

export interface TableInfo {
  tableName: string;
  primaryKey: PrimaryKeySchema[];
  tableOptions: TableOptions;
  reservedThroughput: ReservedThroughput;
}

// 数据操作
export interface PutRowParams {
  connectionId: string;
  tableName: string;
  primaryKey: PrimaryKeyValue[];
  attributeColumns: AttributeColumn[];
  condition?: RowCondition;
}

export interface GetRowParams {
  connectionId: string;
  tableName: string;
  primaryKey: PrimaryKeyValue[];
  columnsToGet?: string[];
}

export interface UpdateRowParams {
  connectionId: string;
  tableName: string;
  primaryKey: PrimaryKeyValue[];
  putColumns?: AttributeColumn[];
  deleteColumns?: { name: string; timestamp?: number }[];
  deleteAllColumns?: string[];
  incrementColumns?: { name: string; value: number }[];
  condition?: RowCondition;
}

export interface DeleteRowParams {
  connectionId: string;
  tableName: string;
  primaryKey: PrimaryKeyValue[];
  condition?: RowCondition;
}

export interface GetRangeParams {
  connectionId: string;
  tableName: string;
  direction: 'FORWARD' | 'BACKWARD';
  inclusiveStartPrimaryKey: PrimaryKeyValue[];
  exclusiveEndPrimaryKey: PrimaryKeyValue[];
  limit?: number;
  columnsToGet?: string[];
  filter?: FilterConfig;
}

export interface BatchGetRowParams {
  connectionId: string;
  tables: {
    tableName: string;
    primaryKey: PrimaryKeyValue[][];
    columnsToGet?: string[];
  }[];
}

export interface BatchWriteRowParams {
  connectionId: string;
  tables: {
    tableName: string;
    rows: {
      type: 'PUT' | 'UPDATE' | 'DELETE';
      primaryKey: PrimaryKeyValue[];
      attributeColumns?: AttributeColumn[];
      condition?: RowCondition;
    }[];
  }[];
}

// 行条件
export interface RowCondition {
  rowExistence: 'IGNORE' | 'EXPECT_EXIST' | 'EXPECT_NOT_EXIST';
  columnCondition?: ColumnCondition;
}

export interface ColumnCondition {
  type: 'COMPOSITE' | 'COMPARISON';
  // COMPOSITE
  combinator?: 'AND' | 'OR' | 'NOT';
  subConditions?: ColumnCondition[];
  // COMPARISON
  columnName?: string;
  operator?: 'EQUAL' | 'NOT_EQUAL' | 'GREATER_THAN' | 'GREATER_EQUAL' | 'LESS_THAN' | 'LESS_EQUAL';
  columnValue?: string | number | boolean;
  passIfMissing?: boolean;
  latestVersionsOnly?: boolean;
}

// 过滤器
export interface FilterConfig {
  type: 'COMPOSITE' | 'COMPARISON';
  // COMPOSITE
  combinator?: 'AND' | 'OR' | 'NOT';
  subFilters?: FilterConfig[];
  // COMPARISON
  columnName?: string;
  operator?: 'EQUAL' | 'NOT_EQUAL' | 'GREATER_THAN' | 'GREATER_EQUAL' | 'LESS_THAN' | 'LESS_EQUAL';
  columnValue?: string | number | boolean;
  columnType?: AttributeType;
  passIfMissing?: boolean;
  latestVersionsOnly?: boolean;
}

// 多元索引
export type SearchFieldType = 'KEYWORD' | 'TEXT' | 'LONG' | 'DOUBLE' | 'BOOLEAN' | 'DATE' | 'GEO_POINT' | 'NESTED';

export interface SearchFieldSchema {
  fieldName: string;
  fieldType: SearchFieldType;
  index?: boolean;
  enableSortAndAgg?: boolean;
  store?: boolean;
  isAnArray?: boolean;
  analyzer?: string;
  subFieldSchemas?: SearchFieldSchema[]; // for NESTED
}

export interface CreateSearchIndexParams {
  connectionId: string;
  tableName: string;
  indexName: string;
  fieldSchemas: SearchFieldSchema[];
}

export interface SearchIndexInfo {
  indexName: string;
  tableName: string;
  fieldSchemas: SearchFieldSchema[];
  syncStat?: string;
}

// 二级索引
export interface CreateSecondaryIndexParams {
  connectionId: string;
  tableName: string;
  indexName: string;
  indexType: IndexType;
  primaryKey: string[];
  definedColumns?: string[];
}

export interface SecondaryIndexInfo {
  indexName: string;
  indexType: IndexType;
  primaryKey: string[];
  definedColumns: string[];
}

// SQL 查询
export interface SqlQueryParams {
  connectionId: string;
  sql: string;
}

export interface SqlQueryResult {
  columns: { name: string; type: string }[];
  rows: Record<string, unknown>[];
  rowCount: number;
}

// API 响应
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

// 数据行
export interface DataRow {
  primaryKey: PrimaryKeyValue[];
  attributes: AttributeColumn[];
}

export interface GetRangeResult {
  rows: DataRow[];
  nextStartPrimaryKey: PrimaryKeyValue[] | null;
}
