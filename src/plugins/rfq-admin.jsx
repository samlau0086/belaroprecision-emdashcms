import React, { useCallback, useEffect, useState } from 'react';
import { fetchRfqAttachment } from '../lib/rfq-download.mjs';

const apiBase = '/_emdash/api/plugins/belaro-rfq';
const statuses = [
  ['new', '新询盘'],
  ['in_progress', '处理中'],
  ['quoted', '已报价'],
  ['closed', '已关闭'],
];

async function request(path, options) {
  const response = await fetch(`${apiBase}/${path}`, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options?.headers || {}),
      'X-EmDash-Request': '1',
      ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok) throw new Error(payload?.error || `HTTP ${response.status}`);
  return payload;
}

function formatDate(value) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function RfqAdminPage() {
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState('');
  const [nextCursor, setNextCursor] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState('');
  const [downloading, setDownloading] = useState(false);

  const downloadAttachment = async item => {
    setDownloading(true);
    setError('');
    try {
      const blob = await fetchRfqAttachment(item.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = item.data.attachment.originalName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError('附件下载失败，请检查登录状态、权限或附件是否已迁移。');
    } finally {
      setDownloading(false);
    }
  };

  const load = useCallback(async (next = '') => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (next) params.set('cursor', next);
      const result = await request(`submissions${params.size ? `?${params}` : ''}`);
      setItems(result.items || []);
      setCursor(next);
      setNextCursor(result.hasMore ? result.cursor || '' : '');
    } catch {
      setError('询盘加载失败，请确认当前账号有插件管理权限后重试。');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => { load(); }, [load]);

  const updateStatus = async (item, status) => {
    setSavingId(item.id);
    setError('');
    try {
      const result = await request(`updateSubmission?id=${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setItems(current => current.map(row => row.id === item.id ? result.item : row));
      setSelected(result.item);
    } catch {
      setError('状态更新失败，请重试。');
    } finally {
      setSavingId('');
    }
  };

  const visibleItems = items.filter(({ data }) => {
    const term = search.trim().toLocaleLowerCase();
    return !term || [data.name, data.email, data.company, data.country]
      .some(value => String(value || '').toLocaleLowerCase().includes(term));
  });

  return (
    <main className="rfq-admin">
      <header className="rfq-heading">
        <div>
          <h1>RFQ 询盘</h1>
          <p>查看客户需求、更新处理状态并下载私有图纸。</p>
        </div>
        <button type="button" onClick={() => load(cursor)} disabled={loading}>刷新</button>
      </header>
      <section className="rfq-toolbar" aria-label="询盘筛选">
        <label>
          状态
          <select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
            <option value="">全部状态</option>
            {statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="rfq-search">
          搜索当前页
          <input value={search} onChange={event => setSearch(event.target.value)} placeholder="姓名、邮箱、公司或国家" />
        </label>
        <span className="rfq-count">{visibleItems.length} 条</span>
      </section>
      {error && <p className="rfq-error" role="alert">{error}</p>}
      <div className="rfq-table-wrap">
        <table>
          <thead><tr><th>收到时间</th><th>客户</th><th>公司</th><th>国家/地区</th><th>需求</th><th>状态</th><th>通知</th></tr></thead>
          <tbody>
            {loading
              ? <tr><td colSpan="7">正在加载…</td></tr>
              : visibleItems.length
                ? visibleItems.map(item => <tr key={item.id} onClick={() => setSelected(item)} tabIndex="0" onKeyDown={event => event.key === 'Enter' && setSelected(item)}>
                    <td>{formatDate(item.data.createdAt)}</td>
                    <td><strong>{item.data.name}</strong><br /><span>{item.data.email}</span></td>
                    <td>{item.data.company}</td>
                    <td>{item.data.country || '-'}</td>
                    <td>{[item.data.process, item.data.material, item.data.quantity].filter(Boolean).join(' · ') || '-'}</td>
                    <td><span className={`rfq-status rfq-status-${item.data.status}`}>{statuses.find(([value]) => value === item.data.status)?.[1] || item.data.status}</span></td>
                    <td>{({ sent: '已发送', failed: '发送失败', not_configured: '未配置', pending: '处理中' })[item.data.notificationStatus] || '-'}</td>
                  </tr>)
                : <tr><td colSpan="7">暂无匹配询盘</td></tr>}
          </tbody>
        </table>
      </div>
      <nav className="rfq-pagination" aria-label="询盘分页">
        <button type="button" disabled={!cursor || loading} onClick={() => load('')}>首页</button>
        <button type="button" disabled={!nextCursor || loading} onClick={() => load(nextCursor)}>下一页</button>
      </nav>
      {selected && (
        <div className="rfq-modal-backdrop" role="presentation" onMouseDown={event => event.target === event.currentTarget && setSelected(null)}>
          <section className="rfq-detail" role="dialog" aria-modal="true" aria-labelledby="rfq-detail-title">
            <header><h2 id="rfq-detail-title">询盘详情</h2><button type="button" aria-label="关闭" onClick={() => setSelected(null)}>关闭</button></header>
            <dl>
              {[
                ['姓名', selected.data.name], ['邮箱', selected.data.email], ['公司', selected.data.company],
                ['国家/地区', selected.data.country], ['电话', [selected.data.phoneCountryCode, selected.data.phone].filter(Boolean).join(' ')],
                ['加工工艺', selected.data.process], ['材料', selected.data.material], ['预计数量', selected.data.quantity],
                ['公差 / 要求', selected.data.tolerance], ['所需文件', (selected.data.documents || []).join(', ')],
                ['项目详情', selected.data.details], ['收到时间', formatDate(selected.data.createdAt)],
                ['邮件通知', ({ sent: '已发送', failed: '发送失败', not_configured: '未配置收件人或邮件服务', pending: '处理中' })[selected.data.notificationStatus] || '-'],
              ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '-'}</dd></div>)}
            </dl>
            {selected.data.attachment && <button type="button" className="rfq-download" disabled={downloading} onClick={() => downloadAttachment(selected)}>{downloading ? '正在下载…' : `下载图纸：${selected.data.attachment.originalName}（${Math.ceil(selected.data.attachment.size / 1024)} KB）`}</button>}
            <label className="rfq-status-control">处理状态
              <select value={selected.data.status} disabled={savingId === selected.id} onChange={event => updateStatus(selected, event.target.value)}>
                {statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </section>
        </div>
      )}
      <style>{`
        .rfq-admin{padding:24px;max-width:1440px;color:#202a35}.rfq-heading,.rfq-toolbar,.rfq-detail header,.rfq-pagination{display:flex;align-items:center;justify-content:space-between;gap:16px}.rfq-heading h1{margin:0;font-size:24px}.rfq-heading p{margin:6px 0 0;color:#637080}.rfq-admin button,.rfq-admin select,.rfq-admin input{font:inherit}.rfq-admin button{border:1px solid #cbd3dc;border-radius:4px;background:#fff;padding:8px 12px;cursor:pointer}.rfq-admin button:disabled{opacity:.5;cursor:default}.rfq-toolbar{justify-content:flex-start;margin:24px 0 12px;padding:12px 0;border-block:1px solid #e0e5ea}.rfq-toolbar label,.rfq-status-control{display:grid;gap:5px;font-size:13px;color:#586575}.rfq-toolbar select,.rfq-toolbar input,.rfq-status-control select{min-height:36px;border:1px solid #cbd3dc;border-radius:4px;padding:6px 9px;background:#fff;color:#202a35}.rfq-search input{width:min(340px,50vw)}.rfq-count{margin-left:auto;color:#637080;font-size:13px}.rfq-table-wrap{overflow:auto;border:1px solid #e0e5ea;border-radius:4px}.rfq-admin table{width:100%;border-collapse:collapse;text-align:left;font-size:13px}.rfq-admin th,.rfq-admin td{padding:11px 12px;border-bottom:1px solid #e8ebef;white-space:nowrap}.rfq-admin th{background:#f5f7f9;color:#526071;font-weight:600}.rfq-admin tbody tr[tabindex]{cursor:pointer}.rfq-admin tbody tr[tabindex]:hover{background:#f7fafc}.rfq-admin td span{color:#667383}.rfq-status{display:inline-block;border-radius:3px;padding:4px 7px;background:#eef2f5;color:#3e4a56!important}.rfq-status-new{background:#fff3db;color:#8b5900!important}.rfq-status-in_progress{background:#e6f2ff;color:#145a91!important}.rfq-status-quoted{background:#e6f5ed;color:#17643a!important}.rfq-error{color:#a12828}.rfq-pagination{justify-content:flex-end;padding:14px 0}.rfq-modal-backdrop{position:fixed;inset:0;z-index:1000;background:#10192388;display:grid;place-items:center;padding:20px}.rfq-detail{width:min(760px,100%);max-height:min(90vh,900px);overflow:auto;background:#fff;border-radius:6px;padding:22px;box-shadow:0 16px 50px #10192344}.rfq-detail h2{margin:0;font-size:20px}.rfq-detail dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 20px;margin:18px 0}.rfq-detail dl>div{padding:10px 0;border-bottom:1px solid #e8ebef;min-width:0}.rfq-detail dt{color:#657181;font-size:12px}.rfq-detail dd{margin:5px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}.rfq-detail dl>div:nth-child(11){grid-column:1/-1}.rfq-download{display:inline-block;margin:8px 0 18px;color:#155f91}.rfq-status-control{max-width:220px}@media(max-width:700px){.rfq-admin{padding:16px}.rfq-toolbar{align-items:stretch;flex-wrap:wrap}.rfq-search{flex:1}.rfq-search input{width:100%}.rfq-detail dl{grid-template-columns:1fr}.rfq-detail dl>div:nth-child(11){grid-column:auto}}
      `}</style>
    </main>
  );
}

export const pages = { '/inquiries': RfqAdminPage };
