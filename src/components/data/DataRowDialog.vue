<script setup lang="ts">
import { ref, watch, computed } from 'vue';
import { ElMessage } from 'element-plus';
import { useConnectionStore } from '../../stores/connection';
import { dataApi } from '../../api';
import type { TableInfo, DataRow, PrimaryKeyValue, AttributeColumn, AttributeType } from '../../types/tablestore';

const props = defineProps<{
  visible: boolean;
  mode: 'create' | 'edit' | 'view';
  tableInfo: TableInfo | null;
  row: DataRow | null;
}>();

const emit = defineEmits<{
  'update:visible': [value: boolean];
  'saved': [];
}>();

const connectionStore = useConnectionStore();
const submitting = ref(false);

// 主键值
const primaryKeys = ref<{ name: string; type: string; value: string; readonly: boolean }[]>([]);
// 属性列
const attributes = ref<{ name: string; type: AttributeType; value: string }[]>([]);

const isReadonly = computed(() => props.mode === 'view');
const dialogTitle = computed(() => {
  const map = { create: '写入数据', edit: '编辑数据', view: '查看数据' };
  return map[props.mode];
});

const typeOptions: { label: string; value: AttributeType }[] = [
  { label: 'String', value: 'STRING' },
  { label: 'Integer', value: 'INTEGER' },
  { label: 'Double', value: 'DOUBLE' },
  { label: 'Boolean', value: 'BOOLEAN' },
  { label: 'Binary', value: 'BINARY' },
];

watch(() => props.visible, (val) => {
  if (val) {
    initForm();
  }
});

function initForm() {
  if (!props.tableInfo) return;

  // 初始化主键
  primaryKeys.value = props.tableInfo.primaryKey.map(pk => {
    const existingValue = props.row?.primaryKey.find(p => p.name === pk.name);
    return {
      name: pk.name,
      type: pk.type,
      value: existingValue ? String(existingValue.value ?? '') : '',
      readonly: props.mode !== 'create' || pk.option === 'AUTO_INCREMENT',
    };
  });

  // 初始化属性列
  if (props.row && (props.mode === 'edit' || props.mode === 'view')) {
    attributes.value = props.row.attributes.map(attr => ({
      name: attr.name,
      type: attr.type,
      value: String(attr.value ?? ''),
    }));
  } else {
    attributes.value = [{ name: '', type: 'STRING', value: '' }];
  }
}

function handleClose() {
  emit('update:visible', false);
}

function addAttribute() {
  attributes.value.push({ name: '', type: 'STRING', value: '' });
}

function removeAttribute(index: number) {
  attributes.value.splice(index, 1);
}

// 转换值
function convertValue(value: string, type: string): string | number | boolean | null {
  if (value === '' || value === null) return null;
  switch (type) {
    case 'INTEGER':
      return value;
    case 'DOUBLE':
      return parseFloat(value);
    case 'BOOLEAN':
      return value.toLowerCase() === 'true';
    default:
      return value;
  }
}

async function handleSubmit() {
  if (!props.tableInfo) return;

  // 验证主键
  for (const pk of primaryKeys.value) {
    if (!pk.readonly && !pk.value.trim()) {
      ElMessage.warning(`请输入主键 ${pk.name} 的值`);
      return;
    }
  }

  submitting.value = true;
  try {
    const pkValues: PrimaryKeyValue[] = primaryKeys.value.map(pk => ({
      name: pk.name,
      type: pk.type as any,
      value: pk.readonly && pk.value === '' ? null : String(convertValue(pk.value, pk.type) ?? ''),
    }));

    if (props.mode === 'create') {
      // 写入新行
      const attrColumns: AttributeColumn[] = attributes.value
        .filter(attr => attr.name.trim())
        .map(attr => ({
          name: attr.name,
          type: attr.type,
          value: convertValue(attr.value, attr.type),
        }));

      await dataApi.putRow({
        connectionId: connectionStore.currentConnectionId,
        tableName: props.tableInfo.tableName,
        primaryKey: pkValues,
        attributeColumns: attrColumns,
      });

      ElMessage.success('写入成功');
    } else if (props.mode === 'edit') {
      // 更新行
      const putColumns: AttributeColumn[] = attributes.value
        .filter(attr => attr.name.trim())
        .map(attr => ({
          name: attr.name,
          type: attr.type,
          value: convertValue(attr.value, attr.type),
        }));

      await dataApi.updateRow({
        connectionId: connectionStore.currentConnectionId,
        tableName: props.tableInfo.tableName,
        primaryKey: pkValues,
        putColumns,
      });

      ElMessage.success('更新成功');
    }

    emit('saved');
  } catch (error: any) {
    ElMessage.error(`操作失败: ${error.message}`);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <el-dialog
    :model-value="visible"
    :title="dialogTitle"
    width="700px"
    @update:model-value="handleClose"
  >
    <template v-if="tableInfo">
      <!-- 主键 -->
      <el-divider content-position="left">主键</el-divider>
      <div class="pk-section">
        <div v-for="(pk, index) in primaryKeys" :key="index" class="field-row">
          <el-input :model-value="pk.name" readonly class="field-name">
            <template #prefix>
              <el-tag size="small" type="warning">PK</el-tag>
            </template>
          </el-input>
          <el-tag class="field-type">{{ pk.type }}</el-tag>
          <el-input
            v-model="pk.value"
            :readonly="pk.readonly || isReadonly"
            :placeholder="pk.readonly && mode === 'create' ? '自增' : '输入值'"
            class="field-value"
          />
        </div>
      </div>

      <!-- 属性列 -->
      <el-divider content-position="left">属性列</el-divider>
      <div class="attr-section">
        <div v-for="(attr, index) in attributes" :key="index" class="field-row">
          <el-input
            v-model="attr.name"
            :readonly="isReadonly"
            placeholder="列名"
            class="field-name"
          />
          <el-select
            v-model="attr.type"
            :disabled="isReadonly"
            class="field-type-select"
          >
            <el-option
              v-for="opt in typeOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
          <el-input
            v-model="attr.value"
            :readonly="isReadonly"
            placeholder="值"
            class="field-value"
          />
          <el-button
            v-if="!isReadonly"
            type="danger"
            circle
            size="small"
            @click="removeAttribute(index)"
          >
            <el-icon><Minus /></el-icon>
          </el-button>
        </div>

        <el-button
          v-if="!isReadonly"
          type="primary"
          plain
          size="small"
          @click="addAttribute"
        >
          <el-icon><Plus /></el-icon>
          添加属性列
        </el-button>
      </div>
    </template>

    <template #footer>
      <el-button @click="handleClose">{{ isReadonly ? '关闭' : '取消' }}</el-button>
      <el-button
        v-if="!isReadonly"
        type="primary"
        :loading="submitting"
        @click="handleSubmit"
      >
        {{ mode === 'create' ? '写入' : '保存' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.pk-section,
.attr-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.field-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.field-name {
  flex: 2;
}

.field-type {
  min-width: 70px;
  text-align: center;
}

.field-type-select {
  width: 110px;
}

.field-value {
  flex: 3;
}
</style>
