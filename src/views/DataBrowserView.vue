<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useConnectionStore } from '../stores/connection';
import { useTableStore } from '../stores/table';
import { dataApi } from '../api';
import DataRowDialog from '../components/data/DataRowDialog.vue';
import type { DataRow, PrimaryKeyValue, GetRangeResult } from '../types/tablestore';

const connectionStore = useConnectionStore();
const tableStore = useTableStore();

const rows = ref<DataRow[]>([]);
const loading = ref(false);
const nextStartPrimaryKey = ref<PrimaryKeyValue[] | null>(null);
const historyStack = ref<PrimaryKeyValue[][]>([]);
const rowDialogVisible = ref(false);
const rowDialogMode = ref<'create' | 'edit' | 'view'>('create');
const selectedRow = ref<DataRow | null>(null);
const pageSize = ref(20);

const tables = computed(() => tableStore.tables);
const currentTable = computed(() => tableStore.currentTable);
const tableInfo = computed(() => tableStore.currentTableInfo);

onMounted(async () => {
  if (connectionStore.isConnected) {
    if (tables.value.length === 0) {
      await tableStore.fetchTables();
    }
    if (tables.value.length > 0 && !currentTable.value) {
      await tableStore.setCurrentTable(tables.value[0]);
      // setCurrentTable 会触发 watch，不需要再手动调用
      return;
    }
    // 已有表选中时直接加载
    if (currentTable.value && tableInfo.value) {
      loadData();
    }
  }
});

watch(currentTable, (newVal, oldVal) => {
  if (newVal && newVal !== oldVal) {
    historyStack.value = [];
    nextStartPrimaryKey.value = null;
    loadData();
  }
});

// 加载数据
async function loadData(startPk?: PrimaryKeyValue[]) {
  if (!currentTable.value || !tableInfo.value) return;

  loading.value = true;
  try {
    const pkSchema = tableInfo.value.primaryKey;
    
    // 构建起始主键
    let inclusiveStartPrimaryKey: PrimaryKeyValue[];
    if (startPk) {
      inclusiveStartPrimaryKey = startPk;
    } else {
      // 使用 INF_MIN
      inclusiveStartPrimaryKey = pkSchema.map(pk => ({
        name: pk.name,
        type: pk.type,
        value: 'INF_MIN',
      }));
    }

    // 构建结束主键 (INF_MAX)
    const exclusiveEndPrimaryKey: PrimaryKeyValue[] = pkSchema.map(pk => ({
      name: pk.name,
      type: pk.type,
      value: 'INF_MAX',
    }));

    const result: GetRangeResult = await dataApi.getRange({
      connectionId: connectionStore.currentConnectionId,
      tableName: currentTable.value,
      direction: 'FORWARD',
      inclusiveStartPrimaryKey,
      exclusiveEndPrimaryKey,
      limit: pageSize.value,
    });

    rows.value = result.rows;
    nextStartPrimaryKey.value = result.nextStartPrimaryKey;
  } catch (error: any) {
    ElMessage.error(`加载数据失败: ${error.message}`);
  } finally {
    loading.value = false;
  }
}

// 下一页
function handleNextPage() {
  if (nextStartPrimaryKey.value) {
    historyStack.value.push(rows.value[0]?.primaryKey || []);
    loadData(nextStartPrimaryKey.value);
  }
}

// 上一页
function handlePrevPage() {
  if (historyStack.value.length > 0) {
    const prevPk = historyStack.value.pop();
    if (prevPk) {
      loadData(prevPk);
    }
  }
}

// 刷新
function handleRefresh() {
  historyStack.value = [];
  loadData();
}

// 新建行
function handleCreateRow() {
  rowDialogMode.value = 'create';
  selectedRow.value = null;
  rowDialogVisible.value = true;
}

// 编辑行
function handleEditRow(row: DataRow) {
  rowDialogMode.value = 'edit';
  selectedRow.value = row;
  rowDialogVisible.value = true;
}

// 查看行
function handleViewRow(row: DataRow) {
  rowDialogMode.value = 'view';
  selectedRow.value = row;
  rowDialogVisible.value = true;
}

// 删除行
async function handleDeleteRow(row: DataRow) {
  try {
    await ElMessageBox.confirm('确定要删除这行数据吗？', '删除确认', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    });

    await dataApi.deleteRow({
      connectionId: connectionStore.currentConnectionId,
      tableName: currentTable.value,
      primaryKey: row.primaryKey,
    });

    ElMessage.success('删除成功');
    handleRefresh();
  } catch (error: any) {
    if (error !== 'cancel') {
      ElMessage.error(`删除失败: ${error.message}`);
    }
  }
}

// 行保存后刷新
function handleRowSaved() {
  rowDialogVisible.value = false;
  handleRefresh();
}

// 切换表
async function handleTableChange(tableName: string) {
  await tableStore.setCurrentTable(tableName);
}

// 格式化值显示
function formatValue(value: any): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

// 获取所有列名
const allColumns = computed(() => {
  const columns = new Set<string>();
  // 主键列
  tableInfo.value?.primaryKey.forEach(pk => columns.add(pk.name));
  // 属性列
  rows.value.forEach(row => {
    row.attributes.forEach(attr => columns.add(attr.name));
  });
  return Array.from(columns);
});

// 获取行的值
function getRowValue(row: DataRow, columnName: string): string {
  // 先查主键
  const pk = row.primaryKey.find(p => p.name === columnName);
  if (pk) return formatValue(pk.value);
  // 再查属性
  const attr = row.attributes.find(a => a.name === columnName);
  if (attr) return formatValue(attr.value);
  return '-';
}
</script>

<template>
  <div class="data-browser">
    <!-- 工具栏 -->
    <div class="toolbar">
      <el-select
        v-model="tableStore.currentTable"
        placeholder="选择数据表"
        style="width: 200px"
        @change="handleTableChange"
      >
        <el-option
          v-for="table in tables"
          :key="table"
          :label="table"
          :value="table"
        />
      </el-select>

      <el-button type="primary" @click="handleCreateRow" :disabled="!currentTable">
        <el-icon><Plus /></el-icon>
        写入数据
      </el-button>

      <el-button @click="handleRefresh" :disabled="!currentTable">
        <el-icon><Refresh /></el-icon>
        刷新
      </el-button>

      <div class="toolbar-right">
        <el-text type="info">每页</el-text>
        <el-input-number
          v-model="pageSize"
          :min="1"
          :max="100"
          size="small"
          style="width: 100px"
          @change="handleRefresh"
        />
        <el-text type="info">条</el-text>
      </div>
    </div>

    <!-- 数据表格 -->
    <el-card shadow="never" v-loading="loading">
      <el-table
        :data="rows"
        stripe
        border
        style="width: 100%"
        max-height="calc(100vh - 280px)"
      >
        <el-table-column type="index" width="50" fixed="left" />
        
        <el-table-column
          v-for="col in allColumns"
          :key="col"
          :prop="col"
          :label="col"
          min-width="150"
          show-overflow-tooltip
        >
          <template #header>
            <div class="column-header">
              <span>{{ col }}</span>
              <el-tag
                v-if="tableInfo?.primaryKey.some(pk => pk.name === col)"
                size="small"
                type="warning"
              >
                PK
              </el-tag>
            </div>
          </template>
          <template #default="{ row }">
            {{ getRowValue(row, col) }}
          </template>
        </el-table-column>

        <el-table-column label="操作" width="200" fixed="right">
          <template #default="{ row }">
            <el-button size="small" @click="handleViewRow(row)">
              <el-icon><View /></el-icon>
            </el-button>
            <el-button size="small" type="primary" @click="handleEditRow(row)">
              <el-icon><Edit /></el-icon>
            </el-button>
            <el-button size="small" type="danger" @click="handleDeleteRow(row)">
              <el-icon><Delete /></el-icon>
            </el-button>
          </template>
        </el-table-column>

        <template #empty>
          <el-empty :description="currentTable ? '暂无数据' : '请先选择数据表'" />
        </template>
      </el-table>

      <!-- 分页 -->
      <div class="pagination">
        <el-button
          size="small"
          :disabled="historyStack.length === 0"
          @click="handlePrevPage"
        >
          <el-icon><ArrowLeft /></el-icon>
          上一页
        </el-button>
        <el-button
          size="small"
          :disabled="!nextStartPrimaryKey"
          @click="handleNextPage"
        >
          下一页
          <el-icon><ArrowRight /></el-icon>
        </el-button>
      </div>
    </el-card>

    <!-- 行数据对话框 -->
    <DataRowDialog
      v-model:visible="rowDialogVisible"
      :mode="rowDialogMode"
      :table-info="tableInfo"
      :row="selectedRow"
      @saved="handleRowSaved"
    />
  </div>
</template>

<style scoped>
.data-browser {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
}

.toolbar-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
}

.column-header {
  display: flex;
  align-items: center;
  gap: 4px;
}

.pagination {
  display: flex;
  justify-content: center;
  gap: 12px;
  margin-top: 16px;
}
</style>
