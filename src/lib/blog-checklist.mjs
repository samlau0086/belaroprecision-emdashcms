// 仅处理列表项开头的状态标记；不改写正文、链接或嵌套列表。
export function formatBlogChecklists(root) {
  for (const item of root.querySelectorAll('li')) {
    if (item.querySelector(':scope > .blog-checklist-box')) continue;
    const nodes = [];
    const collect = parent => {
      for (const node of parent.childNodes) {
        if (node.nodeType === 3) nodes.push(node);
        else if (node.nodeType === 1) {
          if (!['P', 'STRONG', 'EM', 'B', 'I', 'A', 'SPAN'].includes(node.tagName)) return false;
          if (collect(node) === false) return false;
        }
      }
      return true;
    };
    collect(item);
    const prefix = nodes.map(node => node.textContent).join('');
    const marker = prefix.match(/^\s*(?:\[([ xX])\]|([☐☑☒]))(?:\s+|$)/u);
    if (!marker) continue;
    const checked = /[xX]/.test(marker[1] || '') || ['☑', '☒'].includes(marker[2]);
    let remaining = marker[0].length;
    for (const node of nodes) {
      const length = node.textContent.length;
      node.textContent = node.textContent.slice(remaining);
      remaining = Math.max(0, remaining - length);
      if (!remaining) break;
    }
    const box = item.ownerDocument.createElement('span');
    box.className = 'blog-checklist-box';
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', checked ? 'Checked' : 'Unchecked');
    box.setAttribute('lang', 'en');
    box.textContent = checked ? '✓' : '';
    item.classList.add('blog-checklist-item');
    item.setAttribute('data-checked', String(checked));
    item.insertBefore(box, item.firstChild);
  }
}
