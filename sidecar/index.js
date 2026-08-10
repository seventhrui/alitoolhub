import express from 'express';
import cors from 'cors';
import connectionRoutes from './routes/connection.js';
import tableRoutes from './routes/table.js';
import dataRoutes from './routes/data.js';
import searchIndexRoutes from './routes/searchIndex.js';
import secondaryIndexRoutes from './routes/secondaryIndex.js';
import sqlRoutes from './routes/sql.js';
import ossRoutes from './routes/oss.js';

const app = express();
const PORT = 3721;

// 中间件
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// 健康检查
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

// 路由
app.use('/api/connection', connectionRoutes);
app.use('/api/table', tableRoutes);
app.use('/api/data', dataRoutes);
app.use('/api/search-index', searchIndexRoutes);
app.use('/api/secondary-index', secondaryIndexRoutes);
app.use('/api/sql', sqlRoutes);
app.use('/api/oss', ossRoutes);

// 错误处理中间件
app.use((err, req, res, next) => {
  console.error('Error:', err.message);
  res.status(500).json({
    success: false,
    error: err.message || 'Internal Server Error',
  });
});

// 启动服务
const server = app.listen(PORT, '127.0.0.1', () => {
  console.log(`Tablestore GUI Sidecar running on http://127.0.0.1:${PORT}`);
});

// 端口被占用等错误：直接退出，由 Tauri 侧的健康检查重新拉起
server.on('error', (err) => {
  console.error('Server error:', err.message);
  process.exit(1);
});

// 事件循环看门狗：若事件循环阻塞超过阈值，说明进程已卡死，
// 主动退出以便 Tauri 健康检查机制重启 Sidecar
const EVENT_LOOP_LAG_THRESHOLD_MS = 10_000;
setInterval(() => {
  const start = Date.now();
  setImmediate(() => {
    const lag = Date.now() - start;
    if (lag > EVENT_LOOP_LAG_THRESHOLD_MS) {
      console.error(`Event loop blocked for ${lag}ms, exiting for auto-restart`);
      process.exit(1);
    }
  });
}, 5_000);

// 优雅退出
function gracefulShutdown(signal) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
  setTimeout(() => {
    console.error('Forced shutdown after timeout');
    process.exit(1);
  }, 5000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// 未捕获异常处理（防止进程直接崩溃）
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err.message);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', reason);
});
