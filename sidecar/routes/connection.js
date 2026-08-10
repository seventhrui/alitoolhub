import { Router } from 'express';
import { createClient, removeClient, listClients, testConnection, restoreConnection, hasConnection } from '../services/clientManager.js';

const router = Router();

// 创建连接
router.post('/create', (req, res) => {
  try {
    const { endpoint, instanceName, accessKeyId, accessKeySecret, name } = req.body;
    
    if (!endpoint || !instanceName || !accessKeyId || !accessKeySecret) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: endpoint, instanceName, accessKeyId, accessKeySecret',
      });
    }

    const connection = createClient({
      endpoint,
      instanceName,
      accessKeyId,
      accessKeySecret,
      name,
    });

    res.json({ success: true, data: connection });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 测试连接
router.post('/test', async (req, res) => {
  try {
    const { endpoint, instanceName, accessKeyId, accessKeySecret } = req.body;
    
    if (!endpoint || !instanceName || !accessKeyId || !accessKeySecret) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields',
      });
    }

    const result = await testConnection({
      endpoint,
      instanceName,
      accessKeyId,
      accessKeySecret,
    });

    res.json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 列出活跃连接
router.get('/list', (req, res) => {
  try {
    const connections = listClients();
    res.json({ success: true, data: connections });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 恢复连接（Sidecar 重启后前端调用）
router.post('/restore', (req, res) => {
  try {
    const { id, endpoint, instanceName, accessKeyId, accessKeySecret, name } = req.body;

    if (!id || !endpoint || !instanceName || !accessKeyId || !accessKeySecret) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields for restore',
      });
    }

    // 如果连接已存在，直接返回
    if (hasConnection(id)) {
      return res.json({ success: true, data: { id, name, endpoint, instanceName } });
    }

    const connection = restoreConnection({
      id,
      endpoint,
      instanceName,
      accessKeyId,
      accessKeySecret,
      name,
    });

    res.json({ success: true, data: connection });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 检查连接是否有效
router.get('/check/:id', (req, res) => {
  try {
    const { id } = req.params;
    const exists = hasConnection(id);
    res.json({ success: true, data: { alive: exists } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 删除连接
router.delete('/:id', (req, res) => {
  try {
    const { id } = req.params;
    const removed = removeClient(id);
    
    if (!removed) {
      return res.status(404).json({
        success: false,
        error: 'Connection not found',
      });
    }

    res.json({ success: true, data: null });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
