# 阿里云工具集 - Aliyun Tools

一款基于 Tauri 构建的桌面客户端，为阿里云 TableStore（表格存储）和 OSS（对象存储）提供可视化管理能力。

## 功能特性

### 表格存储（TableStore）

- **连接管理**：配置并保存多个 TableStore 实例连接，支持连接测试、心跳保活、自动重连
- **数据表管理**：创建、查看、修改、删除数据表，展示主键定义与表配置（TTL、最大版本数等）
- **数据浏览**：按主键范围扫描数据行，支持新增、编辑、删除单行数据
- **多元索引**：创建和管理多元索引（Search Index），配置字段映射
- **二级索引**：创建和管理全局二级索引（Secondary Index），指定预定义列
- **SQL 查询**：内置 Monaco Editor 编辑器，执行 SQL 查询并展示结果

### OSS 对象存储

- **连接管理**：基于 STS 临时授权连接 OSS，支持配置 RoleArn、DurationSeconds 等参数
- **文件浏览**：以列表形式展示 Bucket 内对象，支持前缀过滤
- **文件操作**：上传、下载、删除对象，支持按 Key 搜索

## 技术架构

```
┌─────────────────────────────────────────────────┐
│                  Tauri (Rust)                    │
│  ┌───────────────────────────────────────────┐  │
│  │           Vue 3 + TypeScript              │  │
│  │  Element Plus / Pinia / Vue Router        │  │
│  │  Monaco Editor (SQL)                      │  │
│  └──────────────────┬────────────────────────┘  │
│                     │ HTTP (localhost)          │
│  ┌──────────────────▼────────────────────────┐  │
│  │         Node.js Sidecar (Express)         │  │
│  │  tablestore SDK / ali-oss / pop-core      │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

| 层级 | 技术栈 |
|------|--------|
| 桌面框架 | Tauri 2 (Rust) |
| 前端 | Vue 3 + TypeScript + Vite |
| UI 组件 | Element Plus |
| 状态管理 | Pinia |
| 代码编辑器 | Monaco Editor |
| Sidecar | Node.js + Express |
| 云服务 SDK | tablestore、ali-oss、@alicloud/pop-core |

## 项目结构

```
├── src/                    # 前端源码
│   ├── api/                # HTTP 请求封装
│   ├── components/         # 组件（连接、表格、索引、OSS 等）
│   ├── stores/             # Pinia 状态管理
│   ├── types/              # TypeScript 类型定义
│   ├── views/              # 页面视图
│   └── router/             # 路由配置
├── sidecar/                # Node.js Sidecar 服务
│   ├── routes/             # Express 路由（connection/data/table/sql/oss 等）
│   ├── services/           # 客户端管理器（连接池、STS 刷新）
│   └── index.js            # Sidecar 入口
├── src-tauri/              # Tauri (Rust) 壳
└── public/                 # 静态资源
```

## 开发环境

### 前置要求

- [Node.js](https://nodejs.org/) (>= 18)
- [Rust](https://www.rust-lang.org/tools/install)
- [Tauri 2 系统依赖](https://v2.tauri.app/start/prerequisites/)

### 安装依赖

```bash
# 前端依赖
npm install

# Sidecar 依赖
cd sidecar && npm install && cd ..
```

### 启动开发模式

```bash
npm run tauri dev
```

### 构建生产版本

```bash
npm run tauri build
```

构建产物位于 `src-tauri/target/release/`。

## 推荐 IDE

- [VS Code](https://code.visualstudio.com/) + [Vue - Official](https://marketplace.visualstudio.com/items?itemName=Vue.volar) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)
