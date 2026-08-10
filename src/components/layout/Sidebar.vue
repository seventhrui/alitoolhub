<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useConnectionStore } from '../../stores/connection';
import { useOssStore } from '../../stores/oss';

const route = useRoute();
const router = useRouter();
const connectionStore = useConnectionStore();
const ossStore = useOssStore();

const activeMenu = computed(() => route.path);

// 当前模块（路由以 /oss 开头视为 OSS 模块）
const activeModule = computed(() => (route.path.startsWith('/oss') ? 'oss' : 'tablestore'));

// 展开的二级菜单
const openedMenus = computed(() => (activeModule.value === 'oss' ? ['oss'] : ['tablestore']));

// 表格存储模块菜单项
const tableStoreItems = [
  { path: '/connection', title: '连接管理', icon: 'Connection' },
  { path: '/tables', title: '数据表', icon: 'Grid', requireConnection: true },
  { path: '/data', title: '数据操作', icon: 'Document', requireConnection: true },
  { path: '/search-index', title: '多元索引', icon: 'Search', requireConnection: true },
  { path: '/secondary-index', title: '二级索引', icon: 'Files', requireConnection: true },
  { path: '/sql', title: 'SQL 查询', icon: 'EditPen', requireConnection: true },
];

function handleMenuSelect(path: string) {
  router.push(path);
}

function isDisabled(item: { requireConnection?: boolean }) {
  return item.requireConnection && !connectionStore.isConnected;
}

// Tablestore 连接状态
const tsStatusText = computed(() => {
  switch (connectionStore.connectionStatus) {
    case 'connected': return connectionStore.activeConnection?.name || '已连接';
    case 'reconnecting': return '重连中...';
    default: return '已断开';
  }
});

const tsStatusType = computed(() => {
  switch (connectionStore.connectionStatus) {
    case 'connected': return 'success';
    case 'reconnecting': return 'warning';
    default: return 'danger';
  }
});

// OSS 连接状态
const ossStatusText = computed(() => ossStore.activeConnection?.name || '已断开');
const ossStatusType = computed(() => (ossStore.isConnected ? 'success' : 'danger'));
</script>

<template>
  <div class="sidebar">
    <!-- Logo -->
    <div class="sidebar-logo">
      <el-icon :size="28" color="#ff6a00"><Cloudy /></el-icon>
      <span class="logo-text">阿里云工具集</span>
    </div>

    <!-- 导航菜单 -->
    <el-menu
      :key="activeModule"
      :default-active="activeMenu"
      :default-openeds="openedMenus"
      class="sidebar-menu"
      @select="handleMenuSelect"
    >
      <!-- 表格存储 -->
      <el-sub-menu index="tablestore">
        <template #title>
          <el-icon><Coin /></el-icon>
          <span>表格存储</span>
        </template>
        <el-menu-item
          v-for="item in tableStoreItems"
          :key="item.path"
          :index="item.path"
          :disabled="isDisabled(item)"
        >
          <el-icon><component :is="item.icon" /></el-icon>
          <span>{{ item.title }}</span>
          <el-icon v-if="isDisabled(item)" class="lock-icon"><Lock /></el-icon>
        </el-menu-item>
      </el-sub-menu>

      <!-- OSS 对象存储 -->
      <el-sub-menu index="oss">
        <template #title>
          <el-icon><Box /></el-icon>
          <span>OSS 对象存储</span>
        </template>
        <el-menu-item index="/oss">
          <el-icon><FolderOpened /></el-icon>
          <span>OSS 管理</span>
        </el-menu-item>
      </el-sub-menu>
    </el-menu>

    <!-- 底部连接状态 -->
    <div class="sidebar-footer">
      <div class="connection-status" v-if="connectionStore.activeConnection">
        <span
          class="status-dot"
          :class="connectionStore.connectionStatus"
        ></span>
        <el-text size="small" :type="tsStatusType" truncated>
          {{ tsStatusText }}
        </el-text>
      </div>
      <div class="connection-status" v-if="ossStore.isConnected">
        <span class="status-dot connected"></span>
        <el-text size="small" :type="ossStatusType" truncated>
          OSS: {{ ossStatusText }}
        </el-text>
      </div>
      <el-text size="small" type="info">v0.1.0</el-text>
    </div>
  </div>
</template>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.sidebar-logo {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 20px 16px;
  border-bottom: 1px solid var(--el-border-color-light);
}

.logo-text {
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.sidebar-menu {
  flex: 1;
  border-right: none;
  padding: 8px;
}

.sidebar-menu .el-menu-item {
  margin: 4px 0;
  border-radius: 8px;
}

.sidebar-menu :deep(.el-sub-menu__title) {
  margin: 4px 0;
  border-radius: 8px;
}

.lock-icon {
  margin-left: auto;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.sidebar-footer {
  padding: 16px;
  text-align: center;
  border-top: 1px solid var(--el-border-color-light);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.connection-status {
  display: flex;
  align-items: center;
  gap: 6px;
  justify-content: center;
}

.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.status-dot.connected {
  background-color: var(--el-color-success);
  box-shadow: 0 0 4px var(--el-color-success);
}

.status-dot.reconnecting {
  background-color: var(--el-color-warning);
  animation: blink 1s infinite;
}

.status-dot.disconnected {
  background-color: var(--el-color-danger);
}

@keyframes blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}
</style>
