<script setup lang="ts">
import { ref, watch, computed } from 'vue';
import { ElMessage } from 'element-plus';
import { useConnectionStore } from '../../stores/connection';
import type { TableInfo, CreateSecondaryIndexParams, IndexType } from '../../types/tablestore';

const props = defineProps<{
  visible: boolean;
  tableInfo: TableInfo | null;
}>();

const emit = defineEmits<{
  'update:visible': [value: boolean];
  'create': [params: CreateSecondaryIndexParams];
}>();

const connectionStore = useConnectionStore();
const submitting = ref(false);

const indexName = ref('');
const indexType = ref<IndexType>('GLOBAL');
const selectedPrimaryKeys = ref<string[]>([]);
const selectedDefinedColumns = ref<string[]>([]);

// 可用的主键列 (从表信息获取)
const availableColumns = computed(() => {
  if (!props.tableInfo) return [];
  return props.tableInfo.primaryKey.map(pk => pk.name);
});

watch(() => props.visible, (val) => {
  if (val) {
    resetForm();
  }
});

function resetForm() {
  indexName.value = '';
  indexType.value = 'GLOBAL';
  selectedPrimaryKeys.value = [];
  selectedDefinedColumns.value = [];
}

function handleClose() {
  emit('update:visible', false);
}

async function handleSubmit() {
  if (!props.tableInfo) {
    ElMessage.warning('请先选择数据表');
    return;
  }

  if (!indexName.value.trim()) {
    ElMessage.warning('请输入索引名称');
    return;
  }

  if (selectedPrimaryKeys.value.length === 0) {
    ElMessage.warning('请选择至少一个主键列');
    return;
  }

  submitting.value = true;
  try {
    const params: CreateSecondaryIndexParams = {
      connectionId: connectionStore.currentConnectionId,
      tableName: props.tableInfo.tableName,
      indexName: indexName.value,
      indexType: indexType.value,
      primaryKey: selectedPrimaryKeys.value,
      definedColumns: selectedDefinedColumns.value,
    };

    await emit('create', params);
    resetForm();
  } catch {
    // 错误已在父组件处理
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <el-dialog
    :model-value="visible"
    title="创建二级索引"
    width="550px"
    @update:model-value="handleClose"
  >
    <el-form label-width="100px">
      <el-form-item label="数据表">
        <el-input :model-value="tableInfo?.tableName || ''" readonly />
      </el-form-item>

      <el-form-item label="索引名称" required>
        <el-input v-model="indexName" placeholder="输入索引名称" />
      </el-form-item>

      <el-form-item label="索引类型" required>
        <el-radio-group v-model="indexType">
          <el-radio value="GLOBAL">全局二级索引</el-radio>
          <el-radio value="LOCAL">本地二级索引</el-radio>
        </el-radio-group>
        <div class="form-tip">
          全局索引：独立分区，支持任意主键组合查询<br />
          本地索引：与主表同分区，第一个主键必须与主表相同
        </div>
      </el-form-item>

      <el-form-item label="索引主键" required>
        <el-select
          v-model="selectedPrimaryKeys"
          multiple
          placeholder="选择主键列"
          style="width: 100%"
        >
          <el-option
            v-for="col in availableColumns"
            :key="col"
            :label="col"
            :value="col"
          />
        </el-select>
        <div class="form-tip">
          索引主键列的顺序决定了查询效率
        </div>
      </el-form-item>

      <el-form-item label="预定义列">
        <el-input
          v-model="selectedDefinedColumns"
          placeholder="输入预定义列名，逗号分隔（可选）"
        />
        <div class="form-tip">
          预定义列会被同步到索引表中，可直接查询
        </div>
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="handleClose">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        创建
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.form-tip {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-top: 4px;
  line-height: 1.6;
}
</style>
