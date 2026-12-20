'use strict';
const $ = (s) => document.querySelector(s);
const PAGE = 100;

const state = {
  rules: [], drives: [], target: null, scanning: false,
  result: null, q: '', risk: 'all', cat: null,
  shown: { del: PAGE, keep: PAGE }, selected: new Set(), open: new Set(), removed: new Set(),
  scannedAt: 0,
  cache: new Map() // 每个磁盘/文件夹各自的扫描结果：path -> 视图状态
};

// 把当前磁盘的扫描结果存起来，切回来时恢复
function saveView() {
  if (!state.target || !state.result) return;
  state.cache.set(state.target.path, {
    result: state.result, selected: state.selected, removed: state.removed, open: state.open,
    cat: state.cat, shown: state.shown, scannedAt: state.scannedAt
  });
}
function loadView(path) {
  const v = state.cache.get(path);
  state.result = v ? v.result : null;
  state.selected = v ? v.selected : new Set();
  state.removed = v ? v.removed : new Set();
  state.open = v ? v.open : new Set();
  state.cat = v ? v.cat : null;
  state.shown = v ? v.shown : { del: PAGE, keep: PAGE };
  state.scannedAt = v ? v.scannedAt : 0;
  return !!v;
}
function showView() {
  $('#progressBox').hidden = true;
  if (state.result) {
    $('#emptyState').hidden = true; $('#results').hidden = false; renderResults();
    $('#q').value = state.q;
  } else {
    $('#results').hidden = true; $('#emptyState').hidden = false;
  }
}
function fmtTime(ms) { return new Date(ms).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' }); }

// ---------- 工具函数 ----------
function fmtSize(n) {
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB', 'PB']; let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)) + ' ' + u[i];
}
const fmtNum = (n) => n.toLocaleString('zh-CN');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const baseName = (p) => p.split(/[\\/]/).filter(Boolean).pop() || p;
const dirName = (p) => { const i = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')); return i > 0 ? p.slice(0, i) : p; };
const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
function fmtDate(ms) { if (!ms) return '未知'; const d = new Date(ms); return d.toLocaleString('zh-CN', { hour12: false }); }
function fmtDuration(ms) { const s = Math.round(ms / 1000); return s < 60 ? s + ' 秒' : Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒'; }

let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 4000); }

// ---------- 磁盘列表 ----------
async function loadDrives() {
  $('#driveList').innerHTML = '<div class="muted small" style="padding:8px">正在读取磁盘…</div>';
  state.drives = await window.api.listDrives();
  renderDrives();
  if (!state.target && state.drives.length) selectTarget(state.drives.find((d) => d.system) || state.drives[0]);
}

function renderDrives() {
  const el = $('#driveList');
  if (!state.drives.length) { el.innerHTML = '<div class="muted small" style="padding:8px">没有找到磁盘</div>'; return; }
  el.innerHTML = state.drives.map((d, i) => {
    const used = d.total - d.free; const pct = d.total ? Math.round(used / d.total * 100) : 0;
    const sel = state.target && state.target.path === d.path;
    const lbl = d.label || (d.system ? '系统盘' : d.type === 'removable' ? '移动磁盘' : d.type === 'network' ? '网络驱动器' : '本地磁盘');
    return `<button class="drive" role="option" aria-selected="${sel}" data-i="${i}" title="${esc(d.path)}">
      <span class="ico">${icon(d.type === 'removable' ? 'usb' : 'drive')}</span>
      <span class="drive-name">${esc(d.id)} <span class="lbl">${esc(lbl)}</span></span>
      <span class="usage ${pct >= 90 ? 'hot' : ''}" aria-hidden="true"><span style="width:${pct}%"></span></span>
      <span class="drive-meta">可用 ${fmtSize(d.free)} · 共 ${fmtSize(d.total)}</span>
    </button>`;
  }).join('');
}

function selectTarget(t) {
  if (state.scanning) return;
  if (!state.target || state.target.path !== t.path) {
    saveView();
    loadView(t.path);
    state.target = t;
    showView();
  } else {
    state.target = t;
  }
  renderDrives();
  const isDrive = !!t.total;
  $('#targetTitle').textContent = isDrive ? `${t.id} ${t.label || (t.system ? '系统盘' : '本地磁盘')}` : baseName(t.path);
  $('#targetSub').textContent = isDrive
    ? `已用 ${fmtSize(t.total - t.free)}，可用 ${fmtSize(t.free)}，共 ${fmtSize(t.total)}${t.fs ? ' · ' + t.fs : ''}`
    : t.path;
  if (state.scannedAt) $('#targetSub').textContent += ` · 扫描于 ${fmtTime(state.scannedAt)}`;
  $('#btnScan').disabled = false;
  setScanBtn(false);
}

function setScanBtn(scanning) {
  const b = $('#btnScan');
  b.className = 'btn ' + (scanning ? 'btn-stop' : 'btn-primary');
  b.innerHTML = scanning ? `${icon('stop')}<span>停止扫描</span>` : `${icon('scan')}<span>${state.result ? '重新扫描' : '开始扫描'}</span>`;
}

// ---------- 扫描 ----------
async function startScan() {
  if (state.scanning) { await window.api.cancelScan(); return; }
  if (!state.target) return;
  state.scanning = true; state.result = null; state.cache.delete(state.target.path);
  state.selected.clear(); state.open.clear(); state.removed.clear(); state.cat = null;
  state.shown = { del: PAGE, keep: PAGE };
  setScanBtn(true);
  $('#emptyState').hidden = true; $('#results').hidden = true; $('#progressBox').hidden = false;
  $('#pgCount').textContent = '正在准备…'; $('#pgPath').textContent = '';
  document.querySelectorAll('.drive, #btnPickFolder').forEach((b) => (b.disabled = true));
  await window.api.startScan(state.target.path);
}

window.api.onProgress((m) => {
  if (!state.scanning) return;
  $('#pgCount').textContent = `已扫描 ${fmtNum(m.files)} 个文件 · ${fmtSize(m.bytes)}`;
  $('#pgPath').textContent = m.current;
});

function endScan() {
  state.scanning = false;
  $('#progressBox').hidden = true;
  document.querySelectorAll('.drive, #btnPickFolder').forEach((b) => (b.disabled = false));
  setScanBtn(false);
}

window.api.onDone((m) => {
  endScan();
  state.result = m;
  state.scannedAt = Date.now();
  saveView();
  selectTarget(state.target); // 刷新标题里的扫描时间
  setScanBtn(false);
  $('#results').hidden = false;
  renderResults();
  if (m.cancelled) toast('扫描已停止，下面是已扫描部分的结果');
});
window.api.onError((m) => {
  endScan();
  $('#emptyState').hidden = false;
  toast('扫描失败：' + m.message);
});

// ---------- 结果 ----------
function renderResults() {
  const r = state.result; const R = state.rules;
  $('#kDel').textContent = fmtSize(r.totals.del.size);
  $('#kDelSub').textContent = `低风险 ${fmtSize(r.totals.low.size)} · 需确认 ${fmtSize(r.totals.mid.size)}`;
  $('#kKeep').textContent = fmtSize(r.totals.keep.size);
  $('#kKeepSub').textContent = `${fmtNum(r.totals.keep.count)} 个文件`;
  $('#kFiles').textContent = fmtNum(r.files);
  $('#kFilesSub').textContent = `${fmtNum(r.dirs)} 个文件夹 · 用时 ${fmtDuration(r.elapsed)}`;
  $('#kDenied').textContent = fmtNum(r.denied) + ' 个文件夹';
  $('#kDeniedSub').textContent = r.denied ? '以管理员身份运行可扫描更多' : '全部可访问';

  // 按类型汇总（可删除部分）
  const cats = r.byRule.map((b, i) => ({ ...b, i })).filter((b) => b.size > 0 && R[b.i].kind === 'del').sort((a, b) => b.size - a.size).slice(0, 12);
  $('#cats').innerHTML = cats.length ? cats.map((c) =>
    `<button class="cat" data-cat="${c.i}" aria-pressed="${state.cat === c.i}" title="只看这一类">${esc(shortWhat(R[c.i].what))} <b>${fmtSize(c.size)}</b></button>`).join('') : '';

  $('#footNote').textContent = `列表按大小显示每类最大的 ${fmtNum(Math.max(r.del.length, r.keep.length))} 个文件；顶部合计包含全部 ${fmtNum(r.files)} 个文件。`;
  renderLists();
}
function shortWhat(s) { return s.replace(/（.*?）|：.*$/g, '').trim(); }

function filtered(kind) {
  const R = state.rules; const q = state.q.trim().toLowerCase();
  return state.result[kind].filter(([p, , , ri]) => {
    if (state.removed.has(p)) return false;
    if (kind === 'del' && state.risk !== 'all' && R[ri].risk !== state.risk) return false;
    if (kind === 'del' && state.cat !== null && ri !== state.cat) return false;
    if (q && !p.toLowerCase().includes(q)) return false;
    return true;
  });
}

function renderLists() {
  for (const kind of ['del', 'keep']) {
    const items = filtered(kind);
    const max = items.length ? items[0][1] : 1;
    const shown = items.slice(0, state.shown[kind]);
    const el = $(kind === 'del' ? '#listDel' : '#listKeep');
    el.innerHTML = shown.length ? shown.map((it) => rowHtml(kind, it, max)).join('')
      : `<div class="list-empty">${state.q || state.cat !== null || state.risk !== 'all' ? '没有符合筛选条件的文件' : kind === 'del' ? '没有找到可删除的文件' : '没有不可删除的文件'}</div>`;
    const more = $(kind === 'del' ? '#moreDel' : '#moreKeep');
    more.hidden = items.length <= state.shown[kind];
    more.textContent = `显示更多（还有 ${fmtNum(items.length - state.shown[kind])} 个）`;
  }
  updateBulk();
}

function rowHtml(kind, [p, size, mtime, ri], max) {
  const rule = state.rules[ri];
  const sel = state.selected.has(p); const open = state.open.has(p);
  const pct = Math.max(2, Math.round(size / max * 100));
  const tag = kind === 'del'
    ? (rule.risk === 'low' ? `<span class="tag tag-low">${icon('check')}低风险</span>` : `<span class="tag tag-mid">${icon('info')}需确认</span>`)
    : `<span class="tag tag-keep">${icon('lock')}保留</span>`;
  const tipTag = rule.tip && kind === 'keep' ? `<span class="tag tag-tip" title="点击查看安全的处理办法">${icon('info')}有办法</span>` : '';
  const enc = encodeURIComponent(p);
  return `<div class="tr row k-${kind} ${sel ? 'sel' : ''} ${open ? 'open' : ''}" role="row" data-p="${enc}" data-kind="${kind}" tabindex="0" aria-expanded="${open}">
    <span role="cell">${kind === 'del' ? `<input type="checkbox" class="chk" ${sel ? 'checked' : ''} aria-label="选择 ${esc(baseName(p))}">` : ''}</span>
    <span role="cell" class="size">${fmtSize(size)}<span class="sizebar"><i style="width:${pct}%"></i></span></span>
    <span role="cell" class="file"><div class="fname" title="${esc(baseName(p))}">${esc(baseName(p))}</div><div class="fpath" title="${esc(p)}">${esc(dirName(p))}</div></span>
    <span role="cell" class="what">${esc(rule.what)}</span>
    <span role="cell" class="impact">${esc(rule.impact)}</span>
    <span role="cell" class="cell-tags">${tag}${tipTag}</span>
    <span role="cell" class="acts">
      <button class="icon-btn act-reveal" aria-label="打开所在位置" title="打开所在位置">${icon('open')}</button>
      ${kind === 'del' ? `<button class="icon-btn danger act-trash" aria-label="移到回收站" title="移到回收站">${icon('trash')}</button>` : ''}
    </span>
    ${rule.tip ? `<div class="tip"><b>建议做法：</b>${esc(rule.tip)}</div>` : ''}
    <div class="meta">完整路径：<span class="mono">${esc(p)}</span>　·　修改时间：${fmtDate(mtime)}　·　精确大小：${fmtNum(size)} 字节</div>
  </div>`;
}

function updateBulk() {
  const n = state.selected.size;
  $('#bulkBar').hidden = n === 0;
  if (n) {
    const sz = state.result.del.filter(([p]) => state.selected.has(p)).reduce((a, [, s]) => a + s, 0);
    $('#bulkInfo').textContent = `已选 ${n} 项，共 ${fmtSize(sz)}`;
  }
  const visible = filtered('del').slice(0, state.shown.del);
  const chk = $('#chkAll');
  chk.checked = visible.length > 0 && visible.every(([p]) => state.selected.has(p));
  chk.indeterminate = !chk.checked && visible.some(([p]) => state.selected.has(p));
}

// ---------- 删除到回收站 ----------
async function confirmTrash(paths) {
  const items = state.result.del.filter(([p]) => paths.includes(p));
  const total = items.reduce((a, [, s]) => a + s, 0);
  const mids = items.filter(([, , , ri]) => state.rules[ri].risk === 'mid').length;
  $('#dlgTitle').textContent = `把 ${items.length} 个文件移到回收站？`;
  $('#dlgBody').textContent = `共 ${fmtSize(total)}。文件会先进入回收站，清空回收站后才会真正释放空间。` +
    (mids ? `其中 ${mids} 个是“需确认”的文件，删除后数据会丢失或需要重新下载，请确认不再需要。` : '');
  $('#dlgList').innerHTML = items.slice(0, 50).map(([p]) => `<li title="${esc(p)}">${esc(p)}</li>`).join('') + (items.length > 50 ? `<li>……等 ${items.length} 个文件</li>` : '');
  const dlg = $('#confirmDlg');
  dlg.returnValue = '';
  dlg.showModal();
  $('#dlgOk').focus();
  await new Promise((res) => dlg.addEventListener('close', res, { once: true }));
  if (dlg.returnValue !== 'ok') return;
  const results = await window.api.trash(items.map(([p]) => p));
  let ok = 0, freed = 0; const fails = [];
  for (const r of results) {
    if (r.ok) { ok++; state.removed.add(r.path); state.selected.delete(r.path); freed += (items.find(([p]) => p === r.path) || [, 0])[1]; }
    else fails.push(r);
  }
  renderLists();
  toast(fails.length
    ? `已移到回收站 ${ok} 个（${fmtSize(freed)}），${fails.length} 个失败：可能正在被使用或需要管理员权限`
    : `已把 ${ok} 个文件（${fmtSize(freed)}）移到回收站，清空回收站即可释放空间`);
}

// ---------- 管理员 ----------
async function renderAdmin() {
  const info = await window.api.appInfo();
  const admin = await window.api.isAdmin();
  const box = $('#adminBox');
  if (info.platform !== 'win32') { box.innerHTML = `<div class="row">${icon('info')}<span>版本 ${esc(info.version)}</span></div>`; return; }
  box.innerHTML = admin
    ? `<div class="row">${icon('shield')}<span>已用管理员权限运行，可以扫描系统文件夹。</span></div>`
    : `<div class="row">${icon('shield')}<span>当前是普通权限，部分系统文件夹无法扫描。</span></div>
       <button class="btn btn-ghost" id="btnAdmin">${icon('shield')}以管理员身份重启</button>`;
  const b = $('#btnAdmin');
  if (b) b.onclick = async () => { const ok = await window.api.relaunchAdmin(); if (!ok) toast('没有获得管理员权限'); };
}

// ---------- 事件 ----------
function bind() {
  $('#driveList').addEventListener('click', (e) => { const b = e.target.closest('.drive'); if (b) selectTarget(state.drives[+b.dataset.i]); });
  $('#btnRefreshDrives').onclick = loadDrives;
  $('#btnPickFolder').onclick = async () => { const p = await window.api.pickFolder(); if (p) selectTarget({ path: p, id: baseName(p) }); };
  $('#btnScan').onclick = startScan;

  let qt;
  $('#q').addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(() => { state.q = e.target.value; state.shown = { del: PAGE, keep: PAGE }; renderLists(); }, 150); });
  document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-checked', x === b));
    state.risk = b.dataset.risk; state.shown.del = PAGE; renderLists();
  }));
  $('#cats').addEventListener('click', (e) => {
    const c = e.target.closest('.cat'); if (!c) return;
    const i = +c.dataset.cat; state.cat = state.cat === i ? null : i; state.shown.del = PAGE;
    document.querySelectorAll('.cat').forEach((x) => x.setAttribute('aria-pressed', +x.dataset.cat === state.cat));
    renderLists();
  });
  document.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => document.getElementById(b.dataset.jump).scrollIntoView()));
  $('#moreDel').onclick = () => { state.shown.del += PAGE * 2; renderLists(); };
  $('#moreKeep').onclick = () => { state.shown.keep += PAGE * 2; renderLists(); };

  const onRow = (e) => {
    const row = e.target.closest('.row'); if (!row) return;
    const p = decodeURIComponent(row.dataset.p);
    if (e.target.closest('.act-reveal')) { window.api.reveal(p); return; }
    if (e.target.closest('.act-trash')) { confirmTrash([p]); return; }
    if (e.target.classList.contains('chk')) {
      e.target.checked ? state.selected.add(p) : state.selected.delete(p);
      row.classList.toggle('sel', e.target.checked); updateBulk(); return;
    }
    if (e.target.closest('a,button,input')) return;
    state.open.has(p) ? state.open.delete(p) : state.open.add(p);
    row.classList.toggle('open'); row.setAttribute('aria-expanded', state.open.has(p));
  };
  for (const id of ['#listDel', '#listKeep']) {
    $(id).addEventListener('click', onRow);
    $(id).addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('row')) { e.preventDefault(); onRow({ target: e.target }); } });
  }
  $('#chkAll').addEventListener('change', (e) => {
    const visible = filtered('del').slice(0, state.shown.del);
    visible.forEach(([p]) => (e.target.checked ? state.selected.add(p) : state.selected.delete(p)));
    renderLists();
  });
  $('#btnClearSel').onclick = () => { state.selected.clear(); renderLists(); };
  $('#btnTrashSel').onclick = () => confirmTrash([...state.selected]);
}

(async () => {
  state.rules = await window.api.getRules();
  bind();
  renderAdmin();
  await loadDrives();
})();
