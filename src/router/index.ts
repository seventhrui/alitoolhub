import { createRouter, createWebHistory } from 'vue-router';

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      redirect: '/connection',
    },
    {
      path: '/connection',
      name: 'Connection',
      component: () => import('../views/ConnectionView.vue'),
      meta: { title: '连接管理' },
    },
    {
      path: '/tables',
      name: 'Tables',
      component: () => import('../views/TableView.vue'),
      meta: { title: '数据表' },
    },
    {
      path: '/data',
      name: 'Data',
      component: () => import('../views/DataBrowserView.vue'),
      meta: { title: '数据操作' },
    },
    {
      path: '/search-index',
      name: 'SearchIndex',
      component: () => import('../views/SearchIndexView.vue'),
      meta: { title: '多元索引' },
    },
    {
      path: '/secondary-index',
      name: 'SecondaryIndex',
      component: () => import('../views/SecondaryIndexView.vue'),
      meta: { title: '二级索引' },
    },
    {
      path: '/sql',
      name: 'SQL',
      component: () => import('../views/SqlQueryView.vue'),
      meta: { title: 'SQL 查询' },
    },
    {
      path: '/oss',
      name: 'OSS',
      component: () => import('../views/OssView.vue'),
      meta: { title: 'OSS 对象存储' },
    },
  ],
});

export default router;
