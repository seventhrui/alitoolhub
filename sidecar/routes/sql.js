import { Router } from 'express';
import { getClient, TableStore } from '../services/clientManager.js';

const router = Router();
const Long = TableStore.Long;

// 判断是否为 Long 类型
function isLong(value) {
  return value !== null && typeof value === 'object' && value.low !== undefined && value.high !== undefined;
}

// 将可能为 Long 对象的值转为普通数字（如 sqlRows.rowCount）
function toNumber(value) {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return value;
  if (isLong(value)) {
    if (typeof value.toNumber === 'function') return value.toNumber();
    // 兼容无 toNumber 方法的纯对象 Long，从 low/high 计算
    return (value.high >>> 0) * 0x100000000 + (value.low >>> 0);
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

// Promise 化工具函数
function promisify(fn) {
  return new Promise((resolve, reject) => {
    fn((err, data) => {
      if (err) reject(err);
      else resolve(data);
    });
  });
}

// 归一化 SQL 单元格值：Long 转数字、Buffer 转 base64
function normalizeCellValue(value) {
  if (value === null || value === undefined) return null;
  if (isLong(value)) return toNumber(value);
  if (Buffer.isBuffer(value)) return value.toString('base64');
  return value;
}

// 短暂等待（映射变更后服务端生效可能有延迟）
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// 从错误信息中提取缺失的表名，如 Table 'signexus.sig_whitelist' doesn't exist
function extractMissingTable(message) {
  const match = /Table\s+'(?:[^']+\.)?([^']+)'\s+doesn't exist/i.exec(message || '');
  return match ? match[1] : null;
}

// Tablestore 主键类型 → SQL 映射类型（兼容枚举值和枚举名称两种返回格式）
const PK_SQL_TYPE = {
  [TableStore.PrimaryKeyType.INTEGER]: 'BIGINT',
  [TableStore.PrimaryKeyType.STRING]: 'VARCHAR(1024)',
  [TableStore.PrimaryKeyType.BINARY]: 'VARBINARY(1024)',
  INTEGER: 'BIGINT',
  STRING: 'VARCHAR(1024)',
  BINARY: 'VARBINARY(1024)',
};

// 预定义列类型 → SQL 映射类型（兼容枚举值和枚举名称）
const DEFINED_COL_SQL_TYPE = {
  1: 'BIGINT', DCT_INTEGER: 'BIGINT',
  2: 'DOUBLE', DCT_DOUBLE: 'DOUBLE',
  3: 'BOOL', DCT_BOOLEAN: 'BOOL',
  4: 'MEDIUMTEXT', DCT_STRING: 'MEDIUMTEXT',
};

// 根据属性列值推断 SQL 映射类型（Tablestore 属性列无 schema，需从实际数据推断）
function attrValueToSqlType(value) {
  if (isLong(value)) return 'BIGINT';
  if (typeof value === 'string') return 'MEDIUMTEXT';
  if (typeof value === 'boolean') return 'BOOL';
  if (typeof value === 'number') return Number.isInteger(value) ? 'BIGINT' : 'DOUBLE';
  if (Buffer.isBuffer(value)) return 'VARBINARY(1024)';
  return 'MEDIUMTEXT';
}

// SQL 类型的数值优先级：数据混合类型时优先选数值型（Tablestore SQL 对
// STRING 映射列读到 INTEGER 数据会直接报错，而数值型映射对字符串数据容忍度更高）
const SQL_TYPE_NUMERIC_RANK = { BIGINT: 3, DOUBLE: 2, BOOL: 1 };

// 通过 getRange 采样多页数据行，发现属性列及其类型（统计类型出现次数，冲突时择优）
async function discoverAttributeColumns(client, tableName, primaryKey) {
  const attrTypeCounts = new Map(); // name -> Map<sqlType, count>

  let startPk = primaryKey.map(pk => ({ [pk.name]: TableStore.INF_MIN }));
  const endPk = primaryKey.map(pk => ({ [pk.name]: TableStore.INF_MAX }));
  const PAGE_SIZE = 200;
  const MAX_PAGES = 5;

  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await promisify(cb =>
      client.getRange({
        tableName,
        direction: TableStore.Direction.FORWARD,
        inclusiveStartPrimaryKey: startPk,
        exclusiveEndPrimaryKey: endPk,
        limit: PAGE_SIZE,
        maxVersions: 1,
      }, cb)
    );

    for (const row of data.rows || []) {
      for (const col of row.attributes || []) {
        if (!col.columnName) continue;
        const sqlType = attrValueToSqlType(col.columnValue);
        if (!attrTypeCounts.has(col.columnName)) {
          attrTypeCounts.set(col.columnName, new Map());
        }
        const counts = attrTypeCounts.get(col.columnName);
        counts.set(sqlType, (counts.get(sqlType) || 0) + 1);
      }
    }

    const nextPk = data.nextStartPrimaryKey;
    if (!nextPk || nextPk.length === 0) break;
    // SDK 返回格式: [{name, value}]，转为请求格式 [{pkName: value}]
    startPk = nextPk.map(item =>
      item.name !== undefined ? { [item.name]: item.value } : item
    );
  }

  // 为每列选定类型：单一类型直接使用；混合类型时数值型优先，否则取出现最多的
  const attrMap = new Map();
  for (const [name, counts] of attrTypeCounts) {
    if (counts.size === 1) {
      attrMap.set(name, counts.keys().next().value);
      continue;
    }
    const entries = [...counts.entries()];
    const numericEntries = entries.filter(([t]) => SQL_TYPE_NUMERIC_RANK[t]);
    if (numericEntries.length > 0) {
      // 数值型中取优先级最高的（BIGINT > DOUBLE > BOOL）
      numericEntries.sort((a, b) => SQL_TYPE_NUMERIC_RANK[b[0]] - SQL_TYPE_NUMERIC_RANK[a[0]]);
      attrMap.set(name, numericEntries[0][0]);
    } else {
      // 非数值型混合：取出现次数最多的
      entries.sort((a, b) => b[1] - a[1]);
      attrMap.set(name, entries[0][0]);
    }
    console.log(`[sql] Column "${name}" has mixed types ${entries.map(([t, c]) => `${t}(${c})`).join(',')}, chose ${attrMap.get(name)}`);
  }
  return attrMap;
}

// 删除表的 SQL 映射（不影响底层数据表）
export async function dropSqlMapping(client, tableName) {
  try {
    await promisify(cb =>
      client.sqlQuery({ query: `DROP MAPPING TABLE \`${tableName}\`` }, cb)
    );
    console.log(`[sql] SQL mapping dropped for table: ${tableName}`);
    return true;
  } catch (e) {
    // 映射不存在等情况静默忽略
    console.log(`[sql] Drop mapping for ${tableName} skipped: ${e.message}`);
    return false;
  }
}

/**
 * 为已存在的数据表自动创建完整的 SQL 映射表（主键列 + 采样发现的属性列）
 * Tablestore SQL 只能查询已建立映射的表；服务端自动创建的映射仅含主键列和预定义列，
 * 会导致 SELECT * 查不到属性列数据，因此需要删除后重建完整映射
 */
async function ensureSqlMapping(client, tableName, excludeColumns = new Set()) {
  // 1. 确认基础表真实存在
  const listData = await promisify(cb => client.listTable({}, cb));
  const tables = listData.table_names || listData.tableNames || [];
  if (!tables.includes(tableName)) {
    // 表不存在但可能存在孤儿映射（表被删除后映射残留），一并清理
    await dropSqlMapping(client, tableName);
    throw new Error(`表 "${tableName}" 在实例中不存在，请检查 SQL 中的表名`);
  }

  // 2. 获取主键结构
  const desc = await promisify(cb => client.describeTable({ tableName }, cb));
  const tableMeta = desc.tableMeta || desc.table_meta || {};
  const primaryKey = tableMeta.primaryKey || tableMeta.primary_key || [];
  if (primaryKey.length === 0) {
    throw new Error(`无法获取表 "${tableName}" 的主键信息，无法自动创建 SQL 映射`);
  }

  // 3. 收集属性列：预定义列类型优先（服务端建映射时会校验），其余通过采样推断
  const definedColumns = tableMeta.definedColumn || tableMeta.defined_column || [];
  const attrColumns = new Map();
  for (const dc of definedColumns) {
    if (primaryKey.some(pk => pk.name === dc.name)) continue;
    if (excludeColumns.has(dc.name)) continue;
    const sqlType = DEFINED_COL_SQL_TYPE[dc.type] || DEFINED_COL_SQL_TYPE[String(dc.type).toUpperCase()] || 'MEDIUMTEXT';
    attrColumns.set(dc.name, sqlType);
  }
  try {
    const sampled = await discoverAttributeColumns(client, tableName, primaryKey);
    for (const [name, sqlType] of sampled) {
      if (excludeColumns.has(name)) continue;
      if (!attrColumns.has(name)) attrColumns.set(name, sqlType);
    }
  } catch (e) {
    console.log('[sql] Attribute sampling failed:', e.message);
  }

  // 4. 构造映射建表语句（指定 ENGINE='tablestore' 确保映射到基础表），
  //    若某列类型与实际数据/预定义列冲突，自动剔除该列后重试
  const pkDefs = primaryKey.map(pk => {
    const sqlType = PK_SQL_TYPE[pk.type] || PK_SQL_TYPE[String(pk.type).toUpperCase()] || 'VARCHAR(1024)';
    return `\`${pk.name}\` ${sqlType}`;
  });
  const pkNames = primaryKey.map(pk => `\`${pk.name}\``).join(', ');

  let lastErr = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    const attrDefs = [];
    for (const [name, sqlType] of attrColumns) {
      attrDefs.push(`\`${name}\` ${sqlType}`);
    }
    const mappingSql = `CREATE TABLE \`${tableName}\` (${[...pkDefs, ...attrDefs].join(', ')}, PRIMARY KEY(${pkNames})) ENGINE='tablestore'`;
    console.log(`[sql/query] Creating SQL mapping (attempt ${attempt + 1}):`, mappingSql);
    try {
      await promisify(cb => client.sqlQuery({ query: mappingSql }, cb));
      console.log(`[sql/query] SQL mapping created for table: ${tableName} (${attrColumns.size} attribute columns)`);
      return;
    } catch (e) {
      lastErr = e;
      const msg = e.message || '';
      if (/exist/i.test(msg) && attempt === 0) {
        // 旧映射残留（可能仅含主键列），先删后重建
        console.log('[sql/query] Mapping exists, dropping and recreating...');
        await dropSqlMapping(client, tableName);
        continue;
      }
      // 列类型冲突：剔除冲突列后重试
      const mismatch = /col:\s*[`]?(\w+)[`]?/i.exec(msg);
      if (mismatch && attrColumns.has(mismatch[1])) {
        console.log(`[sql/query] Column "${mismatch[1]}" type mismatch, removing from mapping: ${msg}`);
        attrColumns.delete(mismatch[1]);
        continue;
      }
      throw e;
    }
  }
  throw lastErr || new Error('SQL 映射创建失败');
}

// 判断映射表是否仅包含主键列（而基础表实际存在属性列数据）
async function isMappingMissingAttributes(client, tableName, resultSchemas) {
  const desc = await promisify(cb => client.describeTable({ tableName }, cb));
  const tableMeta = desc.tableMeta || desc.table_meta || {};
  const primaryKey = tableMeta.primaryKey || tableMeta.primary_key || [];
  if (primaryKey.length === 0) return false;

  // 结果列中存在非主键列，说明映射已包含属性列
  const hasNonPkColumn = (resultSchemas || []).some(
    s => !primaryKey.some(pk => pk.name === s.name)
  );
  if (hasNonPkColumn) return false;

  // 采样一行：若存在属性列数据，则映射不完整需要重建
  const sample = await promisify(cb =>
    client.getRange({
      tableName,
      direction: TableStore.Direction.FORWARD,
      inclusiveStartPrimaryKey: primaryKey.map(pk => ({ [pk.name]: TableStore.INF_MIN })),
      exclusiveEndPrimaryKey: primaryKey.map(pk => ({ [pk.name]: TableStore.INF_MAX })),
      limit: 1,
      maxVersions: 1,
    }, cb)
  );
  const firstRow = (sample.rows || [])[0];
  return !!firstRow && (firstRow.attributes || []).length > 0;
}

// 提取 SELECT * FROM 语句中的表名
function extractSelectStarTable(sql) {
  const m = /^\s*SELECT\s+\*\s+FROM\s+`?(\w+)`?/i.exec(sql || '');
  return m ? m[1] : null;
}

// 提取任意 SELECT ... FROM 语句中的表名
function extractFromTable(sql) {
  const m = /\bFROM\s+`?(\w+)`?/i.exec(sql || '');
  return m ? m[1] : null;
}

// 执行 SQL 查询（若报表无 SQL 映射则自动创建后重试）
router.post('/query', (req, res) => {
  const { connectionId, sql } = req.body;

  try {
    const client = getClient(connectionId);

    const params = {
      query: sql,
    };

    client.sqlQuery(params, async (err, data) => {
      if (err) {
        // 检测“表不存在”错误：若基础表存在则自动创建 SQL 映射并重试一次
        const missingTable = extractMissingTable(err.message);
        if (missingTable) {
          try {
            await ensureSqlMapping(client, missingTable);
          } catch (mappingErr) {
            return res.status(500).json({
              success: false,
              error: `自动创建 SQL 映射失败: ${mappingErr.message}（原始错误: ${err.message}）`,
            });
          }

          // 映射创建成功，重试原查询
          return client.sqlQuery(params, (retryErr, retryData) => {
            if (retryErr) {
              return res.status(500).json({ success: false, error: retryErr.message });
            }
            return sendSqlResult(res, retryData);
          });
        }

        // 检测“列类型不匹配”错误：映射列类型与实际数据冲突，
        // 剔除冲突列后重建映射并重试
        if (/Field type mismatch/i.test(err.message || '')) {
          const mismatchTable = extractFromTable(sql);
          const mismatchCol = /col:\s*[`]?(\w+)[`]?/i.exec(err.message || '');
          if (mismatchTable && mismatchCol) {
            try {
              console.log(`[sql/query] Runtime type mismatch on "${mismatchTable}.${mismatchCol[1]}", rebuilding mapping without it...`);
              await dropSqlMapping(client, mismatchTable);
              await ensureSqlMapping(client, mismatchTable, new Set([mismatchCol[1]]));
              await sleep(800);
              return client.sqlQuery(params, (retryErr, retryData) => {
                if (retryErr) {
                  return res.status(500).json({ success: false, error: retryErr.message });
                }
                return sendSqlResult(res, retryData);
              });
            } catch (mappingErr) {
              return res.status(500).json({
                success: false,
                error: `列类型冲突且重建映射失败: ${mappingErr.message}（原始错误: ${err.message}）`,
              });
            }
          }
        }
        return res.status(500).json({ success: false, error: err.message });
      }

      // 检测 SELECT * 查询的映射是否缺少属性列：
      // 服务端自动创建的映射仅含主键列，会导致 SELECT * 查不到属性列数据，
      // 需删除后重建包含属性列的完整映射再重试（无论当前返回多少行）
      const selectStarTable = extractSelectStarTable(sql);
      if (selectStarTable && data.sqlRows) {
        try {
          const schemas = data.sqlRows.sqlTableMeta ? data.sqlRows.sqlTableMeta.schemas : [];
          const needsRebuild = await isMappingMissingAttributes(client, selectStarTable, schemas);
          if (needsRebuild) {
            console.log(`[sql/query] Mapping for "${selectStarTable}" lacks attribute columns, rebuilding...`);
            await dropSqlMapping(client, selectStarTable);
            await ensureSqlMapping(client, selectStarTable);
            // 等待映射生效，避免重试时服务端仍使用旧映射
            await sleep(800);
            return client.sqlQuery(params, (retryErr, retryData) => {
              if (retryErr) {
                return res.status(500).json({ success: false, error: retryErr.message });
              }
              return sendSqlResult(res, retryData);
            });
          }
        } catch (checkErr) {
          // 映射完整性检查失败不影响正常返回结果
          console.log('[sql/query] Mapping completeness check skipped:', checkErr.message);
        }
      }

      sendSqlResult(res, data);
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 统一解析并返回 SQL 结果
function sendSqlResult(res, data) {
  const columns = [];
  const rows = [];

  if (data.sqlRows) {
    const sqlRows = data.sqlRows;
    const schemas = sqlRows.sqlTableMeta ? sqlRows.sqlTableMeta.schemas : [];
    // 注意：rowCount 可能是 Long 对象，必须转为数字后才能用于循环比较
    const rowCount = toNumber(sqlRows.rowCount);

    // 获取列信息
    for (const schema of schemas) {
      columns.push({
        name: schema.name,
        type: schema.typeName || 'STRING',
      });
    }

    // 获取行数据
    for (let r = 0; r < rowCount; r++) {
      const rowObj = {};
      for (let c = 0; c < schemas.length; c++) {
        rowObj[schemas[c].name] = normalizeCellValue(sqlRows.get(r, c));
      }
      rows.push(rowObj);
    }
  }

  console.log(`[sql/query] Result: ${rows.length} rows, ${columns.length} columns`);

  res.json({
    success: true,
    data: {
      columns,
      rows,
      rowCount: rows.length,
    },
  });
}

// SQL 执行计划
router.post('/explain', (req, res) => {
  const { connectionId, sql } = req.body;

  try {
    const client = getClient(connectionId);

    const params = {
      query: `EXPLAIN ${sql}`,
    };

    client.sqlQuery(params, (err, data) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }

      // 解析执行计划
      let plan = '';
      if (data.sqlRows) {
        const sqlRows = data.sqlRows;
        const schemas = sqlRows.sqlTableMeta ? sqlRows.sqlTableMeta.schemas : [];
        const planLines = [];
        const rowCount = toNumber(sqlRows.rowCount);
        for (let r = 0; r < rowCount; r++) {
          const line = [];
          for (let c = 0; c < schemas.length; c++) {
            line.push(String(normalizeCellValue(sqlRows.get(r, c)) ?? ''));
          }
          planLines.push(line.join(' '));
        }
        plan = planLines.join('\n');
      }

      res.json({
        success: true,
        data: { plan },
      });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
