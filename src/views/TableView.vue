<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useConnectionStore } from '../stores/connection';
import { useTableStore } from '../stores/table';
import { tableApi } from '../api';
import CreateTableDialog from '../components/table/CreateTableDialog.vue';
import UpdateTableDialog from '../components/table/UpdateTableDialog.vue';
import TableInfoDrawer from '../components/table/TableInfoDrawer.vue';
import type { TableInfo, CreateTableParams, UpdateTableParams } from '../types/tablestore';

const connectionStore = useConnectionStore();
const tableStore = useTableStore();
const router = useRouter();

const createDialogVisible = ref(false);
const updateDialogVisible = ref(false);
const infoDrawerVisible = ref(false);
const selectedTable = ref<TableInfo | null>(null);
const loadingTable = ref('');

const tables = computed(() => tableStore.tables);
const loading = computed(() => tableStore.loading);

onMounted(async () => {
  if (connectionStore.isConnected) {
    try {
      await tableStore.fetchTables();
    } catch {
      // 错误已在 store 中记录
    }
  }
});

// 刷新表列表
async function handleRefresh() {
  try {
    await tableStore.fetchTables();
    ElMessage.success('表列表已刷新');
  } catch (e: any) {
    ElMessage.error(`刷新失败: ${e.message}`);
  }
}

// 查看表详情
async function handleViewInfo(tableName: string) {
  loadingTable.value = tableName;
  try {
    const info = await tableApi.describe(connectionStore.currentConnectionId, tableName);
    selectedTable.value = info;
    infoDrawerVisible.value = true;
  } catch (error: any) {
    ElMessage.error(`获取表信息失败: ${error.message}`);
  } finally {
    loadingTable.value = '';
  }
}

// 编辑表
async function handleUpdate(tableName: string) {
  loadingTable.value = tableName;
  try {
    const info = await tableApi.describe(connectionStore.currentConnectionId, tableName);
    selectedTable.value = info;
    updateDialogVisible.value = true;
  } catch (error: any) {
    ElMessage.error(`获取表信息失败: ${error.message}`);
  } finally {
    loadingTable.value = '';
  }
}

// 删除表
async function handleDelete(tableName: string) {
  try {
    await ElMessageBox.confirm(
      `确定要删除表 "${tableName}" 吗？表上的多元索引和二级索引也会被一并删除，此操作不可恢复！`,
      '删除确认',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
    );
    
    await tableApi.delete(connectionStore.currentConnectionId, tableName);
    ElMessage.success('表已删除');
    await tableStore.fetchTables();
  } catch (error: any) {
    if (error !== 'cancel') {
      ElMessage.error(`删除失败: ${error.message}`);
    }
  }
}

// 创建表
async function handleCreate(params: CreateTableParams) {
  try {
    await tableApi.create(params);
    ElMessage.success('表创建成功');
    createDialogVisible.value = false;
    await tableStore.fetchTables();
  } catch (error: any) {
    ElMessage.error(`创建失败: ${error.message}`);
    throw error;
  }
}

// 更新表
async function handleUpdateSubmit(params: UpdateTableParams) {
  try {
    await tableApi.update(params);
    ElMessage.success('表更新成功');
    updateDialogVisible.value = false;
  } catch (error: any) {
    ElMessage.error(`更新失败: ${error.message}`);
    throw error;
  }
}

// 跳转到数据浏览
async function handleBrowseData(tableName: string) {
  await tableStore.setCurrentTable(tableName);
  router.push('/data');
}
</script>

<template>
  <div class="table-view">
    <!-- 工具栏 -->
    <div class="toolbar">
      <el-button type="primary" @click="createDialogVisible = true">
        <el-icon><Plus /></el-icon>
        创建数据表
      </el-button>
      <el-button @click="handleRefresh">
        <el-icon><Refresh /></el-icon>
        刷新
      </el-button>
    </div>

    <!-- 表列表 -->
    <el-card shadow="never">
      <el-table
        :data="tables.map(name => ({ name }))"
        v-loading="loading"
        stripe
        style="width: 100%"
      >
        <el-table-column prop="name" label="表名" min-width="200">
          <template #default="{ row }">
            <el-link type="primary" @click="handleViewInfo(row.name)">
              {{ row.name }}
            </el-link>
          </template>
        </el-table-column>

        <el-table-column label="操作" width="280" fixed="right">
          <template #default="{ row }">
            <el-button
              size="small"
              @click="handleViewInfo(row.name)"
              :loading="loadingTable === row.name"
            >
              <el-icon><View /></el-icon>
              详情
            </el-button>
            <el-button
              size="small"
              type="primary"
              @click="handleBrowseData(row.name)"
            >
              <el-icon><Document /></el-icon>
              数据
            </el-button>
            <el-button
              size="small"
              @click="handleUpdate(row.name)"
              :loading="loadingTable === row.name"
            >
              <el-icon><Edit /></el-icon>
              编辑
            </el-button>
            <el-button
              size="small"
              type="danger"
              @click="handleDelete(row.name)"
            >
              <el-icon><Delete /></el-icon>
              删除
            </el-button>
          </template>
        </el-table-column>

        <template #empty>
          <el-empty :description="tableStore.error || '暂无数据表'" />
        </template>
      </el-table>
    </el-card>

    <!-- 创建表对话框 -->
    <CreateTableDialog
      v-model:visible="createDialogVisible"
      @create="handleCreate"
    />

    <!-- 更新表对话框 -->
    <UpdateTableDialog
      v-model:visible="updateDialogVisible"
      :table-info="selectedTable"
      @update="handleUpdateSubmit"
    />

    <!-- 表详情抽屉 -->
    <TableInfoDrawer
      v-model:visible="infoDrawerVisible"
      :table-info="selectedTable"
    />
  </div>
</template>

<style scoped>
.table-view {
  height: 100%;
}

.toolbar {
  margin-bottom: 20px;
  display: flex;
  gap: 12px;
}
</style>
