<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed } from 'vue';
import { ElMessage } from 'element-plus';
import * as monaco from 'monaco-editor';
import { useConnectionStore } from '../stores/connection';
import { sqlApi } from '../api';
import type { SqlQueryResult } from '../types/tablestore';

const connectionStore = useConnectionStore();

const editorContainer = ref<HTMLElement | null>(null);
let editor: monaco.editor.IStandaloneCodeEditor | null = null;

const loading = ref(false);
const result = ref<SqlQueryResult | null>(null);
const errorMessage = ref('');
const executionTime = ref(0);
const activeTab = ref('result');

const isConnected = computed(() => connectionStore.isConnected);

onMounted(() => {
  initEditor();
});

onUnmounted(() => {
  editor?.dispose();
});

function initEditor() {
  if (!editorContainer.value) return;

  editor = monaco.editor.create(editorContainer.value, {
    value: 'SELECT * FROM your_table LIMIT 10;',
    language: 'sql',
    theme: 'vs',
    minimap: { enabled: false },
    fontSize: 14,
    lineNumbers: 'on',
    scrollBeyondLastLine: false,
    automaticLayout: true,
    tabSize: 2,
    wordWrap: 'on',
    padding: { top: 12 },
  });

  // 添加快捷键 Ctrl+Enter 执行
  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
    executeQuery();
  });
}

async function executeQuery() {
  if (!editor) return;
  
  const sql = editor.getValue().trim();
  if (!sql) {
    ElMessage.warning('请输入 SQL 语句');
    return;
  }

  if (!connectionStore.isConnected) {
    ElMessage.warning('请先连接到 Tablestore');
    return;
  }

  loading.value = true;
  errorMessage.value = '';
  result.value = null;
  activeTab.value = 'result';

  const startTime = Date.now();
  try {
    const res = await sqlApi.query({
      connectionId: connectionStore.currentConnectionId,
      sql,
    });
    result.value = res;
    executionTime.value = Date.now() - startTime;
  } catch (error: any) {
    errorMessage.value = error.message;
    activeTab.value = 'error';
    executionTime.value = Date.now() - startTime;
  } finally {
    loading.value = false;
  }
}

async function explainQuery() {
  if (!editor) return;
  
  const sql = editor.getValue().trim();
  if (!sql) {
    ElMessage.warning('请输入 SQL 语句');
    return;
  }

  loading.value = true;
  errorMessage.value = '';
  activeTab.value = 'plan';

  try {
    const res = await sqlApi.explain({
      connectionId: connectionStore.currentConnectionId,
      sql,
    });
    result.value = { columns: [], rows: [], rowCount: 0 };
    errorMessage.value = res.plan || 'No plan available';
  } catch (error: any) {
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
}

function formatValue(value: any): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function clearEditor() {
  editor?.setValue('');
}

function insertTemplate(template: string) {
  editor?.setValue(template);
  editor?.focus();
}

const templates = [
  { label: 'SELECT', value: 'SELECT * FROM table_name LIMIT 10;' },
  { label: 'SELECT WHERE', value: 'SELECT * FROM table_name WHERE pk = "value" LIMIT 10;' },
  { label: 'DESCRIBE', value: 'DESCRIBE table_name;' },
  { label: 'SHOW TABLES', value: 'SHOW TABLES;' },
];
</script>

<template>
  <div class="sql-query-view">
    <!-- 工具栏 -->
    <div class="toolbar">
      <el-button type="primary" @click="executeQuery" :loading="loading" :disabled="!isConnected">
        <el-icon><VideoPlay /></el-icon>
        执行 (Ctrl+Enter)
      </el-button>
      <el-button @click="explainQuery" :loading="loading" :disabled="!isConnected">
        <el-icon><Document /></el-icon>
        执行计划
      </el-button>
      <el-button @click="clearEditor">
        <el-icon><Delete /></el-icon>
        清空
      </el-button>

      <el-divider direction="vertical" />

      <el-dropdown @command="insertTemplate">
        <el-button>
          模板
          <el-icon class="el-icon--right"><ArrowDown /></el-icon>
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item
              v-for="t in templates"
              :key="t.label"
              :command="t.value"
            >
              {{ t.label }}
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>

      <div class="toolbar-right" v-if="executionTime > 0">
        <el-text type="info">耗时: {{ executionTime }}ms</el-text>
      </div>
    </div>

    <!-- 编辑器 -->
    <el-card shadow="never" class="editor-card">
      <div ref="editorContainer" class="editor-container"></div>
    </el-card>

    <!-- 结果区 -->
    <el-card shadow="never" class="result-card">
      <el-tabs v-model="activeTab">
        <el-tab-pane label="查询结果" name="result">
          <template v-if="result && result.columns.length > 0">
            <div class="result-info">
              <el-text type="success">
                返回 {{ result.rowCount }} 行
              </el-text>
            </div>
            <el-table
              :data="result.rows"
              stripe
              border
              max-height="300"
              style="width: 100%"
            >
              <el-table-column type="index" width="50" />
              <el-table-column
                v-for="col in result.columns"
                :key="col.name"
                :prop="col.name"
                :label="`${col.name} (${col.type})`"
                min-width="150"
                show-overflow-tooltip
              >
                <template #default="{ row }">
                  {{ formatValue(row[col.name]) }}
                </template>
              </el-table-column>
            </el-table>
          </template>
          <el-empty v-else description="执行查询查看结果" :image-size="80" />
        </el-tab-pane>

        <el-tab-pane label="执行计划" name="plan">
          <pre v-if="activeTab === 'plan' && errorMessage" class="plan-content">{{ errorMessage }}</pre>
          <el-empty v-else description="点击「执行计划」查看" :image-size="80" />
        </el-tab-pane>

        <el-tab-pane label="错误信息" name="error">
          <el-alert
            v-if="errorMessage && activeTab === 'error'"
            :title="errorMessage"
            type="error"
            :closable="false"
            show-icon
          />
          <el-empty v-else description="暂无错误" :image-size="80" />
        </el-tab-pane>
      </el-tabs>
    </el-card>
  </div>
</template>

<style scoped>
.sql-query-view {
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
}

.toolbar-right {
  margin-left: auto;
}

.editor-card {
  flex-shrink: 0;
}

.editor-container {
  height: 200px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
}

.result-card {
  flex: 1;
  min-height: 200px;
  overflow: auto;
}

.result-info {
  margin-bottom: 12px;
}

.plan-content {
  background-color: var(--el-fill-color-light);
  padding: 16px;
  border-radius: 4px;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 13px;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
