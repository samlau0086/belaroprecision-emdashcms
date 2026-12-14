import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseHTML } from 'linkedom';
import TurndownService from 'turndown';

export function pageMarkdown(html, url) {
  const { document } = parseHTML(html);
  const main = document.querySelector('main');
  if (!main) throw new Error(`页面缺少 main 正文：${url}`);
  main.querySelectorAll('script, style, nav, svg, button, [hidden], [aria-hidden="true"]').forEach(node => node.remove());
  for (const form of main.querySelectorAll('form')) {
    const link = document.createElement('a');
    link.href = url;
    link.textContent = 'Open the website to complete and submit your enquiry.';
    form.replaceWith(link);
  }
  for (const node of main.querySelectorAll('a[href], img[src]')) {
    const attribute = node.localName === 'a' ? 'href' : 'src';
    const target = new URL(node.getAttribute(attribute), url);
    if (['https:', 'http:', 'mailto:', 'tel:'].includes(target.protocol)) node.setAttribute(attribute, target.href);
    else node.removeAttribute(attribute);
  }
  for (const node of main.querySelectorAll('strong, b, em, i, code')) {
    const next = node.nextSibling;
    if (next && /[\p{L}\p{N}]$/u.test(node.textContent) && /^[\p{L}\p{N}]/u.test(next.textContent)) {
      node.after(document.createTextNode(' '));
    }
  }
  const converter = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' });
  // 空心方框没有可见文字，先补齐内容，避免被 Turndown 当作空节点丢弃。
  for (const box of main.querySelectorAll('.blog-checklist-box')) {
    box.textContent = box.parentElement?.getAttribute('data-checked') === 'true' ? '[x]' : '[ ]';
  }
  converter.addRule('lineBreak', { filter: 'br', replacement: () => ' ' });
  converter.addRule('checklistBox', {
    filter: node => node.classList?.contains('blog-checklist-box'),
    replacement: (_content, node) => `${node.textContent} `,
  });
  converter.remove(['input', 'select', 'textarea']);
  return `Source: ${url}\n\n${converter.turndown(main.innerHTML)}\n`;
}

// 只显式接受 text/markdown 才协商；按 q 值比较，权重相同时优先 Markdown。
export function negotiationConfig() {
  const blocks = [];
  for (const [name, media] of [['md', 'text/markdown'], ['html', 'text/html']]) {
    blocks.push(`map $http_accept $agent_${name}_q {\n    default 0;\n    "~*(?:^|,)\\s*${media}\\s*;\\s*q=(?<agent_${name}_weight>0(?:\\.[0-9]{0,3})?|1(?:\\.0{0,3})?)\\s*(?:;[^,]*)?(?:,|$)" $agent_${name}_weight;\n    "~*(?:^|,)\\s*${media}\\s*(?:,|$)" 1;\n}`);
    blocks.push(`map $agent_${name}_q $agent_${name}_score {\n    default 0000;\n    "~^1" 1000;\n    "~^0\\.(?<agent_${name}_three>[0-9]{3})$" "0$agent_${name}_three";\n    "~^0\\.(?<agent_${name}_two>[0-9]{2})$" "0${'$'}{agent_${name}_two}0";\n    "~^0\\.(?<agent_${name}_one>[0-9])$" "0${'$'}{agent_${name}_one}00";\n}`);
  }
  const comparisons = ['    "~^0000:" 0;', '    "~^1000:" 1;'];
  // 逐位比较四位整数，前缀相等时较大的首个数字决定优先级。
  for (let position = 1; position < 4; position++) {
    for (let digit = 1; digit <= 9; digit++) {
      const prefix = `agent_equal_${position}_${digit}`;
      comparisons.push(`    "~^(?<${prefix}>[0-9]{${position}})[${digit}-9][0-9]{${3 - position}}:\\k<${prefix}>${digit - 1}[0-9]{${3 - position}}$" 1;`);
    }
  }
  comparisons.push('    "~^(?<agent_equal_score>[0-9]{4}):\\k<agent_equal_score>$" 1;');
  blocks.push(`map "$agent_md_score:$agent_html_score" $agent_markdown {\n    default 0;\n${comparisons.join('\n')}\n}`);
  return `${blocks.join('\n\n')}\n`;
}

export async function buildMarkdown(pages, dir, site) {
  const output = new URL('_agent-markdown/', dir);
  await mkdir(output, { recursive: true });
  const routes = [];
  const redirects = [];
  const seenPaths = new Set();
  for (const [index, { pathname }] of pages.entries()) {
    const path = new URL(pathname, site).pathname;
    if (/^\/(?:blog\/article(?:\/|$)|404(?:\.html|\/|$))/.test(path)) continue;
    if (seenPaths.has(path)) continue;
    seenPaths.add(path);
    const canonical = path.endsWith('/') ? path : `${path}/`;
    const html = await readFile(new URL(`.${canonical}index.html`, dir), 'utf8');
    const redirect = parseHTML(html).document.querySelector('meta[name="belaro-redirect"]')?.getAttribute('content');
    if (redirect) {
      // 只接受本地中文文章路径，禁止外部跳转和 Nginx 配置注入。
      if (!/^\/zh-cn\/post\/(?:[a-zA-Z0-9_-]|%[0-9A-Fa-f]{2})+\/$/.test(redirect) || !/^\/zh-cn\/post\/translation-[1-9][0-9]*-zh-cn\/$/.test(canonical)) {
        throw new Error('文章重定向路径无效');
      }
      for (const alias of [canonical, canonical.slice(0, -1), `${canonical}index.html`]) redirects.push({ alias, target: redirect });
      continue;
    }
    if (/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)) continue;
    const filename = `${index}.md`;
    await writeFile(new URL(filename, output), pageMarkdown(html, new URL(canonical, site).href));
    const target = `/_agent-markdown/${filename}`;
    for (const alias of new Set([canonical, `${canonical}index.html`, canonical === '/' ? '/' : canonical.slice(0, -1)])) {
      routes.push({ alias, target });
    }
  }
  await writeFile(new URL('blog-redirects.json', output), JSON.stringify(redirects));
  await writeFile(new URL('agent-markdown.conf', output), `${negotiationConfig()}\nmap $uri $blog_redirect_uri {\n    default "";\n${redirects.map(({ alias, target }) => `    "${alias}" "${target}";`).join('\n')}\n}\n\nmap "$agent_markdown:$uri" $agent_markdown_uri {\n    default "";\n${routes.map(({ alias, target }) => `    "1:${alias}" "${target}";`).join('\n')}\n}\n`);
}
