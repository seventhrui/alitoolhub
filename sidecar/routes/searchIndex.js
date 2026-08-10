import { Router } from 'express';
import { getClient, TableStore } from '../services/clientManager.js';

const router = Router();
const Long = TableStore.Long;

// 判断是否为 Long 类型
function isLong(value) {
  return value !== null && typeof value === 'object' && value.low !== undefined && value.high !== undefined;
}

// 字段类型映射
const FieldType = {
  KEYWORD: TableStore.FieldType.KEYWORD,
  TEXT: TableStore.FieldType.TEXT,
  LONG: TableStore.FieldType.LONG,
  DOUBLE: TableStore.FieldType.DOUBLE,
  BOOLEAN: TableStore.FieldType.BOOLEAN,
  DATE: TableStore.FieldType.DATE,
  GEO_POINT: TableStore.FieldType.GEO_POINT,
  NESTED: TableStore.FieldType.NESTED,
};

// 查询类型映射
const QueryType = {
  MATCH_ALL: TableStore.QueryType.MATCH_ALL_QUERY,
  MATCH: TableStore.QueryType.MATCH_QUERY,
  MATCH_PHRASE: TableStore.QueryType.MATCH_PHRASE_QUERY,
  TERM: TableStore.QueryType.TERM_QUERY,
  TERMS: TableStore.QueryType.TERMS_QUERY,
  RANGE: TableStore.QueryType.RANGE_QUERY,
  PREFIX: TableStore.QueryType.PREFIX_QUERY,
  WILDCARD: TableStore.QueryType.WILDCARD_QUERY,
  BOOL: TableStore.QueryType.BOOL_QUERY,
  EXISTS: TableStore.QueryType.EXISTS_QUERY,
};

// 创建多元索引
router.post('/create', (req, res) => {
  const { connectionId, tableName, indexName, fieldSchemas } = req.body;

  try {
    const client = getClient(connectionId);

    const schema = fieldSchemas.map(field => {
      const fieldSchema = {
        fieldName: field.fieldName,
        fieldType: FieldType[field.fieldType],
        index: field.index !== false,
        enableSortAndAgg: field.enableSortAndAgg !== false,
        store: field.store === true,
      };

      if (field.isAnArray) {
        fieldSchema.isAnArray = true;
      }

      if (field.analyzer) {
        fieldSchema.analyzer = field.analyzer;
      }

      // NESTED 类型的子字段
      if (field.fieldType === 'NESTED' && field.subFieldSchemas) {
        fieldSchema.subFieldSchemas = field.subFieldSchemas.map(sub => ({
          fieldName: sub.fieldName,
          fieldType: FieldType[sub.fieldType],
          index: sub.index !== false,
          enableSortAndAgg: sub.enableSortAndAgg !== false,
        }));
      }

      return fieldSchema;
    });

    const params = {
      tableName,
      indexName,
      schema: {
        fieldSchemas: schema,
      },
    };

    client.createSearchIndex(params, (err) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }
      res.json({ success: true, data: null });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 列出多元索引
router.get('/list', (req, res) => {
  const { connectionId, tableName } = req.query;

  try {
    const client = getClient(connectionId);

    client.listSearchIndex({ tableName }, (err, data) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }

      const indexes = (data.indices || data.indexInfos || []).map(idx => ({
        indexName: idx.indexName || idx.index_name,
        tableName: idx.tableName || idx.table_name,
      }));

      res.json({ success: true, data: indexes });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 查询多元索引详情
router.get('/describe', (req, res) => {
  const { connectionId, tableName, indexName } = req.query;

  try {
    const client = getClient(connectionId);

    client.describeSearchIndex({ tableName, indexName }, (err, data) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }

      const fieldSchemas = (data.schema?.fieldSchemas || []).map(field => ({
        fieldName: field.fieldName,
        fieldType: Object.keys(FieldType).find(k => FieldType[k] === field.fieldType) || 'KEYWORD',
        index: field.index,
        enableSortAndAgg: field.enableSortAndAgg,
        store: field.store,
        isAnArray: field.isAnArray,
        analyzer: field.analyzer,
      }));

      const result = {
        indexName,
        tableName,
        fieldSchemas,
        syncStat: data.syncStat?.syncPhase,
      };

      res.json({ success: true, data: result });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 删除多元索引
router.delete('/delete', (req, res) => {
  const { connectionId, tableName, indexName } = req.query;

  try {
    const client = getClient(connectionId);

    client.deleteSearchIndex({ tableName, indexName }, (err) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }
      res.json({ success: true, data: null });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 构建查询
function buildQuery(query) {
  if (!query || !query.type) {
    return { queryType: QueryType.MATCH_ALL };
  }

  switch (query.type) {
    case 'MATCH_ALL':
      return { queryType: QueryType.MATCH_ALL };

    case 'MATCH':
      return {
        queryType: QueryType.MATCH,
        query: {
          fieldName: query.fieldName,
          text: query.text,
        },
      };

    case 'MATCH_PHRASE':
      return {
        queryType: QueryType.MATCH_PHRASE,
        query: {
          fieldName: query.fieldName,
          text: query.text,
        },
      };

    case 'TERM':
      return {
        queryType: QueryType.TERM,
        query: {
          fieldName: query.fieldName,
          term: query.value,
        },
      };

    case 'TERMS':
      return {
        queryType: QueryType.TERMS,
        query: {
          fieldName: query.fieldName,
          terms: query.values || [],
        },
      };

    case 'RANGE':
      const rangeQuery = { fieldName: query.fieldName };
      if (query.greaterThan !== undefined) rangeQuery.rangeFrom = query.greaterThan;
      if (query.greaterThanOrEqual !== undefined) rangeQuery.rangeFrom = query.greaterThanOrEqual;
      if (query.lessThan !== undefined) rangeQuery.rangeTo = query.lessThan;
      if (query.lessThanOrEqual !== undefined) rangeQuery.rangeTo = query.lessThanOrEqual;
      return {
        queryType: QueryType.RANGE,
        query: rangeQuery,
      };

    case 'PREFIX':
      return {
        queryType: QueryType.PREFIX,
        query: {
          fieldName: query.fieldName,
          prefix: query.prefix,
        },
      };

    case 'WILDCARD':
      return {
        queryType: QueryType.WILDCARD,
        query: {
          fieldName: query.fieldName,
          value: query.value,
        },
      };

    case 'EXISTS':
      return {
        queryType: QueryType.EXISTS,
        query: {
          fieldName: query.fieldName,
        },
      };

    case 'BOOL':
      const boolQuery = {};
      if (query.must && query.must.length > 0) {
        boolQuery.mustQueries = query.must.map(buildQuery);
      }
      if (query.mustNot && query.mustNot.length > 0) {
        boolQuery.mustNotQueries = query.mustNot.map(buildQuery);
      }
      if (query.should && query.should.length > 0) {
        boolQuery.shouldQueries = query.should.map(buildQuery);
        if (query.minimumShouldMatch) {
          boolQuery.minimumShouldMatch = query.minimumShouldMatch;
        }
      }
      if (query.filter && query.filter.length > 0) {
        boolQuery.filterQueries = query.filter.map(buildQuery);
      }
      return {
        queryType: QueryType.BOOL,
        query: boolQuery,
      };

    default:
      return { queryType: QueryType.MATCH_ALL };
  }
}

// 解析行数据
function parseRow(row) {
  if (!row) return null;

  const primaryKey = (row.primaryKey || []).map(pk => {
    let name, value;
    if (pk.name !== undefined && pk.value !== undefined) {
      name = pk.name;
      value = pk.value;
    } else {
      name = Object.keys(pk)[0];
      value = pk[name];
    }
    let type = 'STRING';

    if (isLong(value)) {
      type = 'INTEGER';
      value = value.toString ? value.toString() : String(value.low);
    } else if (Buffer.isBuffer(value)) {
      type = 'BINARY';
      value = value.toString('base64');
    }

    return { name, type, value };
  });

  const attributes = (row.attributes || []).map(attr => {
    let name, value, timestamp = null;
    if (attr.columnName !== undefined) {
      name = attr.columnName;
      value = attr.columnValue;
      timestamp = attr.timestamp || null;
    } else {
      name = Object.keys(attr)[0];
      value = attr[name];
      if (Array.isArray(value)) {
        timestamp = value[1];
        value = value[0];
      }
    }
    let type = 'STRING';

    if (isLong(value)) {
      type = 'INTEGER';
      value = value.toString ? value.toString() : String(value.low);
    } else if (typeof value === 'number') {
      type = Number.isInteger(value) ? 'INTEGER' : 'DOUBLE';
    } else if (typeof value === 'boolean') {
      type = 'BOOLEAN';
    } else if (Buffer.isBuffer(value)) {
      type = 'BINARY';
      value = value.toString('base64');
    }

    return { name, type, value, timestamp };
  });

  return { primaryKey, attributes };
}

// 多元索引查询
router.post('/search', (req, res) => {
  const { connectionId, tableName, indexName, query, limit, offset, columnsToGet } = req.body;

  try {
    const client = getClient(connectionId);

    const params = {
      tableName,
      indexName,
      searchQuery: {
        offset: offset || 0,
        limit: limit || 10,
        getTotalCount: true,
        query: buildQuery(query),
      },
      columnToGet: columnsToGet && columnsToGet.length > 0
        ? { returnType: TableStore.ColumnReturnType.RETURN_SPECIFIED, returnNames: columnsToGet }
        : { returnType: TableStore.ColumnReturnType.RETURN_ALL },
    };

    client.search(params, (err, data) => {
      if (err) {
        return res.status(500).json({ success: false, error: err.message });
      }

      const rows = (data.rows || []).map(parseRow);
      const totalCount = data.totalCounts || 0;

      res.json({ success: true, data: { rows, totalCount } });
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
