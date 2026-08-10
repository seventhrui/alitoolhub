import TableStore from 'tablestore';
import { randomUUID } from 'crypto';

// 存储活跃的 Tablestore 客户端连接
const clients = new Map();

// 存储连接配置（用于重启后恢复）
const connectionConfigs = new Map();

/**
 * 创建 Tablestore 客户端连接
 */
export function createClient(config) {
  const { endpoint, instanceName, accessKeyId, accessKeySecret } = config;
  
  const client = new TableStore.Client({
    accessKeyId,
    secretAccessKey: accessKeySecret,
    endpoint,
    instancename: instanceName,
  });

  const id = randomUUID();
  clients.set(id, {
    client,
    config: {
      id,
      name: config.name || instanceName,
      endpoint,
      instanceName,
    },
  });

  // 保存配置用于恢复
  connectionConfigs.set(id, {
    id,
    name: config.name || instanceName,
    endpoint,
    instanceName,
    accessKeyId,
    accessKeySecret,
  });

  return {
    id,
    name: config.name || instanceName,
    endpoint,
    instanceName,
  };
}

/**
 * 获取客户端
 */
export function getClient(connectionId) {
  const entry = clients.get(connectionId);
  if (!entry) {
    throw new Error(`Connection not found: ${connectionId}`);
  }
  return entry.client;
}

/**
 * 删除客户端连接
 */
export function removeClient(connectionId) {
  connectionConfigs.delete(connectionId);
  return clients.delete(connectionId);
}

/**
 * 列出所有活跃连接
 */
export function listClients() {
  return Array.from(clients.values()).map(entry => entry.config);
}

/**
 * 恢复连接（Sidecar 重启后前端调用）
 */
export function restoreConnection(config) {
  const { id, endpoint, instanceName, accessKeyId, accessKeySecret, name } = config;

  const client = new TableStore.Client({
    accessKeyId,
    secretAccessKey: accessKeySecret,
    endpoint,
    instancename: instanceName,
  });

  clients.set(id, {
    client,
    config: { id, name, endpoint, instanceName },
  });

  connectionConfigs.set(id, config);

  return { id, name, endpoint, instanceName };
}

/**
 * 检查连接是否存在
 */
export function hasConnection(connectionId) {
  return clients.has(connectionId);
}

/**
 * 测试连接 (不保存)
 */
export async function testConnection(config) {
  const { endpoint, instanceName, accessKeyId, accessKeySecret } = config;
  
  const client = new TableStore.Client({
    accessKeyId,
    secretAccessKey: accessKeySecret,
    endpoint,
    instancename: instanceName,
  });

  // 添加 10 秒超时，防止 TableStore 端点不可达时无限等待
  const TIMEOUT_MS = 10_000;

  return Promise.race([
    new Promise((resolve, reject) => {
      client.listTable({}, (err, data) => {
        if (err) {
          reject(err);
        } else {
          resolve({ tables: data.table_names || data.tableNames || [] });
        }
      });
    }),
    new Promise((_, reject) => {
      setTimeout(() => {
        reject(new Error(`连接超时（${TIMEOUT_MS / 1000}s），请检查 Endpoint 是否正确、网络是否可达`));
      }, TIMEOUT_MS);
    }),
  ]);
}

export { TableStore };
