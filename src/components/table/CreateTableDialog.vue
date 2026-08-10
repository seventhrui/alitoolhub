<script setup lang="ts">
import { ref, reactive } from 'vue';
import { ElMessage } from 'element-plus';
import { useConnectionStore } from '../../stores/connection';
import type { CreateTableParams, PrimaryKeySchema, PrimaryKeyType } from '../../types/tablestore';

defineProps<{
  visible: boolean;
}>();

const emit = defineEmits<{
  'update:visible': [value: boolean];
  'create': [params: CreateTableParams];
}>();

const connectionStore = useConnectionStore();
const submitting = ref(false);

const form = reactive({
  tableName: '',
  timeToLive: -1,
  maxVersions: 1,
  allowUpdate: true,
  reservedRead: 0,
  reservedWrite: 0,
});

const primaryKeys = ref<PrimaryKeySchema[]>([
  { name: '', type: 'STRING', option: 'NONE' },
]);

const pkTypeOptions: { label: string; value: PrimaryKeyType }[] = [
  { label: 'String', value: 'STRING' },
  { label: 'Integer', value: 'INTEGER' },
  { label: 'Binary', value: 'BINARY' },
];

function handleClose() {
  emit('update:visible', false);
  resetForm();
}

function resetForm() {
  form.tableName = '';
  form.timeToLive = -1;
  form.maxVersions = 1;
  form.allowUpdate = true;
  form.reservedRead = 0;
  form.reservedWrite = 0;
  primaryKeys.value = [{ name: '', type: 'STRING', option: 'NONE' }];
}

function addPrimaryKey() {
  if (primaryKeys.value.length >= 4) {
    ElMessage.warning('最多支持 4 个主键列');
    return;
  }
  primaryKeys.value.push({ name: '', type: 'STRING', option: 'NONE' });
}

function removePrimaryKey(index: number) {
  if (primaryKeys.value.length <= 1) {
    ElMessage.warning('至少需要 1 个主键列');
    return;
  }
  primaryKeys.value.splice(index, 1);
}

async function handleSubmit() {
  // 验证
  if (!form.tableName.trim()) {
    ElMessage.warning('请输入表名');
    return;
  }

  for (let i = 0; i < primaryKeys.value.length; i++) {
    if (!primaryKeys.value[i].name.trim()) {
      ElMessage.warning(`请输入第 ${i + 1} 个主键列的名称`);
      return;
    }
  }

  // 检查主键名称重复
  const names = primaryKeys.value.map(pk => pk.name);
  if (new Set(names).size !== names.length) {
    ElMessage.warning('主键列名称不能重复');
    return;
  }

  submitting.value = true;
  try {
    const params: CreateTableParams = {
      connectionId: connectionStore.currentConnectionId,
      tableMeta: {
        tableName: form.tableName,
        primaryKey: primaryKeys.value,
      },
      tableOptions: {
        timeToLive: form.timeToLive,
        maxVersions: form.maxVersions,
        allowUpdate: form.allowUpdate,
      },
      reservedThroughput: {
        read: form.reservedRead,
        write: form.reservedWrite,
      },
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
    title="创建数据表"
    width="650px"
    @update:model-value="handleClose"
  >
    <el-form :model="form" label-width="120px">
      <el-form-item label="表名" required>
        <el-input
          v-model="form.tableName"
          placeholder="输入表名（3-16个字符，字母开头）"
          maxlength="16"
          show-word-limit
        />
      </el-form-item>

      <!-- 主键配置 -->
      <el-form-item label="主键列" required>
        <div class="pk-list">
          <div v-for="(pk, index) in primaryKeys" :key="index" class="pk-row">
            <el-input
              v-model="pk.name"
              placeholder="列名"
              class="pk-name"
            />
            <el-select v-model="pk.type" class="pk-type">
              <el-option
                v-for="opt in pkTypeOptions"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
            <el-select v-model="pk.option" class="pk-option">
              <el-option label="普通" value="NONE" />
              <el-option
                label="自增"
                value="AUTO_INCREMENT"
                :disabled="pk.type !== 'INTEGER' || index !== primaryKeys.length - 1"
              />
            </el-select>
            <el-button
              type="danger"
              circle
              size="small"
              @click="removePrimaryKey(index)"
              :disabled="primaryKeys.length <= 1"
            >
              <el-icon><Minus /></el-icon>
            </el-button>
          </div>
          <el-button type="primary" plain size="small" @click="addPrimaryKey">
            <el-icon><Plus /></el-icon>
            添加主键列
          </el-button>
          <div class="pk-tip">
            提示：自增列仅支持 Integer 类型，且必须是最后一个主键列
          </div>
        </div>
      </el-form-item>

      <el-divider>表选项</el-divider>

      <el-form-item label="数据生命周期">
        <el-input-number v-model="form.timeToLive" :min="-1" :step="86400" />
        <span class="unit">秒（-1 表示永不过期）</span>
      </el-form-item>

      <el-form-item label="最大版本数">
        <el-input-number v-model="form.maxVersions" :min="1" :max="1000" />
      </el-form-item>

      <el-form-item label="允许更新">
        <el-switch v-model="form.allowUpdate" />
      </el-form-item>

      <el-divider>预留吞吐量</el-divider>

      <el-form-item label="读吞吐量">
        <el-input-number v-model="form.reservedRead" :min="0" :max="100000" />
        <span class="unit">CU/s（0 表示按量计费）</span>
      </el-form-item>

      <el-form-item label="写吞吐量">
        <el-input-number v-model="form.reservedWrite" :min="0" :max="100000" />
        <span class="unit">CU/s（0 表示按量计费）</span>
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
.pk-list {
  width: 100%;
}

.pk-row {
  display: flex;
  gap: 8px;
  margin-bottom: 8px;
  align-items: center;
}

.pk-name {
  flex: 2;
}

.pk-type {
  flex: 1;
}

.pk-option {
  flex: 1;
}

.pk-tip {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-top: 8px;
}

.unit {
  margin-left: 8px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
