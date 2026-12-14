import test from 'node:test';
import assert from 'node:assert/strict';
import { pageMarkdown } from '../scripts/agent-markdown.mjs';

test('正文转换保留标题、列表、强调和绝对链接，不导出表单或脚本', () => {
  const result = pageMarkdown('<html><nav>Outside</nav><main><h1>Test<br>title</h1><p>A &amp; B <strong>strong</strong></p><p><strong>CNC Turning</strong><span>Rotational components</span></p><ul><li>One</li></ul><a href="../quality/#checks">Quality</a><script>secret()</script><form data-secret="config"><input value="private"></form><div hidden>Hidden</div></main></html>', 'https://belaroprecision.com/contact/');
  assert.match(result, /# Test title/);
  assert.match(result, /A & B \*\*strong\*\*/);
  assert.match(result, /\*\*CNC Turning\*\* Rotational components/);
  assert.match(result, /-\s+One/);
  assert.match(result, /https:\/\/belaroprecision.com\/quality\/#checks/);
  assert.match(result, /Open the website/);
  assert.doesNotMatch(result, /Outside|secret|private|Hidden|data-secret/);
  assert.throws(() => pageMarkdown('<p>No main</p>', 'https://example.com/'), /缺少 main/);
});

