import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type { OssConnectionConfig, OssActiveConnection } from '../types/oss';
import { ossApi } from '../api/oss';

const STORAGE_KEY = 'tablestore-oss-connections';

export const useOssStore = defineStore('oss', () => {
  // 保存的连接配置 (持久化到 localStorage)
  const savedConnections = ref<OssConnectionConfig[]>(loadFromStorage());
  // 当前活跃连接
  const activeConnection = ref<OssActiveConnection | null>(null);
  // 当前活跃连接对应的完整配置（用于重连）
  const activeConfig = ref<OssConnectionConfig | null>(null);
  // 加载状态
  const loading = ref(false);

  const isConnected = computed(() => activeConnection.value !== null);
  const currentConnectionId = computed(() => activeConnection.value?.id || '');

  function loadFromStorage(): OssConnectionConfig[] {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  function saveToStorage() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(savedConnections.value));
  }

  // 添加连接配置
  function addConnection(config: OssConnectionConfig) {
    savedConnections.value.push(config);
    saveToStorage();
  }

  // 更新连接配置
  function updateConnection(config: OssConnectionConfig) {
    const index = savedConnections.value.findIndex(c => c.id === config.id);
    if (index !== -1) {
      savedConnections.value[index] = config;
      saveToStorage();
    }
  }

  // 删除连接配置
  function removeConnection(id: string) {
    savedConnections.value = savedConnections.value.filter(c => c.id !== id);
    saveToStorage();
    if (activeConnection.value?.id === id) {
      activeConnection.value = null;
      activeConfig.value = null;
    }
  }

  // 连接到 OSS（STS 授权）
  async function connect(config: OssConnectionConfig) {
    loading.value = true;
    try {
      const result = await ossApi.create({
        name: config.name,
        region: config.region,
        endpoint: config.endpoint,
        accessKeyId: config.accessKeyId,
        accessKeySecret: config.accessKeySecret,
        roleArn: config.roleArn,
        roleSessionName: config.roleSessionName,
        durationSeconds: config.durationSeconds,
        bucket: config.bucket,
      });
      activeConnection.value = result;
      activeConfig.value = config;
      return result;
    } catch (error: any) {
      throw error;
    } finally {
      loading.value = false;
    }
  }

  // 测试连接
  async function testConnection(config: Omit<OssConnectionConfig, 'id'>) {
    loading.value = true;
    try {
      return await ossApi.test(config);
    } finally {
      loading.value = false;
    }
  }

  // 断开连接（用户主动）
  async function disconnect() {
    if (activeConnection.value) {
      try {
        await ossApi.delete(activeConnection.value.id);
      } catch {
        // ignore
      }
      activeConnection.value = null;
      activeConfig.value = null;
    }
  }

  // 恢复连接（Sidecar 重启后调用）
  async function restoreActiveConnection(): Promise<boolean> {
    if (!activeConfig.value) return false;
    try {
      const oldConnectionId = activeConnection.value?.id;
      const result = await ossApi.restore({
        ...activeConfig.value,
        id: oldConnectionId || activeConfig.value.id,
      });
      activeConnection.value = result;
      return true;
    } catch {
      return false;
    }
  }

  return {
    savedConnections,
    activeConnection,
    activeConfig,
    loading,
    isConnected,
    currentConnectionId,
    addConnection,
    updateConnection,
    removeConnection,
    connect,
    testConnection,
    disconnect,
    restoreActiveConnection,
  };
});
