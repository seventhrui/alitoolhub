<script setup lang="ts">
import { ref, watch, reactive } from 'vue';
import { ElMessage } from 'element-plus';
import type { FormInstance, FormRules } from 'element-plus';
import type { OssConnectionConfig } from '../../types/oss';
import { v4 as uuidv4 } from 'uuid';

const props = defineProps<{
  visible: boolean;
  connection: OssConnectionConfig | null;
}>();

const emit = defineEmits<{
  'update:visible': [value: boolean];
  'save': [config: OssConnectionConfig];
}>();

const formRef = ref<FormInstance>();
const testing = ref(false);

const form = reactive({
  name: '',
  region: '',
  endpoint: '',
  accessKeyId: '',
  accessKeySecret: '',
  roleArn: '',
  roleSessionName: '',
  durationSeconds: 3600,
  bucket: '',
});

const rules: FormRules = {
  name: [{ required: true, message: '请输入连接名称', trigger: 'blur' }],
  accessKeyId: [{ required: true, message: '请输入主账号 AccessKey ID', trigger: 'blur' }],
  accessKeySecret: [{ required: true, message: '请输入主账号 AccessKey Secret', trigger: 'blur' }],
  roleArn: [{ required: true, message: '请输入 RAM 角色 ARN', trigger: 'blur' }],
  region: [
    {
      validator: (_rule, value, callback) => {
        if (!form.endpoint && !value) {
          callback(new Error('Region 与 Endpoint 至少填一个'));
        } else {
          callback();
        }
      },
      trigger: 'blur',
    },
  ],
};

// 监听对话框打开
watch(() => props.visible, (val) => {
  if (val && props.connection) {
    form.name = props.connection.name;
    form.region = props.connection.region || '';
    form.endpoint = props.connection.endpoint || '';
    form.accessKeyId = props.connection.accessKeyId;
    form.accessKeySecret = props.connection.accessKeySecret;
    form.roleArn = props.connection.roleArn;
    form.roleSessionName = props.connection.roleSessionName || '';
    form.durationSeconds = props.connection.durationSeconds || 3600;
    form.bucket = props.connection.bucket || '';
  } else if (val) {
    resetForm();
  }
});

function resetForm() {
  form.name = '';
  form.region = '';
  form.endpoint = '';
  form.accessKeyId = '';
  form.accessKeySecret = '';
  form.roleArn = '';
  form.roleSessionName = '';
  form.durationSeconds = 3600;
  form.bucket = '';
  formRef.value?.clearValidate();
}

function handleClose() {
  emit('update:visible', false);
}

async function handleSubmit() {
  if (!formRef.value) return;

  await formRef.value.validate((valid) => {
    if (valid) {
      const config: OssConnectionConfig = {
        id: props.connection?.id || uuidv4(),
        name: form.name,
        region: form.region,
        endpoint: form.endpoint,
        accessKeyId: form.accessKeyId,
        accessKeySecret: form.accessKeySecret,
        roleArn: form.roleArn,
        roleSessionName: form.roleSessionName || 'tablestore-gui',
        durationSeconds: form.durationSeconds,
        bucket: form.bucket,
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
      const { ossApi } = await import('../../api/oss');
      const result = await ossApi.test({
        name: form.name,
        region: form.region,
        endpoint: form.endpoint,
        accessKeyId: form.accessKeyId,
        accessKeySecret: form.accessKeySecret,
        roleArn: form.roleArn,
        roleSessionName: form.roleSessionName || 'tablestore-gui',
        durationSeconds: form.durationSeconds,
        bucket: form.bucket,
      });
      ElMessage.success(`连接测试成功！发现 ${result.buckets.length} 个 Bucket`);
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
    :title="connection ? '编辑 OSS 连接' : '新建 OSS 连接'"
    width="560px"
    @update:model-value="handleClose"
    @close="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="150px"
      label-position="right"
    >
      <el-form-item label="连接名称" prop="name">
        <el-input v-model="form.name" placeholder="例如：生产环境 OSS" />
      </el-form-item>

      <el-form-item label="Region" prop="region">
        <el-input v-model="form.region" placeholder="oss-cn-hangzhou（与 Endpoint 二选一）" />
      </el-form-item>

      <el-form-item label="Endpoint" prop="endpoint">
        <el-input v-model="form.endpoint" placeholder="https://oss-cn-hangzhou.aliyuncs.com（可选）" />
      </el-form-item>

      <el-form-item label="AccessKey ID" prop="accessKeyId">
        <el-input v-model="form.accessKeyId" placeholder="主账号 AccessKey ID（LTAI...）" />
      </el-form-item>

      <el-form-item label="AccessKey Secret" prop="accessKeySecret">
        <el-input
          v-model="form.accessKeySecret"
          type="password"
          show-password
          placeholder="主账号 AccessKey Secret"
        />
      </el-form-item>

      <el-form-item label="RAM 角色 ARN" prop="roleArn">
        <el-input
          v-model="form.roleArn"
          placeholder="acs:ram::1234567890123456:role/oss-role"
        />
        <div class="form-tip">
          使用 STS AssumeRole 获取临时凭证，建议使用最小权限角色
        </div>
      </el-form-item>

      <el-form-item label="角色会话名称" prop="roleSessionName">
        <el-input v-model="form.roleSessionName" placeholder="tablestore-gui" />
      </el-form-item>

      <el-form-item label="凭证有效期(秒)">
        <el-input-number v-model="form.durationSeconds" :min="900" :max="43200" :step="900" />
      </el-form-item>

      <el-form-item label="默认 Bucket">
        <el-input v-model="form.bucket" placeholder="可选，默认浏览的 Bucket" />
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
