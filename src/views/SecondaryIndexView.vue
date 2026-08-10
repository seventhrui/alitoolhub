<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useConnectionStore } from '../stores/connection';
import { useTableStore } from '../stores/table';
import { secondaryIndexApi } from '../api';
import CreateSecondaryIndexDialog from '../components/index/CreateSecondaryIndexDialog.vue';
import type { SecondaryIndexInfo, CreateSecondaryIndexParams } from '../types/tablestore';

const connectionStore = useConnectionStore();
const tableStore = useTableStore();

const indexes = ref<SecondaryIndexInfo[]>([]);
const loading = ref(false);
const createDialogVisible = ref(false);

const tables = computed(() => tableStore.tables);
const currentTable = computed(() => tableStore.currentTable);
const tableInfo = computed(() => tableStore.currentTableInfo);

onMounted(async () => {
  if (connectionStore.isConnected) {
    await tableStore.fetchTables();
    if (tables.value.length > 0 && !currentTable.value) {
      await tableStore.setCurrentTable(tables.value[0]);
    }
  }
});

watch(currentTable, () => {
  if (currentTable.value) {
    loadIndexes();
  }
});

async function loadIndexes() {
  if (!currentTable.value) return;

  loading.value = true;
  try {
    indexes.value = await secondaryIndexApi.list(
      connectionStore.currentConnectionId,
      currentTable.value
    );
  } catch (error: any) {
    ElMessage.error(`加载索引失败: ${error.message}`);
  } finally {
    loading.value = false;
  }
}

async function handleTableChange(tableName: string) {
  await tableStore.setCurrentTable(tableName);
}

async function handleCreate(params: CreateSecondaryIndexParams) {
  try {
    await secondaryIndexApi.create(params);
    ElMessage.success('二级索引创建成功');
    createDialogVisible.value = false;
    await loadIndexes();
  } catch (error: any) {
    ElMessage.error(`创建失败: ${error.message}`);
    throw error;
  }
}

async function handleDelete(index: SecondaryIndexInfo) {
  try {
    await ElMessageBox.confirm(
      `确定要删除二级索引 "${index.indexName}" 吗？`,
      '删除确认',
      { type: 'warning' }
    );

    await secondaryIndexApi.delete(
      connectionStore.currentConnectionId,
      index.indexName.includes('_') ? index.indexName.split('_')[0] : currentTable.value,
      index.indexName
    );
    ElMessage.success('索引已删除');
    await loadIndexes();
  } catch (error: any) {
    if (error !== 'cancel') {
      ElMessage.error(`删除失败: ${error.message}`);
    }
  }
}
</script>

<template>
  <div class="secondary-index-view">
    <!-- 工具栏 -->
    <div class="toolbar">
      <el-select
        v-model="tableStore.currentTable"
        placeholder="选择数据表"
        style="width: 200px"
        @change="handleTableChange"
      >
        <el-option v-for="table in tables" :key="table" :label="table" :value="table" />
      </el-select>

      <el-button type="primary" @click="createDialogVisible = true" :disabled="!currentTable">
        <el-icon><Plus /></el-icon>
        创建二级索引
      </el-button>

      <el-button @click="loadIndexes" :disabled="!currentTable">
        <el-icon><Refresh /></el-icon>
        刷新
      </el-button>
    </div>

    <!-- 索引列表 -->
    <el-card shadow="never" v-loading="loading">
      <el-table :data="indexes" stripe>
        <el-table-column prop="indexName" label="索引名称" min-width="200" />
        <el-table-column prop="indexType" label="类型" width="120">
          <template #default="{ row }">
            <el-tag :type="row.indexType === 'GLOBAL' ? 'success' : 'warning'" size="small">
              {{ row.indexType === 'GLOBAL' ? '全局索引' : '本地索引' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="主键列" min-width="200">
          <template #default="{ row }">
            <el-tag v-for="pk in row.primaryKey" :key="pk" size="small" class="mr-4">
              {{ pk }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="预定义列" min-width="200">
          <template #default="{ row }">
            <template v-if="row.definedColumns && row.definedColumns.length > 0">
              <el-tag v-for="col in row.definedColumns" :key="col" size="small" type="info" class="mr-4">
                {{ col }}
              </el-tag>
            </template>
            <span v-else class="text-muted">-</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="120">
          <template #default="{ row }">
            <el-button size="small" type="danger" @click="handleDelete(row)">
              <el-icon><Delete /></el-icon>
              删除
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <el-empty :description="currentTable ? '暂无二级索引' : '请先选择数据表'" />
        </template>
      </el-table>
    </el-card>

    <!-- 创建索引对话框 -->
    <CreateSecondaryIndexDialog
      v-model:visible="createDialogVisible"
      :table-info="tableInfo"
      @create="handleCreate"
    />
  </div>
</template>

<style scoped>
.secondary-index-view {
  height: 100%;
}

.toolbar {
  display: flex;
  gap: 12px;
  margin-bottom: 16px;
}

.mr-4 {
  margin-right: 4px;
}

.text-muted {
  color: var(--el-text-color-placeholder);
}
</style>
