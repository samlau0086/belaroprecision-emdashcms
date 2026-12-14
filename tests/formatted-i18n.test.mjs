import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

test('整句强调标题兼容中英文及有无换行', async () => {
  // 通过 Vite 加载真实模块，覆盖 import.meta.glob 与词典的实际运行路径。
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { createPageI18n } = await server.ssrLoadModule('/src/lib/page-i18n.ts');
    const approach = 'Focused on the parts behind[[em_0]]your products.[[/em_0]]';
    const company = 'The company[[br]]behind [[em_0]]Belaro Precision.[[/em_0]]';
    const en = createPageI18n('/about/', 'about');
    const zh = createPageI18n('/zh-cn/about/', 'about');
    assert.deepEqual(en.formatted(approach), {
      before: 'Focused on the parts behind ', lineBreak: false, middle: '', emphasis: 'your products.', after: '',
    });
    assert.deepEqual(zh.formatted(approach), {
      before: '聚焦于您产品背后的', lineBreak: false, middle: '', emphasis: '部件。', after: '',
    });
    assert.deepEqual(en.formatted(company), {
      before: 'The company', lineBreak: true, middle: 'behind ', emphasis: 'Belaro Precision.', after: '',
    });
    assert.deepEqual(zh.formatted(company), {
      before: '公司', lineBreak: true, middle: '背后的', emphasis: 'Belaro Precision.', after: '',
    });
    for (const page of [en, zh]) {
      for (const source of [approach, company]) {
        const result = page.formatted(source);
        assert.doesNotMatch(result.before + result.middle + result.emphasis + result.after, /\[\[/);
      }
    }
  } finally {
    await server.close();
  }
});
