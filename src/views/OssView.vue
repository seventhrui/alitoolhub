<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { open as dialogOpen, save as dialogSave } from '@tauri-apps/plugin-dialog';
import { useOssStore } from '../stores/oss';
import { ossApi } from '../api/oss';
import type { OssConnectionConfig, OssObject, OssPrefix, OssBucket } from '../types/oss';
import OssConnectionDialog from '../components/oss/OssConnectionDialog.vue';

const ossStore = useOssStore();

// ============ 连接管理 ============
const dialogVisible = ref(false);
const editingConnection = ref<OssConnectionConfig | null>(null);
const connectingId = ref<string>('');

const savedConnections = computed(() => ossStore.savedConnections);
const isConnected = computed(() => ossStore.isConnected);

// 打开新建对话框
function handleCreate() {
  editingConnection.value = null;
  dialogVisible.value = true;
}

// 打开编辑对话框
function handleEdit(conn: OssConnectionConfig) {
  editingConnection.value = { ...conn };
  dialogVisible.value = true;
}

// 删除连接
async function handleDelete(conn: OssConnectionConfig) {
  try {
    await ElMessageBox.confirm(
      `确定要删除连接 "${conn.name}" 吗？`,
      '删除确认',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
    );
    ossStore.removeConnection(conn.id);
    ElMessage.success('连接已删除');
  } catch {
    // 用户取消
  }
}

// 连接到 OSS
async function handleConnect(conn: OssConnectionConfig) {
  connectingId.value = conn.id;
  try {
    await ossStore.connect(conn);
    ElMessage.success(`已连接到 ${conn.name}`);
    await loadBuckets();
  } catch (error: any) {
    const msg = error?.message || String(error);
    ElMessage.error(`连接失败: ${msg}`);
  } finally {
    connectingId.value = '';
  }
}

// 测试连接
async function handleTest(conn: OssConnectionConfig) {
  connectingId.value = conn.id;
  try {
    const result = await ossStore.testConnection({
      name: conn.name,
      region: conn.region,
      endpoint: conn.endpoint,
      accessKeyId: conn.accessKeyId,
      accessKeySecret: conn.accessKeySecret,
      roleArn: conn.roleArn,
      roleSessionName: conn.roleSessionName,
      durationSeconds: conn.durationSeconds,
      bucket: conn.bucket,
    });
    ElMessage.success(`连接成功！发现 ${result.buckets.length} 个 Bucket`);
  } catch (error: any) {
    const msg = error?.message || String(error);
    ElMessage.error(`测试失败: ${msg}`);
  } finally {
    connectingId.value = '';
  }
}

// 断开连接
async function handleDisconnect() {
  try {
    await ElMessageBox.confirm('确定要断开当前 OSS 连接吗？', '断开确认', {
      type: 'warning',
      confirmButtonText: '断开',
      cancelButtonText: '取消',
    });
  } catch {
    return;
  }
  await ossStore.disconnect();
  buckets.value = [];
  currentBucket.value = '';
  currentPrefix.value = '';
  ElMessage.success('已断开连接');
}

// 保存连接
function handleSave(config: OssConnectionConfig) {
  if (editingConnection.value) {
    ossStore.updateConnection(config);
    ElMessage.success('连接配置已更新');
  } else {
    ossStore.addConnection(config);
    ElMessage.success('连接配置已保存');
  }
  dialogVisible.value = false;
}

// ============ Bucket 与文件浏览 ============
const buckets = ref<OssBucket[]>([]);
const currentBucket = ref('');
const currentPrefix = ref(''); // 当前目录前缀（以 / 结尾）
const breadcrumbs = ref<string[]>([]);
const prefixes = ref<OssPrefix[]>([]);
const objects = ref<OssObject[]>([]);
const nextMarker = ref('');
const loadingList = ref(false);
const loadingMore = ref(false);
const searchKeyword = ref(''); // 搜索关键词
const isSearchMode = ref(false); // 是否处于搜索模式

// 搜索模式提示文本
const searchAlertTitle = computed(() => {
  return `搜索模式: 前缀匹配 "${searchKeyword.value}"（递归所有子目录）`;
});

// 表格数据（目录 + 文件合并）
interface OssTableRow {
  type: 'dir' | 'file';
  name: string;
  key: string;
  size?: number;
  lastModified?: string;
  etag?: string;
}

const tableData = computed<OssTableRow[]>(() => [
  ...prefixes.value.map(p => ({ ...p, type: 'dir' as const })),
  ...objects.value.map(o => ({ ...o, type: 'file' as const })),
]);

// 表格行样式
function rowClassName({ row }: { row: OssTableRow }): string {
  return row.type === 'dir' ? 'dir-row' : '';
}

// 加载 Bucket 列表
async function loadBuckets() {
  if (!isConnected.value) return;
  try {
    const result = await ossApi.listBuckets(ossStore.currentConnectionId);
    buckets.value = result.buckets;
    // 自动选择默认 Bucket
    const defaultBucket = ossStore.activeConfig?.bucket;
    if (defaultBucket && buckets.value.some(b => b.name === defaultBucket)) {
      selectBucket(defaultBucket);
    } else if (buckets.value.length > 0) {
      selectBucket(buckets.value[0].name);
    }
  } catch (error: any) {
    ElMessage.error(`获取 Bucket 列表失败: ${error.message}`);
  }
}

// 选择 Bucket
function selectBucket(bucket: string) {
  currentBucket.value = bucket;
  currentPrefix.value = '';
  breadcrumbs.value = [];
  loadList(true);
}

// 面包屑
function handleBreadcrumb(index: number) {
  if (index < 0) {
    currentPrefix.value = '';
    breadcrumbs.value = [];
  } else {
    const path = breadcrumbs.value.slice(0, index + 1).join('/') + '/';
    currentPrefix.value = path;
    breadcrumbs.value = breadcrumbs.value.slice(0, index + 1);
  }
  loadList(true);
}

// 进入目录
function enterDir(prefix: OssPrefix) {
  const name = prefix.key.endsWith('/') ? prefix.key.slice(0, -1) : prefix.key;
  const currentPath = currentPrefix.value;
  const rel = name.startsWith(currentPath) ? name.slice(currentPath.length) : name;
  if (rel) {
    breadcrumbs.value = currentPath ? [...breadcrumbs.value, rel] : [rel];
  }
  currentPrefix.value = prefix.key;
  loadList(true);
}

// 返回上一级
function goUp() {
  if (!currentPrefix.value) return;
  const parts = currentPrefix.value.split('/').filter(Boolean);
  parts.pop();
  currentPrefix.value = parts.length > 0 ? parts.join('/') + '/' : '';
  breadcrumbs.value = parts;
  loadList(true);
}

// 加载目录列表
async function loadList(reset: boolean) {
  if (!currentBucket.value) return;
  if (reset) {
    loadingList.value = true;
    nextMarker.value = '';
  } else {
    loadingMore.value = true;
  }
  try {
    const result = await ossApi.listObjects({
      connectionId: ossStore.currentConnectionId,
      bucket: currentBucket.value,
      prefix: currentPrefix.value,
      marker: reset ? undefined : nextMarker.value || undefined,
      maxKeys: 200,
      search: isSearchMode.value ? searchKeyword.value : undefined,
    });
    if (reset) {
      prefixes.value = result.prefixes;
      objects.value = result.objects;
    } else {
      prefixes.value = [...prefixes.value, ...result.prefixes];
      objects.value = [...objects.value, ...result.objects];
    }
    nextMarker.value = result.nextMarker;
  } catch (error: any) {
    ElMessage.error(`加载失败: ${error.message}`);
  } finally {
    loadingList.value = false;
    loadingMore.value = false;
  }
}

// 搜索（按 key 前缀匹配，递归搜索所有子目录）
function handleSearch() {
  const kw = searchKeyword.value.trim();
  if (!kw) {
    // 关键词为空，退出搜索模式
    exitSearch();
    return;
  }
  isSearchMode.value = true;
  loadList(true);
}

// 退出搜索模式
function exitSearch() {
  searchKeyword.value = '';
  isSearchMode.value = false;
  loadList(true);
}

// ============ 文件操作 ============

// 格式化大小
function formatSize(size: number): string {
  if (size === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = size;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

// 格式化时间
function formatTime(t: string): string {
  if (!t) return '';
  const d = new Date(t);
  if (isNaN(d.getTime())) return t;
  return d.toLocaleString();
}

// 文件名
function fileName(key: string): string {
  return key.split('/').filter(Boolean).pop() || key;
}

// 下载文件
async function handleDownload(obj: OssObject) {
  try {
    const name = fileName(obj.key);
    const localPath = await dialogSave({
      title: '保存文件',
      defaultPath: name,
    });
    if (!localPath) return; // 用户取消

    const result = await ossApi.download({
      connectionId: ossStore.currentConnectionId,
      bucket: currentBucket.value,
      key: obj.key,
      localPath,
    });
    ElMessage.success(`已下载: ${name}（${formatSize(result.size)}）`);
  } catch (error: any) {
    const msg = error?.message || String(error);
    ElMessage.error(`下载失败: ${msg}`);
  }
}

// 上传文件
async function handleUpload() {
  try {
    const paths = await dialogOpen({
      title: '选择要上传的文件',
      multiple: true,
    });
    if (!paths || paths.length === 0) return;

    const filePaths = Array.isArray(paths) ? paths : [paths];
    let success = 0;
    let failed = 0;
    for (const filePath of filePaths) {
      const name = filePath.split(/[\\/]/).pop() || 'file';
      const key = currentPrefix.value + name;
      try {
        await ossApi.upload({
          connectionId: ossStore.currentConnectionId,
          bucket: currentBucket.value,
          key,
          localPath: filePath,
        });
        success++;
      } catch (e: any) {
        failed++;
        ElMessage.error(`上传失败 ${name}: ${e.message}`);
      }
    }
    if (success > 0) {
      ElMessage.success(`上传完成: 成功 ${success} 个${failed > 0 ? `，失败 ${failed} 个` : ''}`);
      loadList(true);
    }
  } catch (error: any) {
    ElMessage.error(`上传失败: ${error.message}`);
  }
}

// 删除文件
async function handleDeleteObject(obj: OssObject) {
  try {
    await ElMessageBox.confirm(`确定要删除文件 "${obj.name}" 吗？`, '删除确认', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    });
    await ossApi.deleteObject({
      connectionId: ossStore.currentConnectionId,
      bucket: currentBucket.value,
      key: obj.key,
    });
    ElMessage.success('删除成功');
    loadList(true);
  } catch (error: any) {
    if (error !== 'cancel') {
      ElMessage.error(`删除失败: ${error.message}`);
    }
  }
}

// 递归删除目录
async function handleDeleteDirectory(prefix: OssPrefix) {
  const dirName = prefix.key.replace(/\/$/, '');
  try {
    await ElMessageBox.confirm(
      `确定要递归删除目录 "${dirName}" 下的所有文件吗？此操作不可恢复！`,
      '递归删除确认',
      { type: 'error', confirmButtonText: '删除', cancelButtonText: '取消' }
    );
    const result = await ossApi.deleteDirectory({
      connectionId: ossStore.currentConnectionId,
      bucket: currentBucket.value,
      prefix: prefix.key,
    });
    ElMessage.success(`目录删除完成: 共 ${result.total} 个对象，删除成功 ${result.deleted} 个${result.failed > 0 ? `，失败 ${result.failed} 个` : ''}`);
    loadList(true);
  } catch (error: any) {
    if (error !== 'cancel') {
      ElMessage.error(`删除失败: ${error.message}`);
    }
  }
}

// 刷新
function handleRefresh() {
  loadList(true);
}

// 连接恢复（Sidecar 重启后）
onMounted(async () => {
  await ossStore.restoreActiveConnection();
});
</script>

<template>
  <div class="oss-view">
    <div class="oss-layout">
      <!-- 左侧：连接列表 -->
      <div class="oss-sidebar">
        <div class="oss-sidebar-header">
          <el-button type="primary" size="small" @click="handleCreate">
            <el-icon><Plus /></el-icon>
            新建连接
          </el-button>
          <el-button size="small" :disabled="!isConnected" @click="handleDisconnect">
            断开
          </el-button>
        </div>

        <el-empty v-if="savedConnections.length === 0" description="暂无 OSS 连接" :image-size="60" />

        <div v-else class="oss-connection-list">
          <div
            v-for="conn in savedConnections"
            :key="conn.id"
            class="oss-connection-item"
            :class="{ active: ossStore.activeConnection?.id === conn.id }"
          >
            <div class="oss-connection-info" @click="handleConnect(conn)">
              <div class="oss-connection-name">
                <el-icon color="#409eff"><Box /></el-icon>
                <span>{{ conn.name }}</span>
              </div>
              <div class="oss-connection-desc">
                <el-text size="small" type="info" truncated>
                  {{ conn.roleArn }}
                </el-text>
              </div>
            </div>
            <div class="oss-connection-actions">
              <el-button text size="small" title="测试" @click="handleTest(conn)">
                <el-icon><VideoPlay /></el-icon>
              </el-button>
              <el-button text size="small" title="编辑" @click="handleEdit(conn)">
                <el-icon><Edit /></el-icon>
              </el-button>
              <el-button text size="small" title="删除" @click="handleDelete(conn)">
                <el-icon color="#f56c6c"><Delete /></el-icon>
              </el-button>
            </div>
          </div>
        </div>
      </div>

      <!-- 右侧：文件浏览 -->
      <div class="oss-main">
        <template v-if="!isConnected">
          <el-empty description="请先选择或创建一个 OSS 连接" />
        </template>

        <template v-else>
          <!-- 工具栏 -->
          <div class="oss-toolbar">
            <el-select
              v-model="currentBucket"
              placeholder="选择 Bucket"
              style="width: 220px"
              :disabled="isSearchMode"
              @change="selectBucket"
            >
              <el-option
                v-for="b in buckets"
                :key="b.name"
                :label="b.name"
                :value="b.name"
              />
            </el-select>

            <el-breadcrumb v-if="!isSearchMode" separator="/" class="oss-breadcrumb">
              <el-breadcrumb-item>
                <a @click.prevent="handleBreadcrumb(-1)">根目录</a>
              </el-breadcrumb-item>
              <el-breadcrumb-item v-for="(cr, i) in breadcrumbs" :key="i">
                <a @click.prevent="handleBreadcrumb(i)">{{ cr }}</a>
              </el-breadcrumb-item>
            </el-breadcrumb>

            <!-- 搜索框 -->
            <div class="oss-search-box">
              <el-input
                v-model="searchKeyword"
                placeholder="按 Key 搜索..."
                clearable
                :disabled="!currentBucket"
                @keyup.enter="handleSearch"
                @clear="exitSearch"
              >
                <template #prefix>
                  <el-icon><Search /></el-icon>
                </template>
              </el-input>
              <el-button
                v-if="isSearchMode"
                type="primary"
                plain
                size="default"
                @click="exitSearch"
              >
                <el-icon><Close /></el-icon>
                退出搜索
              </el-button>
            </div>

            <div class="oss-toolbar-actions">
              <el-button v-if="!isSearchMode" :disabled="!currentBucket" @click="goUp">
                <el-icon><Top /></el-icon>
                上级
              </el-button>
              <el-button :disabled="!currentBucket" @click="handleRefresh">
                <el-icon><Refresh /></el-icon>
                刷新
              </el-button>
              <el-button type="primary" :disabled="!currentBucket" @click="handleUpload">
                <el-icon><Upload /></el-icon>
                上传
              </el-button>
            </div>
          </div>

          <!-- 搜索模式提示 -->
          <el-alert
            v-if="isSearchMode"
            :title="searchAlertTitle"
            type="info"
            :closable="false"
            show-icon
            class="oss-search-alert"
          />

          <!-- 文件列表 -->
          <el-card shadow="never" class="oss-file-card">
            <el-table
              v-loading="loadingList"
              :data="tableData"
              stripe
              border
              style="width: 100%"
              :row-class-name="rowClassName"
            >
              <el-table-column label="名称" min-width="320">
                <template #default="{ row }">
                  <div
                    class="file-name-cell"
                    :class="{ clickable: row.type === 'dir' && !isSearchMode }"
                    @click="row.type === 'dir' && !isSearchMode ? enterDir(row) : undefined"
                  >
                    <el-icon v-if="row.type === 'dir'" color="#e6a23c" :size="18">
                      <Folder />
                    </el-icon>
                    <el-icon v-else :size="18"><Document /></el-icon>
                    <span class="file-name" :title="row.key">
                      {{ row.type === 'dir' ? row.name.replace(/\/$/, '') : (isSearchMode ? row.key : fileName(row.key)) }}
                    </span>
                  </div>
                </template>
              </el-table-column>

              <el-table-column label="大小" width="120">
                <template #default="{ row }">
                  <span v-if="row.type === 'dir'">-</span>
                  <span v-else>{{ formatSize(row.size) }}</span>
                </template>
              </el-table-column>

              <el-table-column label="修改时间" width="200">
                <template #default="{ row }">
                  <span v-if="row.type === 'dir'">-</span>
                  <span v-else>{{ formatTime(row.lastModified) }}</span>
                </template>
              </el-table-column>

              <el-table-column label="操作" width="240" fixed="right">
                <template #default="{ row }">
                  <template v-if="row.type === 'dir' && !isSearchMode">
                    <el-button size="small" @click="enterDir(row)">
                      <el-icon><FolderOpened /></el-icon>
                      打开
                    </el-button>
                    <el-button size="small" type="danger" @click="handleDeleteDirectory(row)">
                      <el-icon><Delete /></el-icon>
                      删除目录
                    </el-button>
                  </template>
                  <template v-else>
                    <el-button size="small" type="primary" @click="handleDownload(row)">
                      <el-icon><Download /></el-icon>
                      下载
                    </el-button>
                    <el-button size="small" type="danger" @click="handleDeleteObject(row)">
                      <el-icon><Delete /></el-icon>
                      删除
                    </el-button>
                  </template>
                </template>
              </el-table-column>

              <template #empty>
                <el-empty :description="currentBucket ? '当前目录为空' : '请先选择 Bucket'" />
              </template>
            </el-table>

            <!-- 加载更多 -->
            <div v-if="nextMarker" class="load-more">
              <el-button :loading="loadingMore" @click="loadList(false)">
                加载更多
              </el-button>
            </div>
          </el-card>
        </template>
      </div>
    </div>

    <!-- 新建/编辑对话框 -->
    <OssConnectionDialog
      v-model:visible="dialogVisible"
      :connection="editingConnection"
      @save="handleSave"
    />
  </div>
</template>

<style scoped>
.oss-view {
  height: 100%;
}

.oss-layout {
  display: flex;
  gap: 16px;
  height: 100%;
}

.oss-sidebar {
  width: 300px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.oss-sidebar-header {
  display: flex;
  gap: 8px;
}

.oss-connection-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.oss-connection-item {
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  padding: 10px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  transition: all 0.2s;
}

.oss-connection-item:hover {
  border-color: var(--el-color-primary);
}

.oss-connection-item.active {
  border-color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
}

.oss-connection-info {
  flex: 1;
  min-width: 0;
  cursor: pointer;
}

.oss-connection-name {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  margin-bottom: 4px;
}

.oss-connection-desc {
  max-width: 200px;
}

.oss-connection-actions {
  display: flex;
  flex-shrink: 0;
}

.oss-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.oss-toolbar {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.oss-breadcrumb {
  flex: 1;
  min-width: 200px;
}

.oss-search-box {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 200px;
}

.oss-search-box .el-input {
  width: 240px;
}

.oss-search-alert {
  flex-shrink: 0;
}

.oss-toolbar-actions {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

.oss-file-card {
  flex: 1;
  min-height: 300px;
  display: flex;
  flex-direction: column;
}

.file-name-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  overflow: hidden;
}

.file-name-cell.clickable {
  cursor: pointer;
}

.file-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

:deep(.dir-row) {
  background-color: var(--el-color-primary-light-9);
}

.load-more {
  text-align: center;
  padding: 12px;
}
</style>
