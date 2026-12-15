// 构建入口与运行时清单共用同一份声明，确保页面和侧栏导航保持一致。
export const rfqAdmin = {
  entry: './src/plugins/rfq-admin.jsx',
  pages: [{ path: '/inquiries', label: 'RFQ 询盘', icon: 'inbox', group: 'RFQ' }],
};
