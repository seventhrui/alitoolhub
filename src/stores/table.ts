import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { TableInfo } from '../types/tablestore';
import { tableApi } from '../api';
import { useConnectionStore } from './connection';

export const useTableStore = defineStore('table', () => {
  const tables = ref<string[]>([]);
  const currentTable = ref<string>('');
  const currentTableInfo = ref<TableInfo | null>(null);
  const loading = ref(false);
  const error = ref<string>('');

  // 获取表列表
  async function fetchTables() {
    const connectionStore = useConnectionStore();
    if (!connectionStore.currentConnectionId) return;

    loading.value = true;
    error.value = '';
    try {
      tables.value = await tableApi.list(connectionStore.currentConnectionId);
    } catch (e: any) {
      const msg = e.message || '获取表列表失败';
      // 检测连接丢失，尝试自动恢复
      if (msg.includes('Connection not found') || msg.includes('connection')) {
        const restored = await connectionStore.reconnect();
        if (restored) {
          // 恢复成功，重试
          try {
            tables.value = await tableApi.list(connectionStore.currentConnectionId);
            return;
          } catch (retryErr: any) {
            error.value = retryErr.message || '重试失败';
          }
        } else {
          error.value = '连接已丢失，请重新连接';
        }
      } else {
        error.value = msg;
      }
      throw e;
    } finally {
      loading.value = false;
    }
  }

  // 设置当前表
  async function setCurrentTable(tableName: string) {
    const connectionStore = useConnectionStore();
    if (!connectionStore.currentConnectionId) return;

    currentTable.value = tableName;
    loading.value = true;
    try {
      currentTableInfo.value = await tableApi.describe(
        connectionStore.currentConnectionId,
        tableName
      );
    } catch (e: any) {
      // 连接丢失时尝试恢复
      if ((e.message || '').includes('Connection not found')) {
        await connectionStore.reconnect();
        try {
          currentTableInfo.value = await tableApi.describe(
            connectionStore.currentConnectionId,
            tableName
          );
          return;
        } catch {
          // 恢复失败
        }
      }
      throw e;
    } finally {
      loading.value = false;
    }
  }

  // 刷新表信息
  async function refreshTableInfo() {
    if (currentTable.value) {
      await setCurrentTable(currentTable.value);
    }
  }

  // 清空状态
  function reset() {
    tables.value = [];
    currentTable.value = '';
    currentTableInfo.value = null;
    error.value = '';
  }

  return {
    tables,
    currentTable,
    currentTableInfo,
    loading,
    error,
    fetchTables,
    setCurrentTable,
    refreshTableInfo,
    reset,
  };
});
