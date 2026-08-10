<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useConnectionStore } from '../stores/connection';
import { useTableStore } from '../stores/table';
import { searchIndexApi } from '../api';
import CreateSearchIndexDialog from '../components/index/CreateSearchIndexDialog.vue';
import type { SearchIndexInfo, CreateSearchIndexParams, DataRow } from '../types/tablestore';

const connectionStore = useConnectionStore();
const tableStore = useTableStore();

const indexes = ref<SearchIndexInfo[]>([]);
const loading = ref(false);
const createDialogVisible = ref(false);
const queryDialogVisible = ref(false);
const detailDrawerVisible = ref(false);
const selectedIndex = ref<SearchIndexInfo | null>(null);
const queryResult = ref<DataRow[]>([]);
const queryTotalCount = ref(0);
const queryLoading = ref(false);

// 查询表单
const queryForm = ref({
  queryType: 'MATCH_ALL',
  fieldName: '',
  text: '',
  limit: 10,
});

const tables = computed(() => tableStore.tables);
const currentTable = computed(() => tableStore.currentTable);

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
    indexes.value = await searchIndexApi.list(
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

async function handleCreate(params: CreateSearchIndexParams) {
  try {
    await searchIndexApi.create(params);
    ElMessage.success('索引创建成功');
    createDialogVisible.value = false;
    await loadIndexes();
  } catch (error: any) {
    ElMessage.error(`创建失败: ${error.message}`);
    throw error;
  }
}

async function handleDelete(index: SearchIndexInfo) {
  try {
    await ElMessageBox.confirm(
      `确定要删除索引 "${index.indexName}" 吗？`,
      '删除确认',
      { type: 'warning' }
    );

    await searchIndexApi.delete(
      connectionStore.currentConnectionId,
      index.tableName,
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

async function handleViewDetail(index: SearchIndexInfo) {
  try {
    const detail = await searchIndexApi.describe(
      connectionStore.currentConnectionId,
      index.tableName,
      index.indexName
    );
    selectedIndex.value = detail;
    detailDrawerVisible.value = true;
  } catch (error: any) {
    ElMessage.error(`获取详情失败: ${error.message}`);
  }
}

function handleQuery(index: SearchIndexInfo) {
  selectedIndex.value = index;
  queryResult.value = [];
  queryTotalCount.value = 0;
  queryDialogVisible.value = true;
}

async function executeQuery() {
  if (!selectedIndex.value) return;

  queryLoading.value = true;
  try {
    let query: Record<string, unknown> = { type: 'MATCH_ALL' };

    if (queryForm.value.queryType === 'MATCH' && queryForm.value.fieldName && queryForm.value.text) {
      query = {
        type: 'MATCH',
        fieldName: queryForm.value.fieldName,
        text: queryForm.value.text,
      };
    } else if (queryForm.value.queryType === 'TERM' && queryForm.value.fieldName && queryForm.value.text) {
      query = {
        type: 'TERM',
        fieldName: queryForm.value.fieldName,
        value: queryForm.value.text,
      };
    }

    const result = await searchIndexApi.search({
      connectionId: connectionStore.currentConnectionId,
      tableName: selectedIndex.value.tableName,
      indexName: selectedIndex.value.indexName,
      query,
      limit: queryForm.value.limit,
    });

    queryResult.value = result.rows;
    queryTotalCount.value = result.totalCount;
  } catch (error: any) {
    ElMessage.error(`查询失败: ${error.message}`);
  } finally {
    queryLoading.value = false;
  }
}

function formatValue(value: any): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}
</script>

<template>
  <div class="search-index-view">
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
        创建多元索引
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
        <el-table-column prop="tableName" label="数据表" min-width="150" />
        <el-table-column label="操作" width="250">
          <template #default="{ row }">
            <el-button size="small" @click="handleViewDetail(row)">
              <el-icon><View /></el-icon>
              详情
            </el-button>
            <el-button size="small" type="primary" @click="handleQuery(row)">
              <el-icon><Search /></el-icon>
              查询
            </el-button>
            <el-button size="small" type="danger" @click="handleDelete(row)">
              <el-icon><Delete /></el-icon>
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <el-empty :description="currentTable ? '暂无多元索引' : '请先选择数据表'" />
        </template>
      </el-table>
    </el-card>

    <!-- 创建索引对话框 -->
    <CreateSearchIndexDialog
      v-model:visible="createDialogVisible"
      :table-name="currentTable"
      @create="handleCreate"
    />

    <!-- 索引详情抽屉 -->
    <el-drawer
      v-model="detailDrawerVisible"
      :title="`索引详情: ${selectedIndex?.indexName || ''}`"
      size="500px"
    >
      <template v-if="selectedIndex?.fieldSchemas">
        <el-descriptions title="字段配置" :column="1" border>
          <el-descriptions-item
            v-for="field in selectedIndex.fieldSchemas"
            :key="field.fieldName"
            :label="field.fieldName"
          >
            <el-tag size="small">{{ field.fieldType }}</el-tag>
            <el-tag v-if="field.index" size="small" type="success" class="ml-8">索引</el-tag>
            <el-tag v-if="field.enableSortAndAgg" size="small" type="info" class="ml-8">排序聚合</el-tag>
          </el-descriptions-item>
        </el-descriptions>
      </template>
    </el-drawer>

    <!-- 查询对话框 -->
    <el-dialog
      v-model="queryDialogVisible"
      :title="`查询索引: ${selectedIndex?.indexName || ''}`"
      width="800px"
    >
      <el-form :inline="true" :model="queryForm">
        <el-form-item label="查询类型">
          <el-select v-model="queryForm.queryType" style="width: 150px">
            <el-option label="MatchAll" value="MATCH_ALL" />
            <el-option label="Match" value="MATCH" />
            <el-option label="Term" value="TERM" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="queryForm.queryType !== 'MATCH_ALL'" label="字段">
          <el-input v-model="queryForm.fieldName" placeholder="字段名" style="width: 120px" />
        </el-form-item>
        <el-form-item v-if="queryForm.queryType !== 'MATCH_ALL'" label="值">
          <el-input v-model="queryForm.text" placeholder="查询值" style="width: 150px" />
        </el-form-item>
        <el-form-item label="Limit">
          <el-input-number v-model="queryForm.limit" :min="1" :max="100" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="executeQuery" :loading="queryLoading">
            <el-icon><Search /></el-icon>
            查询
          </el-button>
        </el-form-item>
      </el-form>

      <el-divider />

      <div v-if="queryResult.length > 0">
        <el-text type="info">共 {{ queryTotalCount }} 条结果，显示 {{ queryResult.length }} 条</el-text>
        <el-table :data="queryResult" stripe border max-height="400px" class="mt-12">
          <el-table-column type="index" width="50" />
          <el-table-column label="数据" min-width="600">
            <template #default="{ row }">
              <div class="row-data">
                <div v-for="pk in row.primaryKey" :key="pk.name" class="data-item">
                  <el-tag size="small" type="warning">{{ pk.name }}</el-tag>
                  <span>{{ formatValue(pk.value) }}</span>
                </div>
                <div v-for="attr in row.attributes" :key="attr.name" class="data-item">
                  <el-tag size="small">{{ attr.name }}</el-tag>
                  <span>{{ formatValue(attr.value) }}</span>
                </div>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </div>
      <el-empty v-else description="暂无查询结果" />
    </el-dialog>
  </div>
</template>

<style scoped>
.search-index-view {
  height: 100%;
}

.toolbar {
  display: flex;
  gap: 12px;
  margin-bottom: 16px;
}

.ml-8 {
  margin-left: 8px;
}

.mt-12 {
  margin-top: 12px;
}

.row-data {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.data-item {
  display: flex;
  align-items: center;
  gap: 4px;
}
</style>
