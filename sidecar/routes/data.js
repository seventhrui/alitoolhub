import { Router } from 'express';
import { getClient, TableStore } from '../services/clientManager.js';

const router = Router();
const Long = TableStore.Long;

// 判断是否为 Long 类型（不能用 instanceof，TableStore.Long 不是构造函数）
function isLong(value) {
  return value !== null && typeof value === 'object' && value.low !== undefined && value.high !== undefined;
}

// 判断是否为 64 位整数包装对象：兼容 Long({low,high}) 和 int64-buffer 的 Int64/Uint64({buffer,offset})
// SDK 不同路径返回的 INTEGER 值可能是其中任意一种
function isInt64Like(value) {
  if (value === null || typeof value !== 'object') return false;
  if (value.low !== undefined && value.high !== undefined) return true;
  const ctorName = value.constructor && value.constructor.name;
  return ctorName === 'Int64' || ctorName === 'Uint64';
}

// 64 位整数值安全转字符串：兼容 Long、Int64 及无自有 toString 的纯对象
function longToSafeString(value) {
  if (typeof value.toString === 'function' && value.toString !== Object.prototype.toString) {
    return value.toString();
  }
  if (value.low !== undefined && value.high !== undefined) {
    const num = (value.high >>> 0) * 0x100000000 + (value.low >>> 0);
    return String(num);
  }
  return String(value);
}

// 主键类型映射
const PrimaryKeyType = {
  STRING: TableStore.PrimaryKeyType.STRING,
  INTEGER: TableStore.PrimaryKeyType.INTEGER,
  BINARY: TableStore.PrimaryKeyType.BINARY,
};

// 行存在条件映射
const RowExistenceExpectation = {
  IGNORE: TableStore.RowExistenceExpectation.IGNORE,
  EXPECT_EXIST: TableStore.RowExistenceExpectation.EXPECT_EXIST,
  EXPECT_NOT_EXIST: TableStore.RowExistenceExpectation.EXPECT_NOT_EXIST,
};

// 比较运算符映射
const ComparatorType = {
  EQUAL: TableStore.ComparatorType.EQUAL,
  NOT_EQUAL: TableStore.ComparatorType.NOT_EQUAL,
  GREATER_THAN: TableStore.ComparatorType.GREATER_THAN,
  GREATER_EQUAL: TableStore.ComparatorType.GREATER_EQUAL,
  LESS_THAN: TableStore.ComparatorType.LESS_THAN,
  LESS_EQUAL: TableStore.ComparatorType.LESS_EQUAL,
};

// 逻辑运算符映射
const LogicalOperator = {
  AND: TableStore.LogicalOperator.LOGICAL_AND,
  OR: TableStore.LogicalOperator.LOGICAL_OR,
  NOT: TableStore.LogicalOperator.LOGICAL_NOT,
};

// 转换主键值
function convertPrimaryKey(primaryKeys) {
  return primaryKeys.map(pk => {
    let value = pk.value;
    const type = String(pk.type || '').toUpperCase();
    // 处理 INF_MIN / INF_MAX 特殊值
    if (value === 'INF_MIN' || value === '__INF_MIN__') {
      value = TableStore.INF_MIN;
    } else if (value === 'INF_MAX' || value === '__INF_MAX__') {
      value = TableStore.INF_MAX;
    } else if ((type === 'INTEGER' || typeof value === 'number') && value !== null && value !== undefined) {
      // 兼容 type 缺失/不一致但值为数字的情况，SDK 要求 INTEGER 主键必须为 Long
      value = Long.fromString(String(value));
    } else if (type === 'BINARY' && value !== null && value !== undefined) {
      value = Buffer.from(value, 'base64');
    }
    return { [pk.name]: value };
  });
}

// 转换属性列
function convertAttributeColumns(columns) {
  return columns.map(col => {
    let value = col.value;
    if (col.type === 'INTEGER' && value !== null) {
      value = Long.fromString(String(value));
    } else if (col.type === 'BINARY' && value !== null) {
      value = Buffer.from(value, 'base64');
    }
    const colObj = { [col.name]: value };
    if (col.timestamp) {
      colObj[col.name] = [value, col.timestamp];
    }
    return colObj;
  });
}

// 构建过滤器
function buildFilter(filter) {
  if (!filter) return null;

  if (filter.type === 'COMPOSITE') {
    return {
      type: TableStore.FilterType.COMPOSITE_FILTER,
      combinator: LogicalOperator[filter.combinator],
      subFilters: (filter.subFilters || []).map(buildFilter),
    };
  } else {
    let value = filter.columnValue;
    if (filter.columnType === 'INTEGER') {
      value = Long.fromString(String(value));
    }
    return {
      type: TableStore.FilterType.SINGLE_COLUMN_VALUE_FILTER,
      comparator: ComparatorType[filter.operator],
      columnName: filter.columnName,
      columnValue: value,
      passIfMissing: filter.passIfMissing ?? true,
      latestVersionsOnly: filter.latestVersionsOnly ?? true,
    };
  }
}

// 构建条件
function buildCondition(condition) {
  if (!condition) {
    return { rowExistenceExpectation: RowExistenceExpectation.IGNORE };
  }

  const cond = {
    rowExistenceExpectation: RowExistenceExpectation[condition.rowExistence] || RowExistenceExpectation.IGNORE,
  };

  if (condition.columnCondition) {
    cond.columnCondition = buildColumnCondition(condition.columnCondition);
  }

  return cond;
}

function buildColumnCondition(cc) {
  if (cc.type === 'COMPOSITE') {
    return {
      type: TableStore.FilterType.COMPOSITE_FILTER,
      combinator: LogicalOperator[cc.combinator],
      subFilters: (cc.subConditions || []).map(buildColumnCondition),
    };
  } else {
    return {
      type: TableStore.FilterType.SINGLE_COLUMN_VALUE_FILTER,
      comparator: ComparatorType[cc.operator],
      columnName: cc.columnName,
      columnValue: cc.columnValue,
      passIfMissing: cc.passIfMissing ?? true,
      latestVersionsOnly: cc.latestVersionsOnly ?? true,
    };
  }
}

// 解析返回的行数据
// SDK 返回格式: primaryKey: [{name: 'pkName', value: xxx}], attributes: [{columnName: 'col', columnValue: val, timestamp: ts}]
// 或兼容格式: primaryKey: [{pkName: value}], attributes: [{colName: [value, timestamp]}]
function parseRow(row) {
  if (!row) return null;

  const primaryKey = (row.primaryKey || []).map(pk => {
    let name, value;
    // SDK 返回 {name: 'pkName', value: xxx} 格式
    if (pk.name !== undefined && pk.value !== undefined) {
      name = pk.name;
      value = pk.value;
    } else {
      // 兼容 {pkName: value} 格式
      name = Object.keys(pk)[0];
      value = pk[name];
    }
    let type = 'STRING';

    if (isInt64Like(value)) {
      type = 'INTEGER';
      value = longToSafeString(value);
    } else if (typeof value === 'number') {
      // 小整数主键可能直接返回普通 number，同样需标记为 INTEGER
      type = 'INTEGER';
      value = String(value);
    } else if (Buffer.isBuffer(value)) {
      type = 'BINARY';
      value = value.toString('base64');
    }

    return { name, type, value };
  });

  const attributes = (row.attributes || []).map(attr => {
    let name, value, timestamp = null;
    // SDK 返回 {columnName: 'col', columnValue: val, timestamp: ts} 格式
    if (attr.columnName !== undefined) {
      name = attr.columnName;
      value = attr.columnValue;
      timestamp = attr.timestamp || null;
    } else {
      // 兼容 {colName: value} 或 {colName: [value, timestamp]} 格式
      name = Object.keys(attr)[0];
      value = attr[name];
      if (Array.isArray(value)) {
        timestamp = value[1];
        value = value[0];
      }
    }
    let type = 'STRING';

    if (isInt64Like(value)) {
      type = 'INTEGER';
      value = longToSafeString(value);
    } else if (typeof value === 'number') {
      type = Number.isInteger(value) ? 'INTEGER' : 'DOUBLE';
    } else if (typeof value === 'boolean') {
      type = 'BOOLEAN';
    } else if (Buffer.isBuffer(value)) {
      type = 'BINARY';
      value = value.toString('base64');
    }

    // timestamp 可能是 Long/Int64
    if (timestamp && isInt64Like(timestamp)) {
      timestamp = longToSafeString(timestamp);
    }

    return { name, type, value, timestamp };
  });

  return { primaryKey, attributes };
}

// 写入单行
router.post('/put-row', (req, res) => {
  const { connectionId, tableName, primaryKey, attributeColumns, condition } = req.body;

  try {
    const client = getClient(connectionId);

    const params = {
      tableName,
      condition: buildCondition(condition),
      primaryKey: convertPrimaryKey(primaryKey),
      attributeColumns: convertAttributeColumns(attributeColumns || []),
      returnContent: { returnType: TableStore.ReturnType.Primarykey },
    };

    client.putRow(params, (err) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }
      res.json({ success: true, data: null });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 读取单行
router.post('/get-row', (req, res) => {
  const { connectionId, tableName, primaryKey, columnsToGet } = req.body;

  try {
    const client = getClient(connectionId);

    const params = {
      tableName,
      primaryKey: convertPrimaryKey(primaryKey),
      maxVersions: 1,
    };

    if (columnsToGet && columnsToGet.length > 0) {
      params.columnsToGet = columnsToGet;
    }

    client.getRow(params, (err, data) => {
      if (err) {
        console.error('[get-row] Error:', err.message);
        return res.status(500).json({ success: false, error: err.message });
      }

      console.log('[get-row] Raw response keys:', Object.keys(data || {}));
      const rowData = data.row;
      const row = rowData && (rowData.primaryKey || rowData.primary_key) ? parseRow(rowData) : null;
      res.json({ success: true, data: row });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 更新单行
router.post('/update-row', (req, res) => {
  const { connectionId, tableName, primaryKey, putColumns, deleteColumns, deleteAllColumns, incrementColumns, condition } = req.body;

  try {
    const client = getClient(connectionId);

    const attributeColumns = [];

    // PUT 操作
    if (putColumns && putColumns.length > 0) {
      attributeColumns.push({ PUT: convertAttributeColumns(putColumns) });
    }

    // DELETE 指定版本
    if (deleteColumns && deleteColumns.length > 0) {
      attributeColumns.push({
        DELETE: deleteColumns.map(col => ({ [col.name]: col.timestamp ? [null, col.timestamp] : null })),
      });
    }

    // DELETE_ALL 删除整列
    if (deleteAllColumns && deleteAllColumns.length > 0) {
      attributeColumns.push({
        DELETE_ALL: deleteAllColumns.map(name => ({ [name]: null })),
      });
    }

    // INCREMENT 原子计数器
    if (incrementColumns && incrementColumns.length > 0) {
      attributeColumns.push({
        INCREMENT: incrementColumns.map(col => ({ [col.name]: Long.fromNumber(col.value) })),
      });
    }

    const params = {
      tableName,
      condition: buildCondition(condition),
      primaryKey: convertPrimaryKey(primaryKey),
      updateOfAttributeColumns: attributeColumns,
    };

    client.updateRow(params, (err) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }
      res.json({ success: true, data: null });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 删除单行
router.post('/delete-row', (req, res) => {
  const { connectionId, tableName, primaryKey, condition } = req.body;

  try {
    const client = getClient(connectionId);

    const params = {
      tableName,
      condition: buildCondition(condition),
      primaryKey: convertPrimaryKey(primaryKey),
    };

    client.deleteRow(params, (err) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }
      res.json({ success: true, data: null });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 范围读取
router.post('/get-range', (req, res) => {
  const { connectionId, tableName, direction, inclusiveStartPrimaryKey, exclusiveEndPrimaryKey, limit, columnsToGet, filter } = req.body;

  try {
    const client = getClient(connectionId);

    const params = {
      tableName,
      direction: direction === 'BACKWARD' ? TableStore.Direction.BACKWARD : TableStore.Direction.FORWARD,
      inclusiveStartPrimaryKey: convertPrimaryKey(inclusiveStartPrimaryKey),
      exclusiveEndPrimaryKey: convertPrimaryKey(exclusiveEndPrimaryKey),
      limit: limit || 100,
      maxVersions: 1,
    };

    if (columnsToGet && columnsToGet.length > 0) {
      params.columnsToGet = columnsToGet;
    }

    const builtFilter = buildFilter(filter);
    if (builtFilter) {
      params.filter = builtFilter;
    }

    client.getRange(params, (err, data) => {
      if (err) {
        console.error('[get-range] Error:', err.message);
        return res.status(500).json({ success: false, error: err.message });
      }

      console.log('[get-range] Response keys:', Object.keys(data || {}));
      const rows = (data.rows || []).map(parseRow);
      
      // 转换 nextStartPrimaryKey（SDK 返回格式: [{name, value}]）
      let nextStartPrimaryKey = null;
      const nextPk = data.nextStartPrimaryKey || data.next_start_primary_key;
      if (nextPk && nextPk.length > 0) {
        nextStartPrimaryKey = nextPk.map(item => {
          // SDK 返回 {name: 'pkName', value: xxx} 格式
          let name, value;
          if (item.name !== undefined) {
            name = item.name;
            value = item.value;
          } else {
            // 兼容 {pkName: value} 格式
            name = Object.keys(item)[0];
            value = item[name];
          }
          let type = 'STRING';

          if (isInt64Like(value)) {
            type = 'INTEGER';
            value = longToSafeString(value);
          } else if (typeof value === 'number') {
            // 小整数主键可能直接返回普通 number，同样需标记为 INTEGER
            type = 'INTEGER';
            value = String(value);
          } else if (Buffer.isBuffer(value)) {
            type = 'BINARY';
            value = value.toString('base64');
          }

          return { name, type, value };
        });
      }

      console.log(`[get-range] Found ${rows.length} rows, hasNext: ${!!nextStartPrimaryKey}`);
      res.json({ success: true, data: { rows, nextStartPrimaryKey } });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 获取表数据总量
router.get('/count', async (req, res) => {
  const { connectionId, tableName } = req.query;

  try {
    const client = getClient(connectionId);

    // 方案 1: 多元索引计数（最快，单次 API 调用）
    const searchCount = await trySearchCount(client, tableName);
    if (searchCount >= 0) {
      console.log('[count] Search index result:', searchCount);
      return res.json({ success: true, data: { count: searchCount } });
    }

    // 方案 2: getRange 遍历计数
    console.log('[count] Search index unavailable, falling back to getRange...');
    const count = await countByGetRange(client, tableName);
    console.log('[count] getRange result:', count);
    res.json({ success: true, data: { count } });
  } catch (error) {
    console.error('[count] Error:', error.message);
    res.json({ success: true, data: { count: -1 } });
  }
});

// 通过多元索引计数（列出索引 → MatchAllQuery + getTotalCount）
function trySearchCount(client, tableName) {
  return new Promise((resolve) => {
    try {
      // 先列出表的多元索引
      client.listSearchIndex({ tableName }, (err, data) => {
        if (err) {
          console.log('[count] listSearchIndex error:', err.message);
          return resolve(-1);
        }

        const indexes = data.indices || data.indexInfos || [];
        if (!indexes || indexes.length === 0) {
          console.log('[count] No search index found for table:', tableName);
          return resolve(-1);
        }

        // 使用第一个索引
        const indexName = indexes[0].indexName || indexes[0].index_name;
        console.log('[count] Using search index:', indexName);

        // 使用 MatchAllQuery + getTotalCount 获取总行数
        const params = {
          tableName,
          indexName,
          searchQuery: {
            offset: 0,
            limit: 0, // 不返回行数据，只要统计
            query: {
              queryType: TableStore.QueryType.MATCH_ALL_QUERY,
            },
            getTotalCount: true,
          },
          columnToGet: {
            returnType: TableStore.ColumnReturnType.RETURN_NONE,
          },
          timeoutMs: 10000,
        };

        client.search(params, (searchErr, searchData) => {
          if (searchErr) {
            console.error('[count] search error:', searchErr.message);
            return resolve(-1);
          }

          const count = searchData.totalCounts || searchData.total_counts || 0;
          console.log('[count] Search totalCounts:', count);
          resolve(typeof count === 'number' ? count : Number(count) || 0);
        });
      });

      // 超时 8 秒
      setTimeout(() => resolve(-1), 8000);
    } catch (e) {
      console.error('[count] trySearchCount exception:', e.message);
      resolve(-1);
    }
  });
}

// 通过 getRange 遍历计数
function countByGetRange(client, tableName) {
  return new Promise((resolve, reject) => {
    // 先获取表主键结构
    client.describeTable({ tableName }, (descErr, descData) => {
      if (descErr) {
        return reject(descErr);
      }

      const tableMeta = descData.tableMeta || descData.table_meta || {};
      const pkSchema = tableMeta.primaryKey || tableMeta.primary_key || [];
      if (pkSchema.length === 0) {
        return reject(new Error('Cannot get primary key schema'));
      }

      // 构建 INF_MIN / INF_MAX 主键
      const startPkBounds = pkSchema.map(pk => ({ [pk.name]: TableStore.INF_MIN }));
      const endPkBounds = pkSchema.map(pk => ({ [pk.name]: TableStore.INF_MAX }));

      let count = 0;
      let startPk = null;

      function iterate() {
        const params = {
          tableName,
          direction: TableStore.Direction.FORWARD,
          inclusiveStartPrimaryKey: startPk || startPkBounds,
          exclusiveEndPrimaryKey: endPkBounds,
          limit: 5000,
          maxVersions: 1,
        };

        client.getRange(params, (err, data) => {
          if (err) {
            console.error('[count] getRange error:', err.message);
            return reject(err);
          }

          count += (data.rows || []).length;
          console.log(`[count] Progress: ${count} rows counted...`);

          const nextPk = data.nextStartPrimaryKey;
          if (nextPk && nextPk.length > 0) {
            // 转换 nextStartPrimaryKey 为请求格式 [{pkName: value}]
            startPk = nextPk.map(item => {
              if (item.name !== undefined) {
                let v = item.value;
                // INTEGER 主键可能返回 number 或 Int64 包装对象，SDK 要求为 Long
                if (typeof v === 'number' || isInt64Like(v)) {
                  v = Long.fromString(String(typeof v === 'number' ? v : longToSafeString(v)));
                }
                return { [item.name]: v };
              }
              return item;
            });
            iterate();
          } else {
            resolve(count);
          }
        });
      }

      iterate();
    });
  });
}

// 批量读取
router.post('/batch-get-row', (req, res) => {
  const { connectionId, tables } = req.body;

  try {
    const client = getClient(connectionId);

    const params = {
      tables: tables.map(table => ({
        tableName: table.tableName,
        primaryKey: table.primaryKey.map(pk => convertPrimaryKey(pk)),
        maxVersions: 1,
        columnsToGet: table.columnsToGet,
      })),
    };

    client.batchGetRow(params, (err, data) => {
      if (err) {
        console.error('[batch-get-row] Error:', err.message);
        return res.status(500).json({ success: false, error: err.message });
      }

      // SDK 返回 data.tables 是数组的数组: [[{isOk, tableName, primaryKey, attributes}]]
      const result = {
        tables: (data.tables || []).map(tableRows => {
          const rows = (tableRows || [])
            .filter(row => row.isOk && (row.primaryKey || row.attributes))
            .map(row => parseRow(row));
          const tableName = tableRows && tableRows[0] ? tableRows[0].tableName : '';
          return { tableName, rows };
        }),
      };

      res.json({ success: true, data: result });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 批量写入
router.post('/batch-write-row', (req, res) => {
  const { connectionId, tables } = req.body;

  try {
    const client = getClient(connectionId);

    const params = {
      tables: tables.map(table => ({
        tableName: table.tableName,
        rows: table.rows.map(row => {
          const baseRow = {
            type: row.type,
            condition: buildCondition(row.condition),
            primaryKey: convertPrimaryKey(row.primaryKey),
          };

          if (row.type === 'PUT' && row.attributeColumns) {
            baseRow.attributeColumns = convertAttributeColumns(row.attributeColumns);
          }

          return baseRow;
        }),
      })),
    };

    client.batchWriteRow(params, (err, data) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }

      const result = {
        tables: Object.keys(data.tables || {}).map(tableName => ({
          tableName,
          results: (data.tables[tableName] || []).map(item => ({
            success: !item.error,
            error: item.error?.message,
          })),
        })),
      };

      res.json({ success: true, data: result });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
