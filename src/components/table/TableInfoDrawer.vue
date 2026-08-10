<script setup lang="ts">
import { computed } from 'vue';
import type { TableInfo } from '../../types/tablestore';

const props = defineProps<{
  visible: boolean;
  tableInfo: TableInfo | null;
}>();

const emit = defineEmits<{
  'update:visible': [value: boolean];
}>();

function handleClose() {
  emit('update:visible', false);
}

const ttlText = computed(() => {
  if (!props.tableInfo) return '';
  const ttl = props.tableInfo.tableOptions.timeToLive ?? -1;
  if (ttl === -1) return '永不过期';
  if (ttl >= 86400) return `${Math.floor(ttl / 86400)} 天`;
  if (ttl >= 3600) return `${Math.floor(ttl / 3600)} 小时`;
  return `${ttl} 秒`;
});

const pkTypeLabel = (type: string) => {
  const map: Record<string, string> = {
    STRING: 'String',
    INTEGER: 'Integer',
    BINARY: 'Binary',
  };
  return map[type] || type;
};
</script>

<template>
  <el-drawer
    :model-value="visible"
    :title="`表详情: ${tableInfo?.tableName || ''}`"
    size="450px"
    @update:model-value="handleClose"
  >
    <template v-if="tableInfo">
      <!-- 基本信息 -->
      <el-descriptions title="基本信息" :column="1" border>
        <el-descriptions-item label="表名">
          {{ tableInfo.tableName }}
        </el-descriptions-item>
        <el-descriptions-item label="数据生命周期">
          {{ ttlText }}
        </el-descriptions-item>
        <el-descriptions-item label="最大版本数">
          {{ tableInfo.tableOptions.maxVersions }}
        </el-descriptions-item>
        <el-descriptions-item label="允许更新">
          <el-tag :type="tableInfo.tableOptions.allowUpdate ? 'success' : 'danger'" size="small">
            {{ tableInfo.tableOptions.allowUpdate ? '是' : '否' }}
          </el-tag>
        </el-descriptions-item>
      </el-descriptions>

      <!-- 主键信息 -->
      <el-descriptions title="主键列" :column="1" border class="mt-20">
        <el-descriptions-item
          v-for="(pk, index) in tableInfo.primaryKey"
          :key="index"
          :label="`PK${index + 1}`"
        >
          <div class="pk-info">
            <span class="pk-name">{{ pk.name }}</span>
            <el-tag size="small" type="info">{{ pkTypeLabel(pk.type) }}</el-tag>
            <el-tag v-if="pk.option === 'AUTO_INCREMENT'" size="small" type="warning">
              自增
            </el-tag>
          </div>
        </el-descriptions-item>
      </el-descriptions>

      <!-- 吞吐量 -->
      <el-descriptions title="预留吞吐量" :column="1" border class="mt-20">
        <el-descriptions-item label="读吞吐量">
          {{ tableInfo.reservedThroughput.read }} CU/s
        </el-descriptions-item>
        <el-descriptions-item label="写吞吐量">
          {{ tableInfo.reservedThroughput.write }} CU/s
        </el-descriptions-item>
      </el-descriptions>
    </template>

    <el-empty v-else description="暂无数据" />
  </el-drawer>
</template>

<style scoped>
.mt-20 {
  margin-top: 20px;
}

.pk-info {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pk-name {
  font-weight: 500;
}
</style>
