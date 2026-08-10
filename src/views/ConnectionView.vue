<script setup lang="ts">
import { ref, computed } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useConnectionStore } from '../stores/connection';
import { useRouter } from 'vue-router';
import ConnectionDialog from '../components/connection/ConnectionDialog.vue';
import type { ConnectionConfig } from '../types/tablestore';

const router = useRouter();
const connectionStore = useConnectionStore();

const dialogVisible = ref(false);
const editingConnection = ref<ConnectionConfig | null>(null);
const connectingId = ref<string>('');

const savedConnections = computed(() => connectionStore.savedConnections);

// 打开新建对话框
function handleCreate() {
  editingConnection.value = null;
  dialogVisible.value = true;
}

// 打开编辑对话框
function handleEdit(conn: ConnectionConfig) {
  editingConnection.value = { ...conn };
  dialogVisible.value = true;
}

// 删除连接
async function handleDelete(conn: ConnectionConfig) {
  try {
    await ElMessageBox.confirm(
      `确定要删除连接 "${conn.name}" 吗？`,
      '删除确认',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
    );
    connectionStore.removeConnection(conn.id);
    ElMessage.success('连接已删除');
  } catch {
    // 用户取消
  }
}

// 连接到 Tablestore
async function handleConnect(conn: ConnectionConfig) {
  connectingId.value = conn.id;
  try {
    await connectionStore.connect(conn);
    ElMessage.success(`已连接到 ${conn.name}`);
    router.push('/tables');
  } catch (error: any) {
    const msg = error?.message || String(error);
    ElMessage.error(`连接失败: ${msg}`);
  } finally {
    connectingId.value = '';
  }
}

// 测试连接
async function handleTest(conn: ConnectionConfig) {
  connectingId.value = conn.id;
  try {
    const result = await connectionStore.testConnection({
      name: conn.name,
      endpoint: conn.endpoint,
      instanceName: conn.instanceName,
      accessKeyId: conn.accessKeyId,
      accessKeySecret: conn.accessKeySecret,
    });
    ElMessage.success(`连接成功！发现 ${result.tables.length} 个数据表`);
  } catch (error: any) {
    const msg = error?.message || String(error);
    ElMessage.error(`测试失败: ${msg}`);
  } finally {
    connectingId.value = '';
  }
}

// 保存连接
function handleSave(config: ConnectionConfig) {
  if (editingConnection.value) {
    connectionStore.updateConnection(config);
    ElMessage.success('连接配置已更新');
  } else {
    connectionStore.addConnection(config);
    ElMessage.success('连接配置已保存');
  }
  dialogVisible.value = false;
}
</script>

<template>
  <div class="connection-view">
    <!-- 操作栏 -->
    <div class="toolbar">
      <el-button type="primary" @click="handleCreate">
        <el-icon><Plus /></el-icon>
        新建连接
      </el-button>
    </div>

    <!-- 连接列表 -->
    <div v-if="savedConnections.length === 0" class="empty-state">
      <el-empty description="暂无保存的连接">
        <el-button type="primary" @click="handleCreate">创建第一个连接</el-button>
      </el-empty>
    </div>

    <div v-else class="connection-grid">
      <el-card
        v-for="conn in savedConnections"
        :key="conn.id"
        class="connection-card"
        shadow="hover"
      >
        <template #header>
          <div class="card-header">
            <div class="card-title">
              <el-icon :size="20" color="#409eff"><Connection /></el-icon>
              <span>{{ conn.name }}</span>
            </div>
            <el-dropdown trigger="click">
              <el-button text circle>
                <el-icon><MoreFilled /></el-icon>
              </el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item @click="handleEdit(conn)">
                    <el-icon><Edit /></el-icon>编辑
                  </el-dropdown-item>
                  <el-dropdown-item @click="handleTest(conn)">
                    <el-icon><VideoPlay /></el-icon>测试连接
                  </el-dropdown-item>
                  <el-dropdown-item divided @click="handleDelete(conn)">
                    <el-icon color="#f56c6c"><Delete /></el-icon>
                    <span style="color: #f56c6c">删除</span>
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </template>

        <div class="card-body">
          <div class="info-row">
            <span class="label">Endpoint:</span>
            <el-tooltip :content="conn.endpoint" placement="top">
              <span class="value">{{ conn.endpoint }}</span>
            </el-tooltip>
          </div>
          <div class="info-row">
            <span class="label">实例名:</span>
            <span class="value">{{ conn.instanceName }}</span>
          </div>
          <div class="info-row">
            <span class="label">AccessKey:</span>
            <span class="value">{{ conn.accessKeyId.slice(0, 8) }}****</span>
          </div>
        </div>

        <div class="card-footer">
          <el-button
            type="primary"
            :loading="connectingId === conn.id"
            @click="handleConnect(conn)"
          >
            <el-icon><Link /></el-icon>
            连接
          </el-button>
          <el-button
            :loading="connectingId === conn.id"
            @click="handleTest(conn)"
          >
            测试
          </el-button>
        </div>
      </el-card>
    </div>

    <!-- 新建/编辑对话框 -->
    <ConnectionDialog
      v-model:visible="dialogVisible"
      :connection="editingConnection"
      @save="handleSave"
    />
  </div>
</template>

<style scoped>
.connection-view {
  height: 100%;
}

.toolbar {
  margin-bottom: 20px;
}

.empty-state {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 400px;
}

.connection-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(350px, 1fr));
  gap: 20px;
}

.connection-card {
  transition: transform 0.2s;
}

.connection-card:hover {
  transform: translateY(-2px);
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.card-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 16px;
}

.card-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.info-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.info-row .label {
  color: var(--el-text-color-secondary);
  min-width: 80px;
}

.info-row .value {
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 200px;
}

.card-footer {
  margin-top: 20px;
  display: flex;
  gap: 12px;
}
</style>
