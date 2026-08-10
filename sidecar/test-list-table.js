/**
 * 直接测试 Tablestore SDK listTable 的脚本
 * 用法: node test-list-table.js
 * 需要修改下面的连接配置
 */
import TableStore from 'tablestore';

// ===== 请修改为你的实际配置 =====
const config = {
  accessKeyId: 'YOUR_ACCESS_KEY_ID',
  secretAccessKey: 'YOUR_ACCESS_KEY_SECRET',
  endpoint: 'https://signexus.cn-wulanchabu.ots.aliyuncs.com',
  instancename: 'signexus',
};
// ================================

console.log('Creating TableStore client...');
const client = new TableStore.Client(config);

console.log('Calling listTable...');
client.listTable({}, (err, data) => {
  if (err) {
    console.error('ERROR:', err);
    process.exit(1);
  }
  
  console.log('\n===== Raw response =====');
  console.log(JSON.stringify(data, null, 2));
  console.log('\n===== Response keys =====');
  console.log(Object.keys(data || {}));
  console.log('\n===== table_names =====', data.table_names);
  console.log('===== tableNames =====', data.tableNames);
  console.log('===== TableNames =====', data.TableNames);
  
  const tables = data.table_names || data.tableNames || data.TableNames || [];
  console.log(`\nFound ${tables.length} tables:`, tables);
});
