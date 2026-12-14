// 缺失或被隐藏的父评论作为根节点显示；损坏的历史环不能阻塞整篇文章。
export function commentTree(items) {
  const nodes = new Map(items.map(item => [item.id, { ...item, children: [] }]));
  const roots = [];
  for (const node of nodes.values()) {
    let parent = nodes.get(node.parentId);
    const visited = new Set([node.id]);
    let ancestor = parent;
    while (ancestor) {
      if (visited.has(ancestor.id)) { parent = undefined; break; }
      visited.add(ancestor.id);
      ancestor = nodes.get(ancestor.parentId);
    }
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}
