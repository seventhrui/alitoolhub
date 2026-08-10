import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import {
  createClient,
  getClient,
  removeClient,
  listClients,
  testConnection,
  restoreConnection,
  hasConnection,
} from '../services/ossClientManager.js';

const router = Router();

// ============ 连接管理 ============

// 测试连接（STS 授权 + 列出 Bucket）
router.post('/connection/test', async (req, res) => {
  try {
    const { region, endpoint, accessKeyId, accessKeySecret, roleArn, roleSessionName, durationSeconds, bucket } = req.body;
    if (!accessKeyId || !accessKeySecret || !roleArn) {
      return res.status(400).json({
        success: false,
        error: '缺少必填字段: accessKeyId, accessKeySecret, roleArn',
      });
    }
    const result = await testConnection({
      region,
      endpoint,
      accessKeyId,
      accessKeySecret,
      roleArn,
      roleSessionName,
      durationSeconds,
      bucket,
    });
    res.json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message || String(error) });
  }
});

// 创建连接
router.post('/connection/create', async (req, res) => {
  try {
    const { name, region, endpoint, accessKeyId, accessKeySecret, roleArn, roleSessionName, durationSeconds, bucket } = req.body;
    if (!accessKeyId || !accessKeySecret || !roleArn) {
      return res.status(400).json({
        success: false,
        error: '缺少必填字段: accessKeyId, accessKeySecret, roleArn',
      });
    }
    const connection = await createClient({
      name,
      region,
      endpoint,
      accessKeyId,
      accessKeySecret,
      roleArn,
      roleSessionName,
      durationSeconds,
      bucket,
    });
    res.json({ success: true, data: connection });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message || String(error) });
  }
});

// 列出活跃连接
router.get('/connection/list', (req, res) => {
  try {
    res.json({ success: true, data: listClients() });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 恢复连接（Sidecar 重启后前端调用）
router.post('/connection/restore', async (req, res) => {
  try {
    const config = req.body;
    if (!config || !config.id || !config.accessKeyId || !config.accessKeySecret || !config.roleArn) {
      return res.status(400).json({ success: false, error: '缺少恢复连接所需字段' });
    }
    const connection = await restoreConnection(config);
    res.json({ success: true, data: connection });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message || String(error) });
  }
});

// 检查连接是否有效
router.get('/connection/check/:id', (req, res) => {
  try {
    res.json({ success: true, data: { alive: hasConnection(req.params.id) } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 删除连接
router.delete('/connection/:id', (req, res) => {
  try {
    const removed = removeClient(req.params.id);
    if (!removed) {
      return res.status(404).json({ success: false, error: 'Connection not found' });
    }
    res.json({ success: true, data: null });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============ Bucket 与对象操作 ============

// 列出 Bucket（无 ListBuckets 权限时降级返回连接配置中的 Bucket）
router.get('/bucket/list', async (req, res) => {
  try {
    const { connectionId } = req.query;
    const client = getClient(connectionId);

    try {
      const result = await client.listBuckets();
      const buckets = (result.buckets || []).map(b => ({
        name: b.name,
        region: b.region || '',
        creationDate: b.creationDate || '',
      }));
      return res.json({ success: true, data: { buckets } });
    } catch (e) {
      // 角色缺少 ListBuckets 权限，尝试返回连接配置中的默认 Bucket
      const entry = listClients().find(c => c.id === connectionId);
      if (entry && entry.bucket) {
        return res.json({
          success: true,
          data: { buckets: [{ name: entry.bucket, region: entry.region || '', creationDate: '' }] },
        });
      }
      throw e;
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message || String(error) });
  }
});

// 浏览目录（delimiter=/ 分组）或按 key 搜索（传 search 参数时不使用 delimiter，递归匹配）
router.get('/list', async (req, res) => {
  try {
    const { connectionId, bucket, prefix = '', marker = '', maxKeys = 200, search } = req.query;
    const client = getClient(connectionId);

    const isSearch = !!search;
    const listParams = {
      prefix: prefix || undefined,
      marker: marker || undefined,
      'max-keys': Math.min(Number(maxKeys) || 200, 1000),
    };
    // 正常浏览用 delimiter='/' 分组目录和文件；搜索时不加 delimiter，递归匹配所有 key
    if (!isSearch) {
      listParams.delimiter = '/';
    }

    const result = await client.list(listParams, { bucket });

    const objects = (result.objects || []).map(obj => ({
      name: obj.name,
      key: obj.name,
      size: obj.size || 0,
      lastModified: obj.lastModified || '',
      etag: obj.etag || '',
      type: obj.type || '',
    }));

    const prefixes = isSearch
      ? []
      : (result.prefixes || []).map(p => ({ key: p, name: p }));

    res.json({
      success: true,
      data: {
        objects,
        prefixes,
        isTruncated: !!result.isTruncated,
        nextMarker: result.nextMarker || '',
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message || String(error) });
  }
});

// 下载文件到本地（流式）
router.get('/download', async (req, res) => {
  try {
    const { connectionId, bucket, key, localPath } = req.query;
    if (!key || !localPath) {
      return res.status(400).json({ success: false, error: '缺少参数: key, localPath' });
    }
    const client = getClient(connectionId);

    const dir = path.dirname(localPath);
    fs.mkdirSync(dir, { recursive: true });

    const result = await client.getStream(key, { bucket });
    const fileSize = Number(result.res.headers['content-length'] || 0);

    await new Promise((resolve, reject) => {
      const writeStream = fs.createWriteStream(localPath);
      result.stream.on('error', reject);
      writeStream.on('error', reject);
      writeStream.on('finish', resolve);
      result.stream.pipe(writeStream);
    });

    res.json({
      success: true,
      data: { key, localPath, size: fileSize },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message || String(error) });
  }
});

// 上传本地文件（流式）
router.post('/upload', async (req, res) => {
  try {
    const { connectionId, bucket, key, localPath } = req.body;
    if (!key || !localPath) {
      return res.status(400).json({ success: false, error: '缺少参数: key, localPath' });
    }
    if (!fs.existsSync(localPath) || !fs.statSync(localPath).isFile()) {
      return res.status(400).json({ success: false, error: `本地文件不存在: ${localPath}` });
    }
    const client = getClient(connectionId);

    const stat = fs.statSync(localPath);
    const result = await client.put(
      key,
      fs.createReadStream(localPath),
      { contentLength: stat.size, bucket }
    );

    res.json({
      success: true,
      data: { key, etag: result.etag || '', size: stat.size },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message || String(error) });
  }
});

// 删除单个对象
router.delete('/object', async (req, res) => {
  try {
    const { connectionId, bucket, key } = req.query;
    if (!key) {
      return res.status(400).json({ success: false, error: '缺少参数: key' });
    }
    const client = getClient(connectionId);
    await client.delete(key, { bucket });
    res.json({ success: true, data: { key } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message || String(error) });
  }
});

// 递归删除目录（列出全部对象后批量删除）
router.post('/delete-directory', async (req, res) => {
  try {
    const { connectionId, bucket, prefix } = req.body;
    if (!prefix) {
      return res.status(400).json({ success: false, error: '缺少参数: prefix' });
    }
    const client = getClient(connectionId);

    // 1. 递归收集所有 key
    const keys = [];
    let marker = null;
    do {
      const page = await client.list(
        {
          prefix: prefix.endsWith('/') ? prefix : prefix + '/',
          marker: marker || undefined,
          'max-keys': 1000,
        },
        { bucket }
      );
      for (const obj of page.objects || []) {
        keys.push(obj.name);
      }
      marker = page.isTruncated ? page.nextMarker : null;
    } while (marker);

    // 2. 批量删除（每次最多 1000 个）
    let deleted = 0;
    const failed = [];
    for (let i = 0; i < keys.length; i += 1000) {
      const batch = keys.slice(i, i + 1000);
      try {
        const result = await client.deleteMulti(batch, { quiet: true, bucket });
        deleted += (result.deleted || []).length;
        // quiet 模式下 deleted 为空，按批次计
        if (!result.deleted || result.deleted.length === 0) {
          deleted += batch.length;
        }
      } catch (e) {
        failed.push(...batch);
        console.error('[oss/delete-directory] batch failed:', e.message);
      }
    }

    res.json({
      success: true,
      data: { total: keys.length, deleted, failed: failed.length },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message || String(error) });
  }
});

export default router;
