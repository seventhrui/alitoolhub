<script setup lang="ts">
import { ref, reactive, watch } from 'vue';
import { useConnectionStore } from '../../stores/connection';
import type { TableInfo, UpdateTableParams } from '../../types/tablestore';

const props = defineProps<{
  visible: boolean;
  tableInfo: TableInfo | null;
}>();

const emit = defineEmits<{
  'update:visible': [value: boolean];
  'update': [params: UpdateTableParams];
}>();

const connectionStore = useConnectionStore();
const submitting = ref(false);

const form = reactive({
  timeToLive: -1,
  maxVersions: 1,
  maxTimeDeviation: 86400,
  allowUpdate: true,
  reservedRead: 0,
  reservedWrite: 0,
});

watch(() => props.visible, (val) => {
  if (val && props.tableInfo) {
    form.timeToLive = props.tableInfo.tableOptions.timeToLive ?? -1;
    form.maxVersions = props.tableInfo.tableOptions.maxVersions ?? 1;
    form.maxTimeDeviation = props.tableInfo.tableOptions.maxTimeDeviation ?? 86400;
    form.allowUpdate = props.tableInfo.tableOptions.allowUpdate ?? true;
    form.reservedRead = props.tableInfo.reservedThroughput.read;
    form.reservedWrite = props.tableInfo.reservedThroughput.write;
  }
});

function handleClose() {
  emit('update:visible', false);
}

async function handleSubmit() {
  if (!props.tableInfo) return;

  submitting.value = true;
  try {
    const params: UpdateTableParams = {
      connectionId: connectionStore.currentConnectionId,
      tableName: props.tableInfo.tableName,
      tableOptions: {
        timeToLive: form.timeToLive,
        maxVersions: form.maxVersions,
        maxTimeDeviation: form.maxTimeDeviation,
        allowUpdate: form.allowUpdate,
      },
      reservedThroughput: {
        read: form.reservedRead,
        write: form.reservedWrite,
      },
    };

    await emit('update', params);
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
    :title="`更新表: ${tableInfo?.tableName || ''}`"
    width="550px"
    @update:model-value="handleClose"
  >
    <el-form :model="form" label-width="120px">
      <el-form-item label="数据生命周期">
        <el-input-number v-model="form.timeToLive" :min="-1" :step="86400" />
        <span class="unit">秒（-1 表示永不过期）</span>
      </el-form-item>

      <el-form-item label="最大版本数">
        <el-input-number v-model="form.maxVersions" :min="1" :max="1000" />
      </el-form-item>

      <el-form-item label="最大版本偏差">
        <el-input-number v-model="form.maxTimeDeviation" :min="0" :step="3600" />
        <span class="unit">秒</span>
      </el-form-item>

      <el-form-item label="允许更新">
        <el-switch v-model="form.allowUpdate" />
      </el-form-item>

      <el-divider>预留吞吐量</el-divider>

      <el-form-item label="读吞吐量">
        <el-input-number v-model="form.reservedRead" :min="0" :max="100000" />
        <span class="unit">CU/s</span>
      </el-form-item>

      <el-form-item label="写吞吐量">
        <el-input-number v-model="form.reservedWrite" :min="0" :max="100000" />
        <span class="unit">CU/s</span>
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="handleClose">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        更新
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.unit {
  margin-left: 8px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
