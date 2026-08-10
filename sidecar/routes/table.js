import { Router } from 'express';
import { getClient, TableStore } from '../services/clientManager.js';
import { dropSqlMapping } from './sql.js';

const router = Router();
const Long = TableStore.Long;

// 主键类型映射
const PrimaryKeyType = {
  STRING: TableStore.PrimaryKeyType.STRING,
  INTEGER: TableStore.PrimaryKeyType.INTEGER,
  BINARY: TableStore.PrimaryKeyType.BINARY,
};

// 反向映射：数字 → 字符串
const PrimaryKeyTypeReverse = {
  [TableStore.PrimaryKeyType.INTEGER]: 'INTEGER',
  [TableStore.PrimaryKeyType.STRING]: 'STRING',
  [TableStore.PrimaryKeyType.BINARY]: 'BINARY',
};

// 列出数据表
router.get('/list', (req, res) => {
  const { connectionId } = req.query;
  
  try {
    const client = getClient(connectionId);
    
    client.listTable({}, (err, data) => {
      if (err) {
        console.error('[table/list] Error:', err.message, err);
        return res.status(500).json({ success: false, error: err.message });
      }
      console.log('[table/list] Raw SDK response:', JSON.stringify(data, null, 2));
      console.log('[table/list] data keys:', Object.keys(data || {}));
      const tables = data.table_names || data.tableNames || data.TableNames || [];
      console.log(`[table/list] Found ${tables.length} tables:`, tables);
      res.json({ success: true, data: tables });
    });
  } catch (error) {
    console.error('[table/list] Exception:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// 创建数据表
router.post('/create', (req, res) => {
  const { connectionId, tableMeta, tableOptions, reservedThroughput } = req.body;
  
  try {
    const client = getClient(connectionId);
    
    // 构建主键 schema
    const primaryKeySchema = tableMeta.primaryKey.map(pk => {
      const schema = {
        name: pk.name,
        type: PrimaryKeyType[pk.type],
      };
      if (pk.option === 'AUTO_INCREMENT') {
        schema.option = TableStore.PrimaryKeyOption.AUTO_INCREMENT;
      }
      return schema;
    });

    const params = {
      tableMeta: {
        tableName: tableMeta.tableName,
        primaryKey: primaryKeySchema,
      },
      reservedThroughput: {
        capacityUnit: {
          read: reservedThroughput?.read || 0,
          write: reservedThroughput?.write || 0,
        },
      },
      tableOptions: {
        timeToLive: tableOptions?.timeToLive ?? -1,
        maxVersions: tableOptions?.maxVersions ?? 1,
        maxTimeDeviation: tableOptions?.maxTimeDeviation ?? 86400,
        allowUpdate: tableOptions?.allowUpdate ?? true,
      },
    };

    client.createTable(params, (err) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }
      res.json({ success: true, data: null });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 查询表详情
router.get('/describe', (req, res) => {
  const { connectionId, tableName } = req.query;
  
  try {
    const client = getClient(connectionId);
    
    client.describeTable({ tableName }, (err, data) => {
      if (err) {
        console.error('[table/describe] Error:', err.message);
        return res.status(500).json({ success: false, error: err.message });
      }

      console.log('[table/describe] Raw response keys:', Object.keys(data || {}));

      // SDK 返回驼峰: data.tableMeta.primaryKey, data.tableOptions, data.reservedThroughputDetails
      const tableMeta = data.tableMeta || data.table_meta || {};
      const tableOptions = data.tableOptions || data.table_options || {};
      const reservedDetails = data.reservedThroughputDetails || data.reserved_throughput_details || {};

      // 主键列表: [{name, type}] type 是数字 (1=INTEGER, 2=STRING, 3=BINARY)
      const rawPrimaryKey = tableMeta.primaryKey || tableMeta.primary_key || [];
      console.log('[table/describe] Raw primaryKey:', JSON.stringify(rawPrimaryKey));

      const primaryKey = rawPrimaryKey.map(pk => ({
        name: pk.name,
        type: PrimaryKeyTypeReverse[pk.type] || 'STRING',
        option: (pk.option !== undefined && pk.option !== null && TableStore.PrimaryKeyOption && pk.option === TableStore.PrimaryKeyOption.AUTO_INCREMENT) ? 'AUTO_INCREMENT' : 'NONE',
      }));

      const capacityUnit = reservedDetails.capacityUnit || reservedDetails.capacity_unit || {};

      // deviationCellVersionInSec 可能是 Long 对象，需转为数字
      let maxTimeDeviation = tableOptions.deviationCellVersionInSec ?? tableOptions.max_time_deviation;
      if (maxTimeDeviation && typeof maxTimeDeviation === 'object' && maxTimeDeviation.low !== undefined) {
        maxTimeDeviation = maxTimeDeviation.toNumber ? maxTimeDeviation.toNumber() : maxTimeDeviation.low;
      }

      const tableInfo = {
        tableName,
        primaryKey,
        tableOptions: {
          timeToLive: tableOptions.timeToLive ?? tableOptions.time_to_live,
          maxVersions: tableOptions.maxVersions ?? tableOptions.max_versions,
          maxTimeDeviation,
          allowUpdate: tableOptions.allowUpdate ?? tableOptions.allow_update,
        },
        reservedThroughput: {
          read: capacityUnit.read || 0,
          write: capacityUnit.write || 0,
        },
      };

      console.log('[table/describe] Parsed tableInfo:', JSON.stringify(tableInfo));
      res.json({ success: true, data: tableInfo });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 更新表
router.put('/update', (req, res) => {
  const { connectionId, tableName, tableOptions, reservedThroughput } = req.body;
  
  try {
    const client = getClient(connectionId);
    
    const params = {
      tableName,
      tableOptions: {},
      reservedThroughput: {
        capacityUnit: {
          read: reservedThroughput?.read || 0,
          write: reservedThroughput?.write || 0,
        },
      },
    };

    if (tableOptions) {
      if (tableOptions.timeToLive !== undefined) {
        params.tableOptions.timeToLive = tableOptions.timeToLive;
      }
      if (tableOptions.maxVersions !== undefined) {
        params.tableOptions.maxVersions = tableOptions.maxVersions;
      }
      if (tableOptions.maxTimeDeviation !== undefined) {
        params.tableOptions.maxTimeDeviation = tableOptions.maxTimeDeviation;
      }
      if (tableOptions.allowUpdate !== undefined) {
        params.tableOptions.allowUpdate = tableOptions.allowUpdate;
      }
    }

    client.updateTable(params, (err) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }
      res.json({ success: true, data: null });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Promise 化工具函数
function promisify(fn) {
  return new Promise((resolve, reject) => {
    fn((err, data) => {
      if (err) reject(err);
      else resolve(data);
    });
  });
}

// 删除表（自动先删除表上的多元索引和二级索引）
router.delete('/delete', async (req, res) => {
  const { connectionId, tableName } = req.query;

  try {
    const client = getClient(connectionId);

    // 1. 删除表上的所有多元索引
    try {
      const searchIdxData = await promisify(cb =>
        client.listSearchIndex({ tableName }, cb)
      );
      const searchIndexes = searchIdxData.indices || searchIdxData.indexInfos || [];
      for (const idx of searchIndexes) {
        const indexName = idx.indexName || idx.index_name;
        if (!indexName) continue;
        console.log(`[table/delete] Deleting search index: ${indexName} on table ${tableName}`);
        await promisify(cb => client.deleteSearchIndex({ tableName, indexName }, cb));
      }
    } catch (e) {
      console.error('[table/delete] Failed to clean search indexes:', e.message);
      return res.status(500).json({
        success: false,
        error: `删除多元索引失败，无法删除表: ${e.message}`,
      });
    }

    // 2. 删除表上的所有二级索引
    try {
      const descData = await promisify(cb => client.describeTable({ tableName }, cb));
      const indexMetas = descData.indexMetas || descData.index_metas || [];
      for (const meta of indexMetas) {
        if (!meta.name) continue;
        console.log(`[table/delete] Deleting secondary index: ${meta.name} on table ${tableName}`);
        await promisify(cb =>
          client.dropIndex({ mainTableName: tableName, indexName: meta.name }, cb)
        );
      }
    } catch (e) {
      console.error('[table/delete] Failed to clean secondary indexes:', e.message);
      return res.status(500).json({
        success: false,
        error: `删除二级索引失败，无法删除表: ${e.message}`,
      });
    }

    // 3. 删除表
    await promisify(cb => client.deleteTable({ tableName }, cb));
    console.log(`[table/delete] Table ${tableName} deleted successfully`);

    // 4. 清理 SQL 映射（删表不会自动删映射，残留的孤儿映射会导致后续同名表 SQL 查询异常）
    await dropSqlMapping(client, tableName);

    res.json({ success: true, data: null });
  } catch (error) {
    console.error('[table/delete] Error:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
