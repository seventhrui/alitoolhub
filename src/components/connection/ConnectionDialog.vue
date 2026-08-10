<script setup lang="ts">
import { ref, watch, reactive } from 'vue';
import { ElMessage } from 'element-plus';
import type { FormInstance, FormRules } from 'element-plus';
import type { ConnectionConfig } from '../../types/tablestore';
import { v4 as uuidv4 } from 'uuid';

const props = defineProps<{
  visible: boolean;
  connection: ConnectionConfig | null;
}>();

const emit = defineEmits<{
  'update:visible': [value: boolean];
  'save': [config: ConnectionConfig];
}>();

const formRef = ref<FormInstance>();
const testing = ref(false);

const form = reactive({
  name: '',
  endpoint: '',
  instanceName: '',
  accessKeyId: '',
  accessKeySecret: '',
});

const rules: FormRules = {
  name: [{ required: true, message: '请输入连接名称', trigger: 'blur' }],
  endpoint: [
    { required: true, message: '请输入 Endpoint', trigger: 'blur' },
    { pattern: /^https?:\/\//, message: 'Endpoint 应以 http:// 或 https:// 开头', trigger: 'blur' },
  ],
  instanceName: [{ required: true, message: '请输入实例名称', trigger: 'blur' }],
  accessKeyId: [{ required: true, message: '请输入 AccessKey ID', trigger: 'blur' }],
  accessKeySecret: [{ required: true, message: '请输入 AccessKey Secret', trigger: 'blur' }],
};

// 监听对话框打开
watch(() => props.visible, (val) => {
  if (val && props.connection) {
    form.name = props.connection.name;
    form.endpoint = props.connection.endpoint;
    form.instanceName = props.connection.instanceName;
    form.accessKeyId = props.connection.accessKeyId;
    form.accessKeySecret = props.connection.accessKeySecret;
  } else if (val) {
    resetForm();
  }
});

function resetForm() {
  form.name = '';
  form.endpoint = '';
  form.instanceName = '';
  form.accessKeyId = '';
  form.accessKeySecret = '';
  formRef.value?.clearValidate();
}

function handleClose() {
  emit('update:visible', false);
}

async function handleSubmit() {
  if (!formRef.value) return;
  
  await formRef.value.validate((valid) => {
    if (valid) {
      const config: ConnectionConfig = {
        id: props.connection?.id || uuidv4(),
        name: form.name,
        endpoint: form.endpoint,
        instanceName: form.instanceName,
        accessKeyId: form.accessKeyId,
        accessKeySecret: form.accessKeySecret,
      };
      emit('save', config);
    }
  });
}

// 测试连接
async function handleTest() {
  if (!formRef.value) return;
  
  await formRef.value.validate(async (valid) => {
    if (!valid) return;
    
    testing.value = true;
    try {
      const { connectionApi } = await import('../../api');
      await connectionApi.test({
        name: form.name,
        endpoint: form.endpoint,
        instanceName: form.instanceName,
        accessKeyId: form.accessKeyId,
        accessKeySecret: form.accessKeySecret,
      });
      ElMessage.success('连接测试成功！');
    } catch (error: any) {
      const msg = error?.message || String(error);
      ElMessage.error(`测试失败: ${msg}`);
    } finally {
      testing.value = false;
    }
  });
}
</script>

<template>
  <el-dialog
    :model-value="visible"
    :title="connection ? '编辑连接' : '新建连接'"
    width="520px"
    @update:model-value="handleClose"
    @close="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="120px"
      label-position="right"
    >
      <el-form-item label="连接名称" prop="name">
        <el-input v-model="form.name" placeholder="例如：生产环境" />
      </el-form-item>

      <el-form-item label="Endpoint" prop="endpoint">
        <el-input
          v-model="form.endpoint"
          placeholder="https://instance.cn-hangzhou.ots.aliyuncs.com"
        />
        <div class="form-tip">
          在 Tablestore 控制台 > 实例详情中获取
        </div>
      </el-form-item>

      <el-form-item label="实例名称" prop="instanceName">
        <el-input v-model="form.instanceName" placeholder="your-instance-name" />
      </el-form-item>

      <el-form-item label="AccessKey ID" prop="accessKeyId">
        <el-input v-model="form.accessKeyId" placeholder="LTAI..." />
      </el-form-item>

      <el-form-item label="AccessKey Secret" prop="accessKeySecret">
        <el-input
          v-model="form.accessKeySecret"
          type="password"
          show-password
          placeholder="输入 AccessKey Secret"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <div class="dialog-footer">
        <el-button :loading="testing" @click="handleTest">
          <el-icon><VideoPlay /></el-icon>
          测试连接
        </el-button>
        <div>
          <el-button @click="handleClose">取消</el-button>
          <el-button type="primary" @click="handleSubmit">保存</el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.form-tip {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-top: 4px;
}

.dialog-footer {
  display: flex;
  justify-content: space-between;
  width: 100%;
}
</style>
