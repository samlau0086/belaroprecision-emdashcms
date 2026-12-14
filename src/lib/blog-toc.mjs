// 构建期和浏览器降级入口复用同一规则，不将 CMS 标题当作 HTML 拼接。
function getHeadingText(heading) {
  // 相邻元素在正文中可能通过 CSS 分行显示，目录中需要保留可读分隔。
  return [...heading.childNodes]
    .map(node => node.nodeType === 1 ? ` ${node.textContent} ` : node.textContent)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

export function collectArticleHeadings(content) {
  const reserved = new Set([...content.querySelectorAll('[id]')].map(element => element.id));
  const seen = new Set();
  return [...content.querySelectorAll('h2, h3')].flatMap((heading, index) => {
    const text = getHeadingText(heading);
    if (!text) return [];
    let id = heading.id;
    if (!id || seen.has(id)) {
      const base = `article-section-${index + 1}`;
      id = base;
      let suffix = 2;
      while (reserved.has(id)) id = `${base}-${suffix++}`;
      heading.id = id;
      reserved.add(id);
    }
    seen.add(id);
    return [{ id, text, level: heading.tagName === 'H3' ? 3 : 2 }];
  });
}

export function refreshArticleToc(root) {
  const content = root.querySelector('[data-article-content]');
  const toc = root.querySelector('[data-article-toc]');
  const lists = toc?.querySelectorAll('ol');
  if (!content || !toc || !lists?.length) return;
  const entries = collectArticleHeadings(content);
  lists.forEach(list => {
    const preview = list.closest('[data-toc-preview]');
    const visibleEntries = preview ? entries.slice(0, 3) : entries;
    preview?.classList.toggle('has-more', entries.length > 3);
    list.replaceChildren(...visibleEntries.map(entry => {
      const item = root.ownerDocument.createElement('li');
      item.dataset.level = String(entry.level);
      const link = root.ownerDocument.createElement('a');
      link.setAttribute('href', `#${encodeURIComponent(entry.id)}`);
      link.textContent = entry.text;
      item.append(link);
      return item;
    }));
  });
  toc.hidden = entries.length === 0;
}
