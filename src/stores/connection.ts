import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type { ConnectionConfig, ActiveConnection } from '../types/tablestore';
import { connectionApi } from '../api';

const STORAGE_KEY = 'tablestore-connections';
const HEARTBEAT_INTERVAL = 20000; // 20秒心跳
// check 接口只查内存 Map，几乎不会误报，因此发现连接失效立即恢复，缩短断连窗口
const MAX_HEARTBEAT_FAILURES = 1;

export const useConnectionStore = defineStore('connection', () => {
  // 保存的连接配置 (持久化到 localStorage)
  const savedConnections = ref<ConnectionConfig[]>(loadFromStorage());
  // 当前活跃连接
  const activeConnection = ref<ActiveConnection | null>(null);
  // 当前活跃连接对应的完整配置（用于重连）
  const activeConfig = ref<ConnectionConfig | null>(null);
  // 加载状态
  const loading = ref(false);
  // 连接状态: connected / reconnecting / disconnected
  const connectionStatus = ref<'connected' | 'reconnecting' | 'disconnected'>('disconnected');

  // 心跳定时器 & 失败计数
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let heartbeatFailures = 0;

  // isConnected 只看 activeConnection 是否存在
  // 不再依赖 connectionStatus，避免瞬时心跳错误导致 UI 闪断
  const isConnected = computed(() => activeConnection.value !== null);
  const currentConnectionId = computed(() => activeConnection.value?.id || '');

  function loadFromStorage(): ConnectionConfig[] {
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
  function addConnection(config: ConnectionConfig) {
    savedConnections.value.push(config);
    saveToStorage();
  }

  // 更新连接配置
  function updateConnection(config: ConnectionConfig) {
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
      stopHeartbeat();
      activeConnection.value = null;
      activeConfig.value = null;
      connectionStatus.value = 'disconnected';
    }
  }

  // 连接到 Tablestore
  async function connect(config: ConnectionConfig) {
    loading.value = true;
    try {
      const result = await connectionApi.create({
        name: config.name,
        endpoint: config.endpoint,
        instanceName: config.instanceName,
        accessKeyId: config.accessKeyId,
        accessKeySecret: config.accessKeySecret,
      });
      activeConnection.value = result;
      activeConfig.value = config;
      connectionStatus.value = 'connected';
      heartbeatFailures = 0;
      startHeartbeat();
      return result;
    } catch (error: any) {
      connectionStatus.value = 'disconnected';
      throw error;
    } finally {
      loading.value = false;
    }
  }

  // 测试连接
  async function testConnection(config: Omit<ConnectionConfig, 'id'>) {
    loading.value = true;
    try {
      return await connectionApi.test(config);
    } finally {
      loading.value = false;
    }
  }

  // 断开连接（用户主动）
  async function disconnect() {
    stopHeartbeat();
    if (activeConnection.value) {
      try {
        await connectionApi.delete(activeConnection.value.id);
      } catch {
        // ignore
      }
      activeConnection.value = null;
      activeConfig.value = null;
      connectionStatus.value = 'disconnected';
    }
  }

  // 自动重连（静默，不影响 UI）
  async function reconnect(): Promise<boolean> {
    if (!activeConfig.value) return false;

    try {
      // 关键：必须复用原活跃连接的 ID 调用 restore，
      // 否则 sidecar 会以配置 ID 注册新连接，导致前端各处持有的连接 ID 失效
      const oldConnectionId = activeConnection.value?.id;
      const result = await connectionApi.restore({
        ...activeConfig.value,
        id: oldConnectionId || activeConfig.value.id,
      });
      activeConnection.value = result;
      connectionStatus.value = 'connected';
      heartbeatFailures = 0;
      return true;
    } catch {
      // 重连失败不改变 activeConnection，保持 isConnected = true
      // 下次心跳会继续尝试
      return false;
    }
  }

  // 心跳检测
  function startHeartbeat() {
    stopHeartbeat();
    heartbeatTimer = setInterval(async () => {
      if (!activeConnection.value) {
        stopHeartbeat();
        return;
      }

      try {
        const { alive } = await connectionApi.check(activeConnection.value.id);
        if (!alive) {
          // 连接在 sidecar 中不存在，尝试恢复
          heartbeatFailures++;
          if (heartbeatFailures >= MAX_HEARTBEAT_FAILURES) {
            connectionStatus.value = 'reconnecting';
            await reconnect();
          }
        } else {
          // 恢复正常
          heartbeatFailures = 0;
          connectionStatus.value = 'connected';
        }
      } catch {
        // Sidecar 可能暂时不可用（Rust 层会自动重启它）
        heartbeatFailures++;
        if (heartbeatFailures >= MAX_HEARTBEAT_FAILURES) {
          connectionStatus.value = 'reconnecting';
          // 等 sidecar 恢复后重连
          try {
            await reconnect();
          } catch {
            // 忽略，下次心跳继续尝试
          }
        }
        // 未达到阈值时不做任何事，保持 connected 状态
      }
    }, HEARTBEAT_INTERVAL);
  }

  function stopHeartbeat() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    heartbeatFailures = 0;
  }

  return {
    savedConnections,
    activeConnection,
    activeConfig,
    loading,
    isConnected,
    currentConnectionId,
    connectionStatus,
    addConnection,
    updateConnection,
    removeConnection,
    connect,
    testConnection,
    disconnect,
    reconnect,
  };
});
