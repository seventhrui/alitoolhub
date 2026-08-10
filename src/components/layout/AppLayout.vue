<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useConnectionStore } from '../../stores/connection';
import { useOssStore } from '../../stores/oss';
import Sidebar from './Sidebar.vue';

const route = useRoute();
const router = useRouter();
const connectionStore = useConnectionStore();
const ossStore = useOssStore();

const pageTitle = computed(() => {
  return (route.meta.title as string) || '阿里云工具集';
});

// 当前模块 tab（路由以 /oss 开头视为 OSS 模块）
const activeModule = computed(() => (route.path.startsWith('/oss') ? 'oss' : 'tablestore'));

function handleModuleChange(module: string) {
  if (module === 'oss' && !route.path.startsWith('/oss')) {
    router.push('/oss');
  } else if (module === 'tablestore' && route.path.startsWith('/oss')) {
    router.push('/connection');
  }
}

const connectionName = computed(() => {
  return connectionStore.activeConnection?.name || '';
});

const instanceName = computed(() => {
  return connectionStore.activeConnection?.instanceName || '';
});

async function handleDisconnect() {
  await connectionStore.disconnect();
}

async function handleOssDisconnect() {
  await ossStore.disconnect();
}
</script>

<template>
  <el-container class="app-layout">
    <!-- 侧边栏 -->
    <el-aside width="220px" class="app-aside">
      <Sidebar />
    </el-aside>

    <!-- 主内容区 -->
    <el-container>
      <!-- 顶部栏 -->
      <el-header class="app-header">
        <div class="header-left">
          <el-tabs
            :model-value="activeModule"
            class="module-tabs"
            @tab-change="handleModuleChange"
          >
            <el-tab-pane label="表格存储" name="tablestore" />
            <el-tab-pane label="OSS 对象存储" name="oss" />
          </el-tabs>
          <el-divider direction="vertical" />
          <h2 class="page-title">{{ pageTitle }}</h2>
        </div>
        <div class="header-right">
          <!-- 表格存储连接状态 -->
          <template v-if="activeModule === 'tablestore'">
            <template v-if="connectionStore.isConnected">
              <el-tag type="success" effect="dark" size="large">
                <el-icon class="tag-icon"><Connection /></el-icon>
                {{ connectionName }}
              </el-tag>
              <el-tooltip :content="instanceName" placement="bottom">
                <el-tag type="info" size="large">
                  <el-icon class="tag-icon"><OfficeBuilding /></el-icon>
                  {{ instanceName }}
                </el-tag>
              </el-tooltip>
              <el-button type="danger" plain size="small" @click="handleDisconnect">
                <el-icon><SwitchButton /></el-icon>
                断开
              </el-button>
            </template>
            <template v-else>
              <el-tag type="info" effect="plain" size="large">
                <el-icon class="tag-icon"><Warning /></el-icon>
                未连接
              </el-tag>
              <el-button type="primary" size="small" @click="$router.push('/connection')">
                <el-icon><Link /></el-icon>
                连接
              </el-button>
            </template>
          </template>

          <!-- OSS 连接状态 -->
          <template v-else>
            <el-tag v-if="ossStore.isConnected" type="success" effect="dark" size="large">
              <el-icon class="tag-icon"><Box /></el-icon>
              {{ ossStore.activeConnection?.name }}
            </el-tag>
            <el-tag v-else type="info" effect="plain" size="large">
              <el-icon class="tag-icon"><Warning /></el-icon>
              未连接
            </el-tag>
            <el-button
              v-if="ossStore.isConnected"
              type="danger"
              plain
              size="small"
              @click="handleOssDisconnect"
            >
              <el-icon><SwitchButton /></el-icon>
              断开
            </el-button>
          </template>
        </div>
      </el-header>

      <!-- 内容区 -->
      <el-main class="app-main">
        <router-view />
      </el-main>
    </el-container>
  </el-container>
</template>

<style scoped>
.app-layout {
  height: 100vh;
}

.app-aside {
  background-color: var(--el-bg-color);
  border-right: 1px solid var(--el-border-color-light);
  overflow: hidden;
}

.app-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--el-border-color-light);
  background-color: var(--el-bg-color);
  padding: 0 20px;
  height: 60px;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.module-tabs {
  flex-shrink: 0;
}

.module-tabs :deep(.el-tabs__header) {
  margin: 0;
  border-bottom: none;
}

.module-tabs :deep(.el-tabs__nav-wrap::after) {
  height: 0;
}

.module-tabs :deep(.el-tabs__item) {
  height: 40px;
  line-height: 40px;
  font-size: 14px;
  padding: 0 16px;
}

.page-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
}

.tag-icon {
  margin-right: 4px;
}

.app-main {
  background-color: var(--el-fill-color-light);
  padding: 20px;
  overflow-y: auto;
}
</style>
