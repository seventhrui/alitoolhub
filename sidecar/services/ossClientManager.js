import OSS from 'ali-oss';
import Core from '@alicloud/pop-core';
import { randomUUID } from 'crypto';

// 存储活跃的 OSS 客户端连接
const clients = new Map();

// 存储连接配置（用于重启后恢复）
const connectionConfigs = new Map();

/**
 * 通过 STS AssumeRole 获取临时访问凭证
 * @returns {{ accessKeyId, accessKeySecret, securityToken, expiration }}
 */
export async function getStsToken(config) {
  const { accessKeyId, accessKeySecret, roleArn, roleSessionName, durationSeconds } = config;

  const core = new Core({
    accessKeyId,
    accessKeySecret,
    endpoint: 'https://sts.aliyuncs.com',
    apiVersion: '2015-04-01',
  });

  const resp = await core.request(
    'AssumeRole',
    {
      RoleArn: roleArn,
      RoleSessionName: roleSessionName || 'tablestore-gui',
      DurationSeconds: durationSeconds || 3600,
    },
    { method: 'POST' }
  );

  const c = resp.Credentials;
  return {
    accessKeyId: c.AccessKeyId,
    accessKeySecret: c.AccessKeySecret,
    securityToken: c.SecurityToken,
    expiration: c.Expiration,
  };
}

// 用 STS 临时凭证构建 ali-oss 客户端（自动刷新 token）
function buildClient(config, sts) {
  const ossConfig = {
    accessKeyId: sts.accessKeyId,
    accessKeySecret: sts.accessKeySecret,
    stsToken: sts.securityToken,
    secure: true,
    // token 过期前自动刷新
    refreshSTSToken: async () => {
      const renewed = await getStsToken(config);
      return {
        accessKeyId: renewed.accessKeyId,
        accessKeySecret: renewed.accessKeySecret,
        stsToken: renewed.securityToken,
      };
    },
    refreshSTSTokenInterval: Math.max(60, Math.floor((config.durationSeconds || 3600) / 2)),
  };

  // endpoint 与 region 二选一（endpoint 优先）
  if (config.endpoint) {
    ossConfig.endpoint = config.endpoint;
  } else {
    ossConfig.region = config.region || 'oss-cn-hangzhou';
  }
  if (config.bucket) {
    ossConfig.bucket = config.bucket;
  }
  return new OSS(ossConfig);
}

function toPublicConfig(config) {
  return {
    id: config.id,
    name: config.name,
    region: config.region || '',
    endpoint: config.endpoint || '',
    bucket: config.bucket || '',
    durationSeconds: config.durationSeconds || 3600,
  };
}

/**
 * 创建 OSS 连接（STS 授权）
 */
export async function createClient(config) {
  const sts = await getStsToken(config);
  const client = buildClient(config, sts);

  const id = randomUUID();
  clients.set(id, {
    client,
    stsExpiration: sts.expiration,
  });

  const fullConfig = {
    id,
    name: config.name || 'OSS 连接',
    region: config.region || '',
    endpoint: config.endpoint || '',
    bucket: config.bucket || '',
    accessKeyId: config.accessKeyId,
    accessKeySecret: config.accessKeySecret,
    roleArn: config.roleArn,
    roleSessionName: config.roleSessionName || 'tablestore-gui',
    durationSeconds: config.durationSeconds || 3600,
  };
  connectionConfigs.set(id, fullConfig);

  return toPublicConfig(fullConfig);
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
  return Array.from(clients.keys()).map(id => {
    const config = connectionConfigs.get(id);
    return toPublicConfig(config);
  });
}

/**
 * 恢复连接（Sidecar 重启后前端调用）
 */
export async function restoreConnection(config) {
  const { id } = config;

  if (clients.has(id)) {
    return toPublicConfig(config);
  }

  const sts = await getStsToken(config);
  const client = buildClient(config, sts);
  clients.set(id, { client, stsExpiration: sts.expiration });
  connectionConfigs.set(id, config);

  return toPublicConfig(config);
}

/**
 * 检查连接是否存在
 */
export function hasConnection(connectionId) {
  return clients.has(connectionId);
}

/**
 * 测试连接（STS 授权 + 验证 Bucket 访问，不保存）
 * 角色可能没有 ListBuckets 权限（最小权限角色），此时降级为验证配置的 Bucket
 * @returns {{ buckets: Array, stsExpiration: string }}
 */
export async function testConnection(config) {
  const sts = await getStsToken(config);
  const client = buildClient(config, sts);

  // 1. 尝试列出所有 Bucket
  try {
    const result = await client.listBuckets();
    const buckets = (result.buckets || []).map(b => ({
      name: b.name,
      region: b.region || '',
      creationDate: b.creationDate || '',
    }));
    return { buckets, stsExpiration: sts.expiration };
  } catch (e) {
    // 403 等权限不足：降级验证
    if (!config.bucket) {
      throw new Error(`STS 授权成功，但无法列出 Bucket（角色可能缺少 ListBuckets 权限）: ${e.message}`);
    }
  }

  // 2. 用配置的 Bucket 验证访问
  try {
    await client.list({ delimiter: '/', 'max-keys': 1 }, { bucket: config.bucket });
    return {
      buckets: [{ name: config.bucket, region: config.region || '', creationDate: '' }],
      stsExpiration: sts.expiration,
    };
  } catch (e) {
    throw new Error(`无法访问 Bucket "${config.bucket}": ${e.message}`);
  }
}

export { OSS };
