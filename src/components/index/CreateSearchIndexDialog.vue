<script setup lang="ts">
import { ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { useConnectionStore } from '../../stores/connection';
import type { CreateSearchIndexParams, SearchFieldSchema, SearchFieldType } from '../../types/tablestore';

const props = defineProps<{
  visible: boolean;
  tableName: string;
}>();

const emit = defineEmits<{
  'update:visible': [value: boolean];
  'create': [params: CreateSearchIndexParams];
}>();

const connectionStore = useConnectionStore();
const submitting = ref(false);

const indexName = ref('');
const fields = ref<SearchFieldSchema[]>([
  { fieldName: '', fieldType: 'KEYWORD', index: true, enableSortAndAgg: true },
]);

const fieldTypeOptions: { label: string; value: SearchFieldType }[] = [
  { label: 'Keyword', value: 'KEYWORD' },
  { label: 'Text', value: 'TEXT' },
  { label: 'Long', value: 'LONG' },
  { label: 'Double', value: 'DOUBLE' },
  { label: 'Boolean', value: 'BOOLEAN' },
  { label: 'Date', value: 'DATE' },
  { label: 'GeoPoint', value: 'GEO_POINT' },
];

watch(() => props.visible, (val) => {
  if (val) {
    resetForm();
  }
});

function resetForm() {
  indexName.value = '';
  fields.value = [
    { fieldName: '', fieldType: 'KEYWORD', index: true, enableSortAndAgg: true },
  ];
}

function handleClose() {
  emit('update:visible', false);
}

function addField() {
  fields.value.push({
    fieldName: '',
    fieldType: 'KEYWORD',
    index: true,
    enableSortAndAgg: true,
  });
}

function removeField(index: number) {
  if (fields.value.length <= 1) {
    ElMessage.warning('至少需要一个字段');
    return;
  }
  fields.value.splice(index, 1);
}

async function handleSubmit() {
  if (!props.tableName) {
    ElMessage.warning('请先选择数据表');
    return;
  }

  if (!indexName.value.trim()) {
    ElMessage.warning('请输入索引名称');
    return;
  }

  for (let i = 0; i < fields.value.length; i++) {
    if (!fields.value[i].fieldName.trim()) {
      ElMessage.warning(`请输入第 ${i + 1} 个字段的名称`);
      return;
    }
  }

  submitting.value = true;
  try {
    const params: CreateSearchIndexParams = {
      connectionId: connectionStore.currentConnectionId,
      tableName: props.tableName,
      indexName: indexName.value,
      fieldSchemas: fields.value,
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
    title="创建多元索引"
    width="700px"
    @update:model-value="handleClose"
  >
    <el-form label-width="100px">
      <el-form-item label="数据表">
        <el-input :model-value="tableName" readonly />
      </el-form-item>

      <el-form-item label="索引名称" required>
        <el-input v-model="indexName" placeholder="输入索引名称" />
      </el-form-item>

      <el-form-item label="字段配置" required>
        <div class="fields-container">
          <div v-for="(field, index) in fields" :key="index" class="field-row">
            <el-input
              v-model="field.fieldName"
              placeholder="字段名"
              class="field-name"
            />
            <el-select v-model="field.fieldType" class="field-type">
              <el-option
                v-for="opt in fieldTypeOptions"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
            <el-checkbox v-model="field.index">索引</el-checkbox>
            <el-checkbox v-model="field.enableSortAndAgg">排序</el-checkbox>
            <el-button
              type="danger"
              circle
              size="small"
              @click="removeField(index)"
            >
              <el-icon><Minus /></el-icon>
            </el-button>
          </div>

          <el-button type="primary" plain size="small" @click="addField">
            <el-icon><Plus /></el-icon>
            添加字段
          </el-button>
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
.fields-container {
  width: 100%;
}

.field-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.field-name {
  flex: 2;
}

.field-type {
  width: 120px;
}
</style>
