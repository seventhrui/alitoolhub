import { Router } from 'express';
import { getClient, TableStore } from '../services/clientManager.js';

const router = Router();

// 索引类型映射
const IndexType = {
  GLOBAL: TableStore.IndexType.IT_GLOBAL_INDEX,
  LOCAL: TableStore.IndexType.IT_LOCAL_INDEX,
};

// 创建二级索引
router.post('/create', (req, res) => {
  const { connectionId, tableName, indexName, indexType, primaryKey, definedColumns } = req.body;

  try {
    const client = getClient(connectionId);

    const params = {
      mainTableName: tableName,
      indexMeta: {
        name: indexName,
        primaryKey: primaryKey || [],
        definedColumns: definedColumns || [],
        indexType: IndexType[indexType] || IndexType.GLOBAL,
      },
    };

    client.createIndex(params, (err) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }
      res.json({ success: true, data: null });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 列出二级索引 (通过 describeTable 获取)
router.get('/list', (req, res) => {
  const { connectionId, tableName } = req.query;

  try {
    const client = getClient(connectionId);

    client.describeTable({ tableName }, (err, data) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }

      const indexes = (data.indexMetas || data.index_metas || []).map(idx => ({
        indexName: idx.name,
        indexType: idx.indexType === IndexType.LOCAL ? 'LOCAL' : 'GLOBAL',
        primaryKey: idx.primaryKey || [],
        definedColumns: idx.definedColumns || [],
      }));

      res.json({ success: true, data: indexes });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 删除二级索引
router.delete('/delete', (req, res) => {
  const { connectionId, tableName, indexName } = req.query;

  try {
    const client = getClient(connectionId);

    const params = {
      mainTableName: tableName,
      indexName,
    };

    client.dropIndex(params, (err) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }
      res.json({ success: true, data: null });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
