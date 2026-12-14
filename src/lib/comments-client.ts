import { commentTree } from './comment-tree.mjs';

type Comment = { id: string; parentId: string | null; authorName: string; body: string; createdAt: string; up: number; down: number; vote: string | null };

async function initComments(root: HTMLElement) {
  if (root.dataset.ready) return;
  root.dataset.ready = 'true';
  const labels = JSON.parse(root.dataset.labels!);
  const contentId = root.dataset.contentId!;
  const endpoint = `/api/blog/comments/${encodeURIComponent(contentId)}`;
  const locale = root.dataset.locale === 'zh-cn' ? 'zh-CN' : 'en-US';
  const list = root.querySelector<HTMLOListElement>('[data-list]')!;
  const listStatus = root.querySelector<HTMLElement>('[data-list-status]')!;
  const more = root.querySelector<HTMLButtonElement>('[data-more]')!;
  const form = root.querySelector<HTMLFormElement>('[data-form]');
  const items = new Map<string, Comment>();
  let next: string | null = null;
  let total = 0;
  let loaded = false;

  function paint() {
    const fragment = document.createDocumentFragment();
    const add = (nodes: ReturnType<typeof commentTree>, depth: number) => {
      for (const node of nodes) {
        const li = document.createElement('li');
        li.className = 'bc-comment';
        li.id = `comment-${node.id}`;
        li.dataset.commentId = node.id;
        li.style.setProperty('--depth', String(depth));
        const header = document.createElement('header');
        const author = document.createElement('strong');
        author.textContent = node.authorName;
        const time = document.createElement('time');
        time.dateTime = node.createdAt;
        time.textContent = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(node.createdAt));
        header.append(author, time);
        li.append(header);
        if (node.parentId && items.has(node.parentId)) {
          const parent = document.createElement('a');
          parent.className = 'bc-parent';
          parent.href = `#comment-${node.parentId}`;
          parent.textContent = `${labels.replying}${items.get(node.parentId)!.authorName}`;
          li.append(parent);
        }
        const body = document.createElement('p');
        body.className = 'bc-body';
        body.textContent = node.body;
        const actions = document.createElement('div');
        actions.className = 'bc-actions';
        for (const direction of ['up', 'down'] as const) {
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.vote = direction;
          button.title = labels[direction];
          button.setAttribute('aria-label', labels[direction]);
          button.setAttribute('aria-pressed', String(node.vote === direction));
          const icon = document.createElement('span');
          icon.setAttribute('aria-hidden', 'true');
          icon.textContent = direction === 'up' ? '↑ ' : '↓ ';
          const count = document.createElement('span');
          count.dataset.count = '';
          count.textContent = String(node[direction]);
          button.append(icon, count);
          actions.append(button);
        }
        if (form) {
          const reply = document.createElement('button');
          reply.type = 'button';
          reply.dataset.reply = '';
          reply.dataset.author = node.authorName;
          reply.textContent = labels.reply;
          actions.append(reply);
        }
        li.append(body, actions);
        fragment.append(li);
        add(node.children, depth + 1);
      }
    };
    add(commentTree([...items.values()]), 0);
    list.replaceChildren(fragment);
    root.querySelector<HTMLElement>('[data-empty]')!.hidden = total > 0;
    root.querySelector<HTMLElement>('[data-total]')!.textContent = `${total} ${locale === 'zh-CN' ? '条评论' : 'comments'}`;
  }

  async function load(reset = false) {
    more.disabled = true;
    more.textContent = labels.loading;
    listStatus.textContent = '';
    try {
      const res = await fetch(`${endpoint}${!reset && next ? `?after=${encodeURIComponent(next)}` : ''}`);
      if (!res.ok) throw new Error();
      const { data } = await res.json();
      if (reset) items.clear();
      for (const comment of data.items) items.set(comment.id, comment);
      total = data.total;
      next = data.next;
      loaded = true;
      paint();
      more.hidden = !next;
    } catch {
      listStatus.textContent = labels.loadError;
      more.hidden = false;
    } finally {
      more.disabled = false;
      more.textContent = labels.load;
    }
  }
  more.addEventListener('click', () => void load(!loaded));
  root.addEventListener('click', async event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-vote],button[data-reply]');
    if (!button || button.disabled) return;
    const row = button.closest<HTMLElement>('[data-comment-id]')!;
    if (button.hasAttribute('data-reply') && form) {
      (form.elements.namedItem('parentId') as HTMLInputElement).value = row.dataset.commentId!;
      const context = form.querySelector<HTMLElement>('[data-reply-context]')!;
      context.hidden = false;
      const link = context.querySelector<HTMLAnchorElement>('[data-parent-link]')!;
      link.textContent = `${labels.replying}${button.dataset.author}`;
      link.href = `#comment-${row.dataset.commentId}`;
      form.querySelector<HTMLTextAreaElement>('textarea')!.focus();
      return;
    }
    const comment = items.get(row.dataset.commentId!);
    if (!comment) return;
    const buttons = row.querySelectorAll<HTMLButtonElement>('[data-vote]');
    buttons.forEach(control => { control.disabled = true; });
    listStatus.textContent = '';
    try {
      const res = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-EmDash-Request': '1' },
        body: JSON.stringify({ commentId: comment.id, direction: comment.vote === button.dataset.vote ? 'clear' : button.dataset.vote }),
      });
      if (!res.ok) { listStatus.textContent = res.status === 429 ? labels.limited : labels.voteError; return; }
      const { data } = await res.json();
      Object.assign(comment, data);
      buttons.forEach(control => {
        control.setAttribute('aria-pressed', String(comment.vote === control.dataset.vote));
        control.querySelector('[data-count]')!.textContent = String(comment[control.dataset.vote as 'up' | 'down']);
      });
    } catch { listStatus.textContent = labels.voteError; }
    finally { buttons.forEach(control => { control.disabled = false; }); }
  });
  const cancel = () => {
    if (!form) return;
    (form.elements.namedItem('parentId') as HTMLInputElement).value = '';
    form.querySelector<HTMLElement>('[data-reply-context]')!.hidden = true;
  };
  form?.querySelector('[data-cancel]')?.addEventListener('click', cancel);
  form?.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    if (submit.disabled) return;
    const status = form.querySelector<HTMLElement>('[data-form-status]')!;
    const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
    if (!values.parentId) delete values.parentId;
    if (form.dataset.userName) values.authorName = form.dataset.userName;
    if (form.dataset.userEmail) values.authorEmail = form.dataset.userEmail;
    if (values['cf-turnstile-response']) values.turnstileToken = values['cf-turnstile-response'];
    submit.disabled = true;
    submit.textContent = labels.submitting;
    status.textContent = '';
    try {
      const res = await fetch(`/_emdash/api/comments/posts/${encodeURIComponent(contentId)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-EmDash-Request': '1' },
        body: JSON.stringify(values),
      });
      const result = await res.json();
      if (!res.ok) {
        status.textContent = res.status === 429 ? labels.limited : labels.error;
        return;
      }
      const approved = result.data?.status === 'approved';
      status.textContent = approved ? labels.published : labels.pending;
      form.querySelector<HTMLTextAreaElement>('textarea')!.value = '';
      cancel();
      if (approved && result.data.id) {
        // 单条获取新评论，保留已加载的其他页与父节点。
        try {
          const updated = await fetch(`${endpoint}?commentId=${encodeURIComponent(result.data.id)}`);
          if (!updated.ok) throw new Error();
          const { data } = await updated.json();
          data.items.forEach((item: Comment) => items.set(item.id, item));
          total = data.total;
          paint();
          document.getElementById(`comment-${result.data.id}`)?.scrollIntoView({ block: 'center' });
        } catch { listStatus.textContent = labels.loadError; }
      }
    } catch { status.textContent = labels.error; }
    finally {
      (window as typeof window & { turnstile?: { reset: () => void } }).turnstile?.reset();
      submit.disabled = false;
      submit.textContent = labels.submit;
    }
  });
  await load(true);
}
document.querySelectorAll<HTMLElement>('[data-blog-comments]').forEach(root => void initComments(root));
