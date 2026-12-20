// ============================================================
//  نظام إجازات المصنع 2027 — الواجهة الرئيسية
//  نفس مشروع Firebase ونفس مسارات الداتا القديمة، بدون ترحيل.
// ============================================================
import {
  initializeApp, getDatabase, ref, get, set, update, remove, push, onValue,
  runTransaction, query, orderByKey, limitToLast,
  getAuth, setPersistence, browserSessionPersistence,
  signInWithEmailAndPassword, signOut, onAuthStateChanged
} from './firebase-sdk.js';
import { CONFIG as C } from './config.js';

const fbApp = initializeApp(C.firebase);
const db = getDatabase(fbApp);
const auth = getAuth(fbApp);
const persistReady = setPersistence(auth, browserSessionPersistence).catch(() => {});
const P = C.paths;

/* ---------- ثوابت ---------- */
const ST = {
  SUP: 'في انتظار موافقة المشرف',
  HEAD: 'في انتظار موافقة رئيس القسم',
  APPROVED: 'معتمد',
  DONE: 'تم تنفيذ الإجازة',
  REJ_HEAD: 'مرفوض من رئيس القسم',
  rejSup: n => `مرفوض من المشرف (${n})`
};
const ROLE_LABEL = { admin: 'الإدارة', supervisor: 'المشرف', head: 'رئيس القسم' };
const ACCESS = {
  dashboard: null, apply: null, calendar: null,
  supervisor: ['supervisor', 'admin'], head: ['head', 'admin'],
  records: ['admin'], employees: ['admin'], reports: ['admin'], tools: ['admin']
};
const TITLES = {
  dashboard: 'لوحة المؤشرات', apply: 'تقديم طلب إجازة', calendar: 'تقويم الإجازات',
  supervisor: 'طلبات المشرف', head: 'اعتماد رئيس القسم',
  records: 'الإجازات المعتمدة والمرفوضة', employees: 'قائمة العاملين', reports: 'التقارير والطباعة', tools: 'أدوات الإدارة'
};
const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  apply: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11v6M9 14h6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  supervisor: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 11l2 2 4-4"/>',
  head: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  records: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 13l2 2 4-4"/>',
  employees: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14a5 5 0 0 1 5 5"/>',
  reports: '<path d="M6 9V3h12v6"/><rect x="6" y="14" width="12" height="7" rx="1"/><path d="M6 17H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/>',
  tools: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'
};

/* ---------- الحالة ---------- */
const S = { emps: [], reqs: [], audit: [], role: null, view: null, loaded: { emps: false, reqs: false }, online: null };
const todayISO = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth(), d.getDate()); };
const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const F = {
  lookupFp: '', appFp: '',
  ex: { q: '', type: '', month: '', limit: 100 },
  rec: { filter: 'all', q: '', limit: 150 },
  empQ: '', supPick: {},
  rp: { tab: 'balance', sort: 'name', kind: 'leaves', status: 'done', from: todayISO().slice(0, 7), to: todayISO().slice(0, 7) },
  queue: (() => { try { return JSON.parse(localStorage.getItem('printQueue') || '[]'); } catch (e) { return []; } })(),
  cal: { y: new Date().getFullYear(), m: new Date().getMonth(), sel: todayISO() }
};

/* ---------- أدوات عامة ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const norm = v => String(v ?? '').trim().replace(/[٠-٩]/g, d => AR_DIGITS.indexOf(d)).replace(/\s+/g, ' ');
const num = v => Number(v) || 0;
const fmt = n => { n = Number(n) || 0; return Number.isInteger(n) ? String(n) : String(+n.toFixed(2)); };
const isRej = r => String(r.status || '').includes('مرفوض');
const isPending = r => String(r.status || '').includes('انتظار');
const cmpStr = (a, b) => String(a ?? '').localeCompare(String(b ?? ''));
const byStartDesc = (a, b) => cmpStr(b.start, a.start) || cmpStr(b.key, a.key);
const findEmp = fp => S.emps.find(e => norm(e.fingerprint) === norm(fp));
const deductKind = type => C.noDeductTypes.includes(type) ? null : (type === 'مرحل' ? 'carriedBalance' : 'totalBalance');
const nowAr = ts => new Date(ts).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });

function computeDays(type, start, end) {
  if (C.halfDayTypes.includes(type)) return 0.5;
  if (C.permitTypes.includes(type) || type === 'مأمورية') return 0;
  if (!start || !end) return null;
  const d = Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1;
  return d >= 1 ? d : null;
}
const monthOf = d => String(d || '').slice(0, 7);
// عدد أذونات العامل في الشهر (المعتمدة والمنفذة + الطلب نفسه لو متحدد بمفتاحه)
const permitsInMonth = (fp, month, selfKey) => S.reqs.filter(r => norm(r.fingerprint) === norm(fp) && C.permitTypes.includes(r.type) && monthOf(r.start) === month && (r.key === selfKey || r.status === ST.DONE || r.status === ST.APPROVED)).length;
const unpaidInMonth = (fp, month, selfKey) => S.reqs.filter(r => norm(r.fingerprint) === norm(fp) && C.unpaidTypes.includes(r.type) && monthOf(r.start) === month && (r.key === selfKey || r.status === ST.DONE || r.status === ST.APPROVED)).reduce((s, r) => s + num(r.daysCount), 0);
// تفصيل الرصيد المتبقي: عارضة وسنوي (حسب الحصة) والباقي اعتيادي
function balanceBreakdown(emp) {
  const T = Math.max(0, num(emp.totalBalance));
  const mine = S.reqs.filter(r => norm(r.fingerprint) === norm(emp.fingerprint) && r.status === ST.DONE && String(r.start) >= C.quota.from);
  const used = t => mine.filter(r => r.type === t).reduce((s, r) => s + num(r.daysCount), 0);
  const casualUsed = used('إجازة عارضة'), annualUsed = used('إجازة سنوية');
  const casual = Math.min(Math.max(0, C.quota.casual - casualUsed), T);
  const annual = Math.min(Math.max(0, C.quota.annual - annualUsed), T - casual);
  const regular = Math.max(0, T - casual - annual);
  const halfCount = mine.filter(r => r.type === 'نصف يوم').length;
  return { total: T, casual, annual, regular, casualUsed, annualUsed, halfCount, halfDays: halfCount * 0.5 };
}
const monthLabel = m => { const [y, mo] = String(m).split('-'); return `<bdi dir="ltr">${mo} / ${y}</bdi>`; };
function* eachDay(s, e, cap = 62) {
  let t = Date.parse(s); const end = Date.parse(e);
  if (isNaN(t) || isNaN(end)) return;
  for (let i = 0; t <= end && i < cap; i++, t += 864e5) yield new Date(t).toISOString().slice(0, 10);
}

function toast(msg, kind = 'ok') {
  const t = document.createElement('div');
  t.className = 'toast ' + kind; t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.classList.add('out'), 3200);
  setTimeout(() => t.remove(), 3700);
}

function dialog({ title = '', html = '', buttons = [{ label: 'حسناً', value: true, cls: 'btn-primary' }], dismissible = true, init }) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><h3>${esc(title)}</h3><div class="modal-body">${html}</div><div class="modal-actions">${
      buttons.map((b, i) => `<button type="button" class="btn ${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
    const onKey = e => { if (e.key === 'Escape' && dismissible) close(null); };
    const close = v => { wrap.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    wrap.addEventListener('mousedown', e => { if (e.target === wrap && dismissible) close(null); });
    wrap.addEventListener('click', e => {
      const b = e.target.closest('button[data-i]'); if (!b) return;
      const btn = buttons[+b.dataset.i];
      if (btn.onClick && btn.onClick(wrap, close) === false) return;
      close(btn.value);
    });
    document.addEventListener('keydown', onKey);
    $('#modal-root').append(wrap);
    init?.(wrap, close);
  });
}
const confirmBox = (msg, { danger = false, okLabel = 'تأكيد', title = 'تأكيد' } = {}) =>
  dialog({
    title, html: `<p>${esc(msg).replace(/\n/g, '<br>')}</p>`,
    buttons: [{ label: 'إلغاء', value: false, cls: 'btn-ghost' }, { label: okLabel, value: true, cls: danger ? 'btn-bad' : 'btn-primary' }]
  }).then(v => v === true);

async function act(fn, okMsg) {
  try { await fn(); if (okMsg) toast(okMsg); return true; }
  catch (e) {
    console.error(e);
    const denied = String(e?.code || e?.message || '').toUpperCase().includes('PERMISSION');
    toast(denied ? 'العملية غير مسموحة — سجّل الدخول من جديد' : 'حصل خطأ: ' + (e?.message || 'حاول مرة تانية'), 'err');
    return false;
  }
}
function audit(action, detail = {}) {
  if (!S.role) return;
  const clean = {};
  for (const [k, v] of Object.entries(detail)) if (v !== undefined && v !== null) clean[k] = String(v);
  push(ref(db, P.audit), { ts: Date.now(), role: S.role, action, ...clean }).catch(() => {});
}

function downloadFile(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 600);
}
const csvCell = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
const downloadCSV = (name, rows) => downloadFile(name, '\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
const REQ_CSV_HEAD = ['رقم الطلب', 'اسم العامل', 'رقم البصمة', 'نوع الإجازة', 'من', 'إلى', 'عدد الأيام', 'الحالة', 'المشرف', 'ملاحظات'];
const reqCSVRow = r => [r.id, r.name, r.fingerprint, r.type, r.start, r.end, r.daysCount, r.status, r.supervisorName, r.notes || ''];

async function downloadBackup(tag = 'backup') {
  const [e, r] = await Promise.all([get(ref(db, P.employees)), get(ref(db, P.requests))]);
  downloadFile(`odafactory-${tag}-${todayISO()}.json`, JSON.stringify({ [P.employees]: e.val(), [P.requests]: r.val() }, null, 1), 'application/json');
}

/* ---------- قوالب مشتركة ---------- */
function badge(status) {
  const s = String(status || ''); let c = 'b-wait', t = s;
  if (s === ST.DONE) { c = 'b-ok'; t = 'منفذة'; }
  else if (s === ST.APPROVED) { c = 'b-info'; t = 'معتمدة — بانتظار التنفيذ'; }
  else if (s.includes('مرفوض')) c = 'b-bad';
  return `<span class="badge ${c}">${esc(t)}</span>`;
}
const period = r => r.start === r.end ? `<bdi>${esc(r.start)}</bdi>` : `من <bdi>${esc(r.start)}</bdi> إلى <bdi>${esc(r.end)}</bdi>`;
function table(cols, rows, emptyMsg = 'لا توجد بيانات') {
  if (!rows.length) return `<div class="empty">${esc(emptyMsg)}</div>`;
  return `<div class="tbox"><table class="rt"><thead><tr>${cols.map(c => `<th>${esc(c.h)}</th>`).join('')}</tr></thead><tbody>${
    rows.map(r => `<tr>${cols.map(c => `<td${c.cls ? ` class="${c.cls}"` : ''} data-label="${esc(c.h)}">${c.f(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
const loading = () => `<div class="skeleton">جاري تحميل البيانات…</div>`;
const isLoaded = () => S.loaded.emps && S.loaded.reqs;
const typeOptions = (selected = '') => C.leaveTypes.map(t => `<option value="${esc(t.value)}"${t.value === selected ? ' selected' : ''}>${esc(t.label)}</option>`).join('');
const allTypes = () => [...new Set([...C.leaveTypes.map(t => t.value), ...S.reqs.map(r => r.type)])].filter(Boolean);
function newReqId(extraUsed = new Set()) {
  const used = new Set([...S.reqs.map(r => r.id), ...extraUsed]);
  for (let i = 0; i < 80; i++) { const id = 'REQ-' + (1000 + Math.floor(Math.random() * 9000)); if (!used.has(id)) return id; }
  return 'REQ-' + String(Date.now()).slice(-7);
}
function dupGroups() {
  const m = new Map();
  S.reqs.forEach(r => { const a = m.get(r.id) || []; a.push(r); m.set(r.id, a); });
  return [...m.values()].filter(a => a.length > 1);
}

/* ============================================================
   الصفحات
   ============================================================ */
const VIEWS = {};

/* ---------- لوحة المؤشرات ---------- */
VIEWS.dashboard = {
  mount(el) {
    el.innerHTML = `
      <div class="kpis" id="kpis"></div>
      <div class="grid two" style="margin-top:18px">
        <div class="card">
          <h2>استعلام رصيد وإجازات عامل</h2>
          <div class="sub">اكتب رقم البصمة لعرض الرصيد وتفصيل الإجازات المنفذة.</div>
          <form id="lookupForm" class="row">
            <input id="lookupFp" class="grow" inputmode="numeric" autocomplete="off" placeholder="مثال: 779">
            <button class="btn btn-primary">استعلام</button>
          </form>
          <div id="lookupOut"></div>
        </div>
        <div class="card">
          <h2>الأيام المنفذة حسب النوع</h2>
          <div id="chartType"></div>
          <h2 style="margin-top:20px">الأيام المنفذة حسب الشهر</h2>
          <div id="chartMonth"></div>
        </div>
      </div>
      <div class="card">
        <div class="head-row">
          <div><h2>سجل الإجازات المنفذة</h2><div class="sub" id="exInfo"></div></div>
          <button class="btn btn-ghost btn-sm" data-act="exCsv">⬇ تصدير Excel</button>
        </div>
        <div class="form-grid" style="margin-bottom:14px">
          <div><label>بحث (بصمة / اسم / رقم طلب)</label><input id="exQ" placeholder="ابحث…" value="${esc(F.ex.q)}"></div>
          <div><label>نوع الإجازة</label><select id="exType"><option value="">الكل</option>${typeOptions()}</select></div>
          <div><label>الشهر</label><input id="exMonth" type="month" value="${esc(F.ex.month)}"></div>
          <div style="align-self:end"><button class="btn btn-ghost" data-act="exClear">عرض الكل</button></div>
        </div>
        <div id="exTable"></div>
      </div>
      <div class="card">
        <h2 style="color:var(--bad)">سجل الطلبات المرفوضة</h2>
        <div id="rejTable" style="margin-top:10px"></div>
      </div>`;
  },
  update() {
    if (!isLoaded()) { $('#kpis').innerHTML = loading(); return; }
    const R = S.reqs;
    const kp = [
      ['إجمالي العاملين', S.emps.length, '#0d9488'],
      ['الطلبات المعلقة', R.filter(isPending).length, '#f59e0b'],
      ['معتمدة (بانتظار التنفيذ)', R.filter(r => r.status === ST.APPROVED).length, '#2563eb'],
      ['الإجازات المنفذة', R.filter(r => r.status === ST.DONE).length, '#16a34a'],
      ['الطلبات المرفوضة', R.filter(isRej).length, '#dc2626']
    ];
    $('#kpis').innerHTML = kp.map(([l, v, c]) => `<div class="kpi" style="--c:${c}"><span>${l}</span><b>${v}</b></div>`).join('');
    renderLookup(); renderCharts(); renderExecuted();
    $('#rejTable').innerHTML = table(
      [{ h: 'رقم الطلب', f: r => esc(r.id) }, { h: 'اسم العامل', f: r => esc(r.name) }, { h: 'رقم البصمة', f: r => esc(r.fingerprint) },
       { h: 'نوع الإجازة', f: r => esc(r.type) }, { h: 'الفترة', f: period }, { h: 'عدد الأيام', f: r => `<b>${fmt(r.daysCount)}</b>` },
       { h: 'حالة الرفض', f: r => badge(r.status) }],
      S.reqs.filter(isRej).sort(byStartDesc), 'لا توجد طلبات مرفوضة');
  }
};
function empSummary(emp) {
  const mine = S.reqs.filter(r => norm(r.fingerprint) === norm(emp.fingerprint));
  const done = mine.filter(r => r.status === ST.DONE);
  const by = {}, cnt = { leaves: 0, half: 0, permits: 0, missions: 0, unpaid: 0, unpaidDays: 0 }; let total = 0;
  done.forEach(r => {
    const t = r.type || 'أخرى'; by[t] = by[t] || { c: 0, d: 0 }; by[t].c++; by[t].d += num(r.daysCount); total += num(r.daysCount);
    if (C.halfDayTypes.includes(t)) cnt.half++;
    else if (C.permitTypes.includes(t)) cnt.permits++;
    else if (t === 'مأمورية') cnt.missions++;
    else cnt.leaves++;
    if (t === 'إجازة بالخصم') { cnt.unpaid++; cnt.unpaidDays += num(r.daysCount); }
  });
  const open = mine.filter(r => isPending(r) || r.status === ST.APPROVED).length;
  return { done, by, total, cnt, open };
}
function renderLookup() {
  const out = $('#lookupOut'); if (!out) return;
  if (!F.lookupFp) { out.innerHTML = ''; return; }
  const e = findEmp(F.lookupFp);
  if (!e) { out.innerHTML = `<div class="form-error">رقم البصمة غير موجود في النظام</div>`; return; }
  const { done, by, total, cnt, open } = empSummary(e);
  const bd = balanceBreakdown(e);
  const pills = Object.entries(by).sort((x, y) => y[1].d - x[1].d || y[1].c - x[1].c)
    .map(([t, v]) => `<div class="pill"><b>${esc(t)}:</b> ${C.nonLeaveTypes.includes(t) ? `${v.c} مرة` : `${fmt(v.d)} يوم (${v.c} مرة)`}</div>`).join('')
    || `<div class="muted">لا توجد عمليات منفذة مسجلة لهذا العامل.</div>`;
  const sorted = done.slice().sort(byStartDesc), shown = F.lookupAll ? sorted : sorted.slice(0, 8);
  const rows = shown.map(r => `<div class="mini-row"><bdi>${esc(r.start)}${r.end !== r.start ? ' ← ' + esc(r.end) : ''}</bdi><span>${esc(r.type)}${r.subType ? ' (' + esc(r.subType) + ')' : ''}</span><b>${C.nonLeaveTypes.includes(r.type) ? '—' : fmt(r.daysCount) + ' يوم'}</b></div>`).join('');
  out.innerHTML = `
    <h3 style="margin-top:16px">${esc(e.name)}</h3>
    <div class="muted">بصمة <bdi>${esc(e.fingerprint)}</bdi> · ${esc(e.dept)}</div>
    <div class="stat-tiles">
      <div class="tile hero"><span>الرصيد المتبقي</span><b>${fmt(e.totalBalance)} يوم</b></div>
      <div class="tile t"><span>الرصيد المرحل المتبقي</span><b>${fmt(e.carriedBalance)} يوم</b></div>
      <div class="tile"><span>إجمالي الأيام المنفذة</span><b>${fmt(total)} يوم</b></div>
    </div>
    <div class="stat-tiles row4">
      <div class="tile sm"><span>نصف يوم</span><b>${bd.halfCount} مرة</b></div>
      <div class="tile sm"><span>أذونات</span><b>${cnt.permits}</b><small class="muted">هذا الشهر: ${permitsInMonth(e.fingerprint, monthOf(todayISO()), null)}</small></div>
      <div class="tile sm"><span>مأموريات</span><b>${cnt.missions}</b></div>
      <div class="tile sm"><span>إجازات بالخصم</span><b>${fmt(cnt.unpaidDays)} يوم</b><small class="muted">هذا الشهر: ${fmt(unpaidInMonth(e.fingerprint, monthOf(todayISO()), null))} يوم</small></div>
    </div>
    <div class="bd-box"><div class="bd-title">من الرصيد المتبقي (${fmt(bd.total)} يوم) — كام عارضة وسنوي واعتيادي</div>
      <div class="stat-tiles bk">
        <div class="tile bk-c"><span>عارضة متبقية</span><b>${fmt(bd.casual)} <small>من ${fmt(bd.total)}</small></b><small class="muted">أخد ${fmt(bd.casualUsed)} من ${C.quota.casual}</small></div>
        <div class="tile bk-a"><span>سنوي متبقي</span><b>${fmt(bd.annual)} <small>من ${fmt(bd.total)}</small></b><small class="muted">أخد ${fmt(bd.annualUsed)} من ${C.quota.annual}</small></div>
        <div class="tile bk-r"><span>اعتيادي (الباقي)</span><b>${fmt(bd.regular)} <small>من ${fmt(bd.total)}</small></b></div>
      </div>
      <div class="bd-sum">رصيده المتبقي <b>${fmt(bd.total)}</b> يوم: <b>${fmt(bd.casual)}</b> عارضة + <b>${fmt(bd.annual)}</b> سنوي + <b>${fmt(bd.regular)}</b> اعتيادي</div>
      <div class="muted" style="font-size:.82rem;margin-top:4px">نصف يوم: ${bd.halfCount} مرة (= ${fmt(bd.halfDays)} يوم متخصوم من الرصيد)</div></div>
    ${open ? `<div class="muted" style="margin-bottom:8px">⏳ عنده <b>${open}</b> طلب قيد الإجراء (لسه مش منفذ).</div>` : ''}
    <div class="pill-list">${pills}</div>
    ${sorted.length ? `<h4 style="margin:16px 0 6px">آخر العمليات</h4><div class="mini-list">${rows}</div>${!F.lookupAll && sorted.length > 8 ? `<div class="row" style="margin-top:8px"><button class="btn btn-ghost btn-sm" data-act="lookupMore">عرض الكل (${sorted.length})</button></div>` : ''}` : ''}
    <div class="row" style="margin-top:14px"><button class="btn btn-ghost btn-sm" data-act="statement" data-fp="${esc(e.fingerprint)}">🖨 طباعة كشف الحساب</button></div>`;
}
function renderCharts() {
  const done = S.reqs.filter(r => r.status === ST.DONE);
  const bars = (map, limit) => {
    const rows = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, limit);
    const mx = Math.max(1, ...rows.map(r => r[1]));
    return rows.length ? `<div class="bars">${rows.map(([k, v]) => `<div class="bar"><span>${esc(k)}</span><div class="track"><div class="fill" style="width:${(v / mx * 100).toFixed(1)}%"></div></div><b>${fmt(v)}</b></div>`).join('')}</div>` : `<div class="muted">لا توجد بيانات</div>`;
  };
  const byType = {}, byMonth = {};
  done.forEach(r => { byType[r.type || 'أخرى'] = (byType[r.type || 'أخرى'] || 0) + num(r.daysCount); const m = String(r.start).slice(0, 7); byMonth[m] = (byMonth[m] || 0) + num(r.daysCount); });
  $('#chartType').innerHTML = bars(byType, 8);
  const months = Object.entries(byMonth).sort((a, b) => cmpStr(b[0], a[0])).slice(0, 6);
  $('#chartMonth').innerHTML = bars(Object.fromEntries(months), 6);
}
function executedList() {
  const q = norm(F.ex.q).toLowerCase();
  return S.reqs.filter(r => r.status === ST.DONE)
    .filter(r => !F.ex.type || r.type === F.ex.type)
    .filter(r => !F.ex.month || String(r.start).startsWith(F.ex.month))
    .filter(r => !q || [r.fingerprint, r.name, r.id].some(v => norm(v).toLowerCase().includes(q)))
    .sort(byStartDesc);
}
function renderExecuted() {
  const all = executedList(), shown = all.slice(0, F.ex.limit);
  $('#exInfo').textContent = `${all.length} سجل` + (all.length > shown.length ? ` (معروض ${shown.length})` : '');
  $('#exTable').innerHTML = table(
    [{ h: 'رقم الطلب', f: r => esc(r.id) }, { h: 'اسم العامل', f: r => esc(r.name) }, { h: 'رقم البصمة', f: r => esc(r.fingerprint) },
     { h: 'نوع الإجازة', f: r => esc(r.type) }, { h: 'الفترة', f: period }, { h: 'عدد الأيام', f: r => `<b>${fmt(r.daysCount)}</b>` },
     { h: 'حالة السجل', f: () => '<span class="badge b-ok">منفذة</span>' }],
    shown, 'لا توجد إجازات منفذة مطابقة') +
    (all.length > shown.length ? `<div class="row" style="justify-content:center;margin-top:12px"><button class="btn btn-ghost" data-act="exMore">عرض المزيد</button></div>` : '');
}
function printStatement(fp) {
  const e = findEmp(fp); if (!e) return;
  const { done, by, total, cnt } = empSummary(e);
  const bd = balanceBreakdown(e);
  const rows = done.slice().sort((a, b) => cmpStr(a.start, b.start));
  $('#print-sheet').innerHTML = `
    <h1>كشف حساب إجازات — 2027</h1>
    <div class="meta"><span><b>الاسم:</b> ${esc(e.name)}</span><span><b>البصمة:</b> ${esc(e.fingerprint)}</span><span><b>القسم:</b> ${esc(e.dept)}</span><span><b>تاريخ الطباعة:</b> ${todayISO()}</span></div>
    <div class="meta"><span><b>الرصيد الأساسي المتبقي:</b> ${fmt(e.totalBalance)} يوم</span><span><b>الرصيد المرحل المتبقي:</b> ${fmt(e.carriedBalance)} يوم</span><span><b>إجمالي المنفذ:</b> ${fmt(total)} يوم</span></div>
    <div class="meta"><span><b>تفصيل الرصيد:</b> سنوي ${fmt(bd.annual)} · عارضة ${fmt(bd.casual)} · اعتيادي ${fmt(bd.regular)} · نصف يوم ${bd.halfCount} مرة</span></div>
    <div class="meta"><span><b>إجازات:</b> ${cnt.leaves}</span><span><b>نصف يوم:</b> ${cnt.half}</span><span><b>أذونات:</b> ${cnt.permits}</span><span><b>مأموريات:</b> ${cnt.missions}</span></div>
    <table><thead><tr><th>#</th><th>رقم الطلب</th><th>النوع</th><th>من</th><th>إلى</th><th>الأيام</th><th>المشرف</th></tr></thead><tbody>${
      rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.id)}</td><td>${esc(r.type)}</td><td>${esc(r.start)}</td><td>${esc(r.end)}</td><td>${C.nonLeaveTypes.includes(r.type) ? '—' : fmt(r.daysCount)}</td><td>${esc(r.supervisorName)}</td></tr>`).join('') || '<tr><td colspan="7">لا توجد إجازات منفذة</td></tr>'}</tbody></table>
    <div class="sign"><span>توقيع العامل: ................</span><span>توقيع المشرف: ................</span><span>اعتماد رئيس القسم: ................</span></div>`;
  document.body.classList.add('print-statement');
  const done_ = () => { document.body.classList.remove('print-statement'); window.removeEventListener('afterprint', done_); };
  window.addEventListener('afterprint', done_);
  setTimeout(() => window.print(), 60);
}

/* ---------- تقديم طلب ---------- */
VIEWS.apply = {
  mount(el) {
    el.innerHTML = `
      <div class="card" style="max-width:760px">
        <h2>تقديم طلب إجازة جديد (2027)</h2>
        <div class="sub">اكتب رقم بصمة العامل أولاً، وبعدها هتظهر بياناته ونموذج الطلب.</div>
        <form id="fpForm" class="row" style="align-items:flex-end">
          <div class="grow"><label for="appFp">رقم بصمة العامل</label><input id="appFp" inputmode="numeric" autocomplete="off" placeholder="مثال: 779" value="${esc(F.appFp)}"></div>
          <button class="btn btn-primary">التعرف على العامل</button>
        </form>
        <div id="appInfo"></div>
        <form id="leaveForm" class="hidden" style="margin-top:16px">
          <div class="field"><label for="vacType">نوع الإجازة / الإذن</label><select id="vacType">${typeOptions()}</select></div>
          <div class="form-grid hidden" id="extraRow">
            <div class="field"><label for="subKind" id="subLabel">النوع</label><select id="subKind"></select></div>
            <div class="field" id="timeFromWrap"><label for="fromTime">من الساعة (اختياري)</label><input type="time" id="fromTime"></div>
            <div class="field" id="timeToWrap"><label for="toTime">إلى الساعة (اختياري)</label><input type="time" id="toTime"></div>
          </div>
          <div class="form-grid">
            <div class="field"><label for="vacStart">تاريخ البداية</label><input type="date" id="vacStart" required></div>
            <div class="field"><label for="vacEnd">تاريخ النهاية</label><input type="date" id="vacEnd" required></div>
          </div>
          <div class="field"><label for="vacNotes">ملاحظات (اختياري)</label><textarea id="vacNotes" maxlength="500"></textarea></div>
          <div class="tile" id="daysPreview" style="margin-bottom:12px"></div>
          <div class="form-error" id="leaveErr"></div>
          <button class="btn btn-ok" id="leaveSubmit">إرسال الطلب</button>
        </form>
      </div>`;
  },
  update() { renderApplyInfo(); }
};
function renderApplyInfo() {
  const box = $('#appInfo'), form = $('#leaveForm'); if (!box) return;
  const e = F.appFp ? findEmp(F.appFp) : null;
  if (!F.appFp) { form.classList.add('hidden'); return; }
  if (!e) { box.innerHTML = `<div class="form-error">رقم البصمة غير موجود!</div>`; form.classList.add('hidden'); return; }
  const keep = box.querySelector('.ok-note')?.outerHTML || '';
  box.innerHTML = `<div class="stat-tiles" style="margin-top:14px">
      <div class="tile"><span>العامل</span><b style="font-size:1.05rem">${esc(e.name)}</b><small class="muted">${esc(e.dept)}</small></div>
      <div class="tile g"><span>الرصيد الأساسي</span><b>${fmt(e.totalBalance)} يوم</b></div>
      <div class="tile t"><span>المرحل</span><b>${fmt(e.carriedBalance)} يوم</b></div></div>${keep}`;
  form.classList.remove('hidden');
  updateDaysPreview();
}
const SUBS = { permit: ['تأخير', 'انصراف'], mission: ['صباحية', 'مسائية', 'يوم كامل', 'أثناء اليوم'] };
const extraKind = type => C.permitTypes.includes(type) ? 'permit' : type === 'مأمورية' ? 'mission' : null;
function syncExtra() {
  const k = extraKind($('#vacType').value), row = $('#extraRow');
  row.classList.toggle('hidden', !k);
  if (!k) return;
  const sel = $('#subKind'), type = $('#vacType').value;
  if (sel.dataset.t !== type) {
    sel.innerHTML = SUBS[k].map(s => `<option>${esc(s)}</option>`).join('');
    sel.dataset.t = type;
    if (k === 'permit') sel.value = type === 'إذن صباحي' ? 'تأخير' : 'انصراف';
  }
  $('#subLabel').textContent = k === 'permit' ? 'نوع الإذن' : 'نوع المأمورية';
  const noTime = C.noTimeTypes.includes(type);
  $('#timeFromWrap').classList.toggle('hidden', noTime); $('#timeToWrap').classList.toggle('hidden', noTime);
  if (noTime) { $('#fromTime').value = ''; $('#toTime').value = ''; }
}
function syncSingleDay() {
  const type = $('#vacType').value, single = C.singleDayTypes.includes(type);
  const end = $('#vacEnd');
  end.disabled = single;
  if (single) end.value = $('#vacStart').value;
}
function updateDaysPreview() {
  const box = $('#daysPreview'); if (!box) return;
  syncSingleDay(); syncExtra();
  const e = findEmp(F.appFp); if (!e) return;
  const type = $('#vacType').value, days = computeDays(type, $('#vacStart').value, $('#vacEnd').value);
  if (days === null) { box.innerHTML = `<span>عدد الأيام</span><b>—</b>`; return; }
  const kind = deductKind(type);
  const left = kind ? num(e[kind]) - days : 0;
  const after = kind ? ` · الرصيد المتبقي بعد التنفيذ: <b class="${left < 0 ? 'neg' : 'pos'}">${fmt(left)}</b> يوم${kind === 'carriedBalance' ? ' (مرحل)' : ''}` : (C.unpaidTypes.includes(type) ? ` · بالخصم ${monthLabel(monthOf($('#vacStart').value) || monthOf(todayISO()))} (مع هذه): <b>${fmt(unpaidInMonth(e.fingerprint, monthOf($('#vacStart').value) || monthOf(todayISO()), null) + days)}</b> يوم` : C.permitTypes.includes(type) ? ` · أذونات الشهر ${monthLabel(monthOf($('#vacStart').value) || monthOf(todayISO()))} (مع هذا الإذن): <b>${permitsInMonth(e.fingerprint, monthOf($('#vacStart').value) || monthOf(todayISO()), null) + 1}</b>` : ` · لا يُخصم من الرصيد (الأساسي الحالي: <b>${fmt(e.totalBalance)}</b> يوم)`);
  box.innerHTML = `<span>عدد الأيام</span><b>${fmt(days)}</b><small class="muted">${after}</small>`;
}
async function submitLeave() {
  const err = m => { $('#leaveErr').textContent = m || ''; return !m; };
  err('');
  const emp = findEmp(F.appFp); if (!emp) return err('ابحث عن العامل أولاً');
  const type = $('#vacType').value, notes = $('#vacNotes').value.trim().slice(0, 500);
  const start = $('#vacStart').value; let end = $('#vacEnd').value;
  if (C.singleDayTypes.includes(type)) end = start;
  if (!start || !end) return err('اختر تاريخ البداية والنهاية');
  if (end < start) return err('تاريخ النهاية قبل تاريخ البداية');
  const days = computeDays(type, start, end);
  const kind = deductKind(type), warns = [];
  if (type === 'مرحل') {
    const c = num(emp.carriedBalance);
    if (c <= 0) return err('لا يوجد رصيد مرحل لهذا العامل.');
    if (c < days) return err(`لا يوجد رصيد مرحل كافٍ. المتاح: ${fmt(c)} يوم، والمطلوب: ${fmt(days)} يوم.`);
  } else if (kind === 'totalBalance' && days > num(emp.totalBalance)) {
    warns.push(`الرصيد المتبقي (${fmt(emp.totalBalance)} يوم) أقل من المطلوب (${fmt(days)} يوم). التنفيذ لن ينجح إلا بعد تعديل الرصيد.`);
  }
  if ((type === 'إجازة عارضة' || type === 'إجازة سنوية') && String(start) >= C.quota.from) {
    const bd = balanceBreakdown(emp), left = type === 'إجازة عارضة' ? C.quota.casual - bd.casualUsed : C.quota.annual - bd.annualUsed;
    if (days > left) warns.push(`${type}: المتبقي من حصتها هو ${fmt(Math.max(0, left))} يوم والمطلوب ${fmt(days)}.`);
  }
  const clash = C.nonLeaveTypes.includes(type) ? null : S.reqs.find(r => norm(r.fingerprint) === norm(emp.fingerprint) && !isRej(r) && !C.nonLeaveTypes.includes(r.type) && r.start <= end && r.end >= start);
  if (clash) warns.push(`يوجد طلب آخر لنفس العامل في فترة متداخلة (${clash.id}: ${clash.start} → ${clash.end}، ${clash.type}).`);
  if (warns.length && !(await confirmBox(warns.join('\n\n') + '\n\nهل تريد إرسال الطلب رغم ذلك؟', { okLabel: 'إرسال رغم ذلك', title: 'تنبيه' }))) return;

  const btn = $('#leaveSubmit'); btn.disabled = true;
  const status = C.directToHead.includes(norm(emp.fingerprint)) ? ST.HEAD : ST.SUP;
  const id = newReqId();
  const req = {
    id, name: emp.name, fingerprint: emp.fingerprint, type, start, end, daysCount: days, status,
    supervisorName: status === ST.HEAD ? `مباشر (استثناء الكود ${emp.fingerprint})` : '-', createdAt: Date.now()
  };
  if (notes) req.notes = notes;
  const xk = extraKind(type);
  if (xk) {
    req.subType = $('#subKind').value;
    const ft = $('#fromTime').value, tt = $('#toTime').value;
    if (ft && !C.noTimeTypes.includes(type)) req.fromTime = ft;
    if (tt && !C.noTimeTypes.includes(type)) req.toTime = tt;
  }
  const key = push(ref(db, P.requests)).key;
  const ok = await act(() => set(ref(db, `${P.requests}/${key}`), req));
  btn.disabled = false;
  if (!ok) return;
  $('#leaveForm').reset(); $('#leaveForm').classList.add('hidden');
  $('#appInfo').innerHTML = `<div class="ok-note card" style="margin-top:14px;background:var(--ok-soft);border-color:#86efac"><b>✔ تم تقديم الطلب بنجاح</b><div>رقم الطلب: <b>${esc(id)}</b> — ${esc(emp.name)}<br>الحالة: ${esc(status)}</div></div>`;
  F.appFp = ''; $('#appFp').value = '';
}

/* ---------- تقويم الإجازات ---------- */
VIEWS.calendar = {
  mount(el) { el.innerHTML = `<div class="card"><div id="calBody"></div></div>`; },
  update() {
    if (!isLoaded()) { $('#calBody').innerHTML = loading(); return; }
    const { y, m } = F.cal, map = new Map();
    S.reqs.filter(r => (r.status === ST.DONE || r.status === ST.APPROVED) && !C.nonLeaveTypes.includes(r.type)).forEach(r => {
      for (const d of eachDay(r.start, r.end)) { const a = map.get(d) || []; a.push(r); map.set(d, a); }
    });
    const first = new Date(Date.UTC(y, m, 1)), dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const lead = (first.getUTCDay() + 1) % 7; // الأسبوع يبدأ السبت
    const title = first.toLocaleDateString('ar-EG-u-nu-latn', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const dows = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
    let cells = dows.map(d => `<div class="cal-dow">${d}</div>`).join('') + '<div></div>'.repeat(lead);
    for (let d = 1; d <= dim; d++) {
      const key = iso(y, m, d), n = (map.get(key) || []).length, fri = new Date(Date.UTC(y, m, d)).getUTCDay() === 5;
      cells += `<button class="cal-day${key === todayISO() ? ' today' : ''}${fri ? ' fri' : ''}${key === F.cal.sel ? ' sel' : ''}" data-act="calDay" data-date="${key}"><span class="n">${d}</span>${n ? `<span class="c">${n}</span>` : ''}</button>`;
    }
    const list = map.get(F.cal.sel) || [];
    $('#calBody').innerHTML = `
      <div class="cal-head">
        <button class="btn btn-ghost btn-sm" data-act="calNext">◀ التالي</button>
        <h2>${esc(title)}</h2>
        <button class="btn btn-ghost btn-sm" data-act="calPrev">السابق ▶</button>
      </div>
      <div class="cal-grid">${cells}</div>
      <div class="row" style="margin-top:12px"><button class="btn btn-ghost btn-sm" data-act="calToday">اليوم</button><span class="muted" style="font-size:.8rem">الأرقام = عدد العاملين في إجازة (منفذة أو معتمدة)</span></div>
      <div class="day-list"><h2>${F.cal.sel ? `العاملين في إجازة يوم <bdi>${esc(F.cal.sel)}</bdi>` : 'اختر يومًا'}</h2>${
        F.cal.sel ? table([{ h: 'العامل', f: r => esc(r.name) }, { h: 'البصمة', f: r => esc(r.fingerprint) }, { h: 'النوع', f: r => esc(r.type) }, { h: 'الفترة', f: period }, { h: 'الحالة', f: r => badge(r.status) }], list, 'لا أحد في إجازة هذا اليوم') : ''}</div>`;
  }
};

/* ---------- طلبات المشرف ---------- */
VIEWS.supervisor = {
  mount(el) { el.innerHTML = `<div class="card"><h2>مراجعة طلبات المشرف</h2><div class="sub">اختر اسم المشرف ثم وافق أو ارفض. القرار يُسجَّل باسمه.</div><div id="supTable"></div></div>`; },
  update() {
    if (!isLoaded()) { $('#supTable').innerHTML = loading(); return; }
    const rows = S.reqs.filter(r => r.status === ST.SUP).sort((a, b) => cmpStr(a.createdAt || a.key, b.createdAt || b.key));
    $('#supTable').innerHTML = table([
      { h: 'رقم الطلب', f: r => esc(r.id) }, { h: 'الاسم', f: r => esc(r.name) }, { h: 'البصمة', f: r => esc(r.fingerprint) },
      { h: 'النوع', f: r => esc(r.type) }, { h: 'الفترة', f: period }, { h: 'الأيام', f: r => `<b>${fmt(r.daysCount)}</b>` },
      { h: 'ملاحظات', f: r => esc(r.notes || '—') },
      { h: 'القرار', cls: 'act', f: r => `<div class="cell-actions"><select data-sup="${esc(r.key)}" style="min-width:170px"><option value="">اختر المشرف…</option>${
        C.supervisors.map(n => `<option${F.supPick[r.key] === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>
        <button class="btn btn-ok btn-sm" data-act="supApprove" data-key="${esc(r.key)}">موافقة</button>
        <button class="btn btn-bad btn-sm" data-act="supReject" data-key="${esc(r.key)}">رفض</button></div>` }
    ], rows, 'لا توجد طلبات معلقة للمشرف 🎉');
  }
};
async function supDecide(key, approve) {
  const name = F.supPick[key]; if (!name) return toast('اختر اسم المشرف أولاً!', 'err');
  const r = S.reqs.find(x => x.key === key); if (!r) return;
  if (!approve && !(await confirmBox(`رفض طلب ${r.name} (${r.id})؟`, { danger: true, okLabel: 'رفض الطلب' }))) return;
  const ok = await act(() => update(ref(db, `${P.requests}/${key}`), { status: approve ? ST.HEAD : ST.rejSup(name), supervisorName: name, supervisorAt: Date.now() }),
    approve ? 'تمت الموافقة وتحويل الطلب لرئيس القسم' : 'تم رفض الطلب');
  if (ok) { audit(approve ? 'sup_approve' : 'sup_reject', { ref: r.id, who: name, emp: r.name }); delete F.supPick[key]; }
}

/* ---------- رئيس القسم ---------- */
VIEWS.head = {
  mount(el) { el.innerHTML = `<div class="card"><h2>اعتماد رئيس القسم النهائي</h2><div class="sub">الطلبات اللي وافق عليها المشرف (أو المحوّلة مباشرة).</div><div id="headTable"></div></div>`; },
  update() {
    if (!isLoaded()) { $('#headTable').innerHTML = loading(); return; }
    const rows = S.reqs.filter(r => r.status === ST.HEAD).sort((a, b) => cmpStr(a.createdAt || a.key, b.createdAt || b.key));
    $('#headTable').innerHTML = table([
      { h: 'رقم الطلب', f: r => esc(r.id) }, { h: 'الاسم', f: r => esc(r.name) }, { h: 'البصمة', f: r => esc(r.fingerprint) },
      { h: 'النوع', f: r => esc(r.type) }, { h: 'الفترة', f: period }, { h: 'الأيام', f: r => `<b>${fmt(r.daysCount)}</b>` },
      { h: 'ملاحظات', f: r => esc(r.notes || '—') },
      { h: 'الحالة', f: r => `<span class="badge b-wait">بواسطة مشرف: ${esc(r.supervisorName)}</span>` },
      { h: 'الإجراء', cls: 'act', f: r => `<div class="cell-actions"><button class="btn btn-ok btn-sm" data-act="headApprove" data-key="${esc(r.key)}">اعتماد</button><button class="btn btn-bad btn-sm" data-act="headReject" data-key="${esc(r.key)}">رفض</button></div>` }
    ], rows, 'لا توجد طلبات لرئيس القسم 🎉');
  }
};
async function headDecide(key, approve) {
  const r = S.reqs.find(x => x.key === key); if (!r) return;
  if (!approve && !(await confirmBox(`رفض طلب ${r.name} (${r.id})؟`, { danger: true, okLabel: 'رفض الطلب' }))) return;
  const ok = await act(() => update(ref(db, `${P.requests}/${key}`), { status: approve ? ST.APPROVED : ST.REJ_HEAD, headAt: Date.now() }),
    approve ? 'تم الاعتماد' : 'تم رفض الطلب');
  if (ok) audit(approve ? 'head_approve' : 'head_reject', { ref: r.id, emp: r.name });
}

/* ---------- الإجازات المعتمدة والمرفوضة (إدارة) ---------- */
VIEWS.records = {
  mount(el) {
    el.innerHTML = `
      <div class="card">
        <div class="head-row">
          <div><h2>الإجازات المعتمدة والمنفذة والمرفوضة</h2><div class="sub">تنفيذ الإجازة بيخصم من الرصيد. حذف إجازة منفذة بيرجّع الرصيد تلقائيًا.</div></div>
          <button class="btn btn-ghost btn-sm" data-act="recCsv">⬇ تصدير Excel</button>
        </div>
        <div id="queueBar"></div>
        <div class="row" style="margin-bottom:12px"><div class="chips" id="recChips"></div><input id="recQ" class="grow" placeholder="ابحث بالاسم / البصمة / رقم الطلب" value="${esc(F.rec.q)}"></div>
        <div id="recTable"></div>
      </div>
      <div class="card" style="border-color:#fecaca">
        <h2 style="color:var(--bad)">منطقة الخطر</h2>
        <div class="sub">تصفير السجل بيحذف الإجازات المعتمدة والمنفذة والمرفوضة فقط (الطلبات المعلقة والأرصدة مش بتتأثر). بيتحمّل نسخة احتياطية تلقائيًا قبل الحذف.</div>
        <button class="btn btn-bad" data-act="resetRecords">🗑 تصفير الإجازات المعتمدة والمرفوضة</button>
      </div>`;
  },
  update() {
    if (!isLoaded()) { $('#recTable').innerHTML = loading(); return; }
    const all = S.reqs.filter(r => r.status === ST.APPROVED || r.status === ST.DONE || isRej(r));
    const cnt = { all: all.length, approved: all.filter(r => r.status === ST.APPROVED).length, done: all.filter(r => r.status === ST.DONE).length, rejected: all.filter(isRej).length };
    const labels = { all: 'الكل', approved: 'بانتظار التنفيذ', done: 'منفذة', rejected: 'مرفوضة' };
    $('#recChips').innerHTML = Object.keys(labels).map(k => `<button class="chip${F.rec.filter === k ? ' on' : ''}" data-act="recFilter" data-v="${k}">${labels[k]} (${cnt[k]})</button>`).join('');
    drawQueueBar();
    const rows = recList(), shown = rows.slice(0, F.rec.limit);
    $('#recTable').innerHTML = table([
      { h: 'رقم الطلب', f: r => esc(r.id) }, { h: 'الاسم', f: r => esc(r.name) }, { h: 'البصمة', f: r => esc(r.fingerprint) },
      { h: 'النوع', f: r => esc(r.type) }, { h: 'الفترة', f: period }, { h: 'الأيام', f: r => `<b>${fmt(r.daysCount)}</b>` },
      { h: 'الحالة', f: r => badge(r.status) }, { h: 'ملاحظات', f: r => esc(r.notes || '—') },
      { h: 'الإجراءات', cls: 'act', f: r => `<div class="cell-actions">${r.status === ST.APPROVED ? `<button class="btn btn-ok btn-sm" data-act="exec" data-key="${esc(r.key)}">تنفيذ وخصم</button>` : ''}${
        (r.status === ST.APPROVED || r.status === ST.DONE) ? `<button class="btn btn-ghost btn-sm" data-act="printOne" data-key="${esc(r.key)}">🖨 طباعة</button><button class="btn btn-ghost btn-sm" data-act="queueToggle" data-key="${esc(r.key)}">${F.queue.includes(r.key) ? '✔ في الورقة' : '➕ للورقة'}</button>` : ''}<button class="btn btn-bad btn-sm" data-act="del" data-key="${esc(r.key)}">حذف</button></div>` }
    ], shown, 'لا توجد سجلات') + (rows.length > shown.length ? `<div class="row" style="justify-content:center;margin-top:12px"><button class="btn btn-ghost" data-act="recMore">عرض المزيد (${rows.length - shown.length})</button></div>` : '');
  }
};
function recList() {
  const q = norm(F.rec.q).toLowerCase(), f = F.rec.filter;
  return S.reqs.filter(r => r.status === ST.APPROVED || r.status === ST.DONE || isRej(r))
    .filter(r => f === 'all' || (f === 'approved' && r.status === ST.APPROVED) || (f === 'done' && r.status === ST.DONE) || (f === 'rejected' && isRej(r)))
    .filter(r => !q || [r.fingerprint, r.name, r.id].some(v => norm(v).toLowerCase().includes(q)))
    .sort((a, b) => (a.status === ST.APPROVED ? 0 : 1) - (b.status === ST.APPROVED ? 0 : 1) || byStartDesc(a, b));
}
async function executeReq(key) {
  const r = S.reqs.find(x => x.key === key); if (!r) return;
  const emp = findEmp(r.fingerprint), kind = deductKind(r.type), days = num(r.daysCount), needs = !!kind && days > 0;
  if (needs) {
    if (!emp) return toast('العامل غير موجود في القايمة، لا يمكن الخصم', 'err');
    if (num(emp[kind]) < days) return toast(kind === 'carriedBalance'
      ? `لا يوجد رصيد مرحل كافٍ. المتاح: ${fmt(emp[kind])} والمطلوب: ${fmt(days)}`
      : `الرصيد لا يكفي للخصم! المتاح: ${fmt(emp[kind])} والمطلوب: ${fmt(days)}`, 'err');
  }
  const what = needs ? `سيتم خصم ${fmt(days)} يوم من ${kind === 'carriedBalance' ? 'الرصيد المرحل' : 'الرصيد الأساسي'} (الرصيد الحالي ${fmt(emp[kind])}).` : 'لا يُخصم من أي رصيد.';
  if (!(await confirmBox(`تنفيذ إجازة ${r.name} (${r.id})؟\n${what}`, { okLabel: 'تنفيذ' }))) return;
  let after = null;
  await act(async () => {
    const rr = ref(db, `${P.requests}/${key}`);
    const t1 = await runTransaction(rr, cur => {
      if (cur === null) return cur;
      if (cur.status === ST.APPROVED) { cur.status = ST.DONE; cur.executedAt = Date.now(); return cur; }
    });
    if (!t1.committed || t1.snapshot.val()?.status !== ST.DONE) throw new Error('حالة الطلب اتغيرت، حدّث الصفحة وحاول تاني');
    let t2snapshotValue = null;
    if (needs) {
      const t2 = await runTransaction(ref(db, `${P.employees}/${emp.key}/${kind}`), cur => { const b = Number(cur) || 0; if (b < days) return; return b - days; });
      if (!t2.committed) { await update(rr, { status: ST.APPROVED, executedAt: null }); throw new Error('الرصيد لا يكفي للخصم'); }
      t2snapshotValue = t2.snapshot.val();
    }
    // نحفظ الرصيد بعد هذه الإجازة عشان يتطبع على الورقة حتى لو الطباعة اتأخرت
    const bal = { totalBalance: num(emp?.totalBalance), carriedBalance: num(emp?.carriedBalance) };
    if (needs) bal[kind] = Number(t2snapshotValue) || 0;
    after = bal;
    if (C.permitTypes.includes(r.type)) {
      after = { permMonth: permitsInMonth(r.fingerprint, monthOf(r.start), key), month: monthOf(r.start) };
      try { await update(rr, { permMonth: after.permMonth }); } catch (e) { /* مش حرج */ }
    } else if (r.type !== 'مأمورية') {
      const snap = {};
      if (emp) { snap.balTotal = bal.totalBalance; snap.balCarried = bal.carriedBalance; }
      if (C.unpaidTypes.includes(r.type)) { after.unpaidMonth = unpaidInMonth(r.fingerprint, monthOf(r.start), key); after.month = monthOf(r.start); snap.unpaidMonth = after.unpaidMonth; }
      if (Object.keys(snap).length) { try { await update(rr, snap); } catch (e) { /* مش حرج */ } }
    }
    audit('execute', { ref: r.id, emp: r.name, detail: needs ? `-${fmt(days)} من ${kind}` : 'بدون خصم' });
  }, 'تم التنفيذ وتحديث الرصيد').then(async ok => {
    if (!ok) return;
    const c = await dialog({
      title: '✔ تم تنفيذ الإجازة', dismissible: true,
      html: `<p>${esc(r.name)} — ${esc(r.type)}</p>${after && after.permMonth !== undefined ? `<div class="stat-tiles"><div class="tile t"><span>أذونات الشهر ${monthLabel(after.month)}</span><b>${after.permMonth} إذن</b></div></div>` : (after && r.type !== 'مأمورية' ? `<div class="stat-tiles"><div class="tile g"><span>الرصيد الأساسي المتبقي</span><b>${fmt(after.totalBalance)} يوم</b></div><div class="tile t"><span>الرصيد المرحل المتبقي</span><b>${fmt(after.carriedBalance)} يوم</b></div>${after.unpaidMonth !== undefined ? `<div class="tile"><span>بالخصم ${monthLabel(after.month)}</span><b>${fmt(after.unpaidMonth)} يوم</b></div>` : ''}</div>` : '')}<p class="muted" style="margin-top:6px">تحب تطبع نموذج الإجازة؟ (ممكن تضيفه لورقة الطباعة وتطبع إجازتين في ورقة واحدة)</p>`,
      buttons: [{ label: '🖨 طباعة الآن', value: 'now', cls: 'btn-primary' }, { label: '➕ أضف لورقة الطباعة', value: 'queue', cls: 'btn-ghost' }, { label: 'لاحقًا', value: null, cls: 'btn-ghost' }]
    });
    if (c === 'now') printForms([key]);
    else if (c === 'queue') queueAdd(key);
  });
}

/* ---------- طابور الطباعة ونموذج الورقة ---------- */
const saveQueue = () => { try { localStorage.setItem('printQueue', JSON.stringify(F.queue)); } catch (e) { /* تجاهل */ } };
function queueAdd(key) {
  if (!F.queue.includes(key)) F.queue.push(key);
  saveQueue(); drawQueueBar(); toast(`أضيفت لورقة الطباعة (${F.queue.length})`);
  if (VIEWS.records.mounted) VIEWS.records.update();
}
function queueToggle(key) {
  F.queue = F.queue.includes(key) ? F.queue.filter(k => k !== key) : [...F.queue, key];
  saveQueue(); VIEWS.records.update();
}
function drawQueueBar() {
  const box = $('#queueBar'); if (!box) return;
  F.queue = F.queue.filter(k => S.reqs.some(r => r.key === k));
  const n = F.queue.length;
  box.innerHTML = n ? `<div class="queue-bar"><span>🖨 ورقة الطباعة: <b>${n}</b> نموذج (${Math.ceil(n / 2)} ورقة A4)</span><span class="row"><button class="btn btn-primary btn-sm" data-act="printQueue">طباعة الورقة</button><button class="btn btn-ghost btn-sm" data-act="queueClear">تفريغ</button></span></div>` : '';
}
const ymd = s => { const [y, m, d] = String(s || '').split('-'); return y && m && d ? `<bdi dir="ltr">${d} / ${m} / ${y}</bdi>` : ''; };
function bayanText(r) {
  const spec = C.formMap[r.type] || {};
  let t = spec.bayan || r.type || '';
  if (r.type === 'مأمورية' && r.subType) t += ' ' + r.subType;
  if (C.permitTypes.includes(r.type) && r.subType) t += ' (' + r.subType + ')';
  const d = num(r.daysCount);
  // الإجازات: المدة الأول (يوم / يومين / 3 أيام ...) وبعدها نوع الإجازة
  if (d > 0 && !C.nonLeaveTypes.includes(r.type) && !C.halfDayTypes.includes(r.type)) t = daysPhrase(d) + ' ' + t;
  if (r.notes) t += ' — ' + String(r.notes).slice(0, 70);
  return t;
}
// يوم / يومين / 3 أيام ... / 11 يوم  (+ "ونصف" لو فيه نص يوم)
function daysPhrase(d) {
  d = num(d); const whole = Math.floor(d), half = d - whole >= 0.5;
  if (whole === 0) return half ? 'نصف يوم' : '';
  const base = whole === 1 ? 'يوم' : whole === 2 ? 'يومين' : whole <= 10 ? `${whole} أيام` : `${whole} يوم`;
  return half ? `${base} ونصف` : base;
}
function leaveFormHTML(r0) {
  const blank = !r0; // null = نموذج فاضي (الورقة زي ما هي من غير بيانات)
  const r = r0 || { name: '', fingerprint: '', type: '', start: '', end: '', daysCount: 0, status: '' };
  const emp = blank ? null : findEmp(r.fingerprint), spec = C.formMap[r.type] || {};
  const permit = C.permitTypes.includes(r.type) ? (r.subType || 'انصراف') : null;
  const mission = r.type === 'مأمورية' ? (r.subType || '') : null;
  const ck = (label, on) => `<span class="lf-ck"><i${on ? ' class="on"' : ''}></i><em>${esc(label)}</em></span>`;
  const fld = (label, val) => `<div class="lf-row"><b>${label}</b><u>:</u><span class="lf-val">${val}</span></div>`;
  const row1 = ['اعتيادية', 'عارضة', 'سنوية', 'مرضى', 'زواج', 'وضع'], row2 = ['نصف يوم', 'بالخصم', 'نصف يوم بالخصم', 'وفاة', 'امتحانات', 'حج'];
  const t = x => x ? `<bdi dir="ltr">${esc(x)}</bdi>` : '';
  const hasSnap = r.balTotal !== undefined && r.balCarried !== undefined;
  const isPermitType = C.permitTypes.includes(r.type), isMission = r.type === 'مأمورية';
  const isUnpaid = C.unpaidTypes.includes(r.type);
  const unpaidN = isUnpaid ? (r.unpaidMonth !== undefined ? num(r.unpaidMonth) : unpaidInMonth(r.fingerprint, monthOf(r.start), r.key)) : 0;
  const unpaidLine = isUnpaid ? `<div class="lf-unp"><b>بالخصم ${monthLabel(monthOf(r.start))} :</b> ${fmt(unpaidN)} يوم</div>` : '';
  let bal = null, balLabel = '';
  if (isPermitType || isMission) { /* لا رصيد: الإذن بيعرض عدد الأذونات، والمأمورية مفيهاش مربع */ }
  else if (hasSnap) { bal = { t: num(r.balTotal), c: num(r.balCarried) }; balLabel = 'الرصيد بعد هذه الإجازة'; }
  else if (emp) {
    bal = { t: num(emp.totalBalance), c: num(emp.carriedBalance) };
    const k = deductKind(r.type), d = num(r.daysCount);
    if (r.status === ST.APPROVED) { if (k && d > 0) { if (k === 'carriedBalance') bal.c -= d; else bal.t -= d; } balLabel = 'الرصيد المتوقع بعد الخصم'; }
    else balLabel = 'الرصيد الحالي';
  }
  const missionTimes = mission === 'أثناء اليوم' || (mission && (r.fromTime || r.toTime));
  return `<div class="lf">
    <div class="lf-top${isUnpaid ? ' tall' : ''}">
      <div class="lf-title">( نوع الطلب )</div>
      ${bal ? `<div class="lf-bal"><small>${balLabel}</small><div><b>أساسي :</b> ${fmt(bal.t)} يوم</div><div><b>مرحل :</b> ${fmt(bal.c)} يوم</div>${unpaidLine}</div>` : (isUnpaid ? `<div class="lf-bal">${unpaidLine}</div>` : '')}
      ${isPermitType ? `<div class="lf-bal"><small>الأذونات في شهر ${monthLabel(monthOf(r.start))}</small><div><b>العدد :</b> ${r.permMonth !== undefined ? num(r.permMonth) : permitsInMonth(r.fingerprint, monthOf(r.start), r.key)} إذن</div></div>` : ''}
      <div class="lf-brand"><div class="lf-logo">ACROW</div><div class="lf-logo-sub">Formwork Technology</div><div class="lf-hr">شئون العاملين</div></div>
      <div class="lf-fields">${fld('الاسم', esc(r.name))}${fld('الإدارة', blank ? '' : esc(C.form.management))}${fld('القسم', blank ? '' : esc(emp?.dept || C.form.section))}${fld('الرقم الثابت', esc(r.fingerprint))}</div>
    </div>
    <div class="lf-grid"><span class="lf-sec">الأجازات :</span>${row1.map(l => ck(l, spec.box === l)).join('')}
      <span></span>${row2.map(l => ck(l, spec.box === l)).join('')}</div>
    <div class="lf-line"></div>
    <div class="lf-mission"><span class="lf-sec">مأمورية</span>${['صباحية', 'مسائية', 'يوم كامل', 'أثناء اليوم'].map(l => ck(l, mission === l)).join('')}
      <span class="lf-fill">من : <span class="lf-dots">${missionTimes ? t(r.fromTime) : ''}</span> إلى : <span class="lf-dots">${missionTimes ? t(r.toTime) : ''}</span></span></div>
    <div class="lf-line"></div>
    <div class="lf-permit"><span class="lf-sec">إذن :</span>${['تأخير', 'انصراف'].map(l => ck(l, permit === l)).join('')}</div>
    <div class="lf-hours"><span>من الساعة : <span class="lf-dots">${permit && !C.noTimeTypes.includes(r.type) ? t(r.fromTime) : ''}</span></span><span>إلى الساعة : <span class="lf-dots">${permit && !C.noTimeTypes.includes(r.type) ? t(r.toTime) : ''}</span></span></div>
    <div class="lf-dates"><span><b>التاريخ من :</b> <span class="lf-dots lf-wide">${ymd(r.start)}</span></span><span><b>إلى :</b> <span class="lf-dots lf-wide">${ymd(r.end)}</span></span></div>
    ${fld('البيان', esc(bayanText(r)))}
    ${fld('القائم بعمله أثناء الأجازة', '')}
    ${fld('وظيفته', '')}
    <div class="lf-sign"><div><b>توقيع الموظف</b><br><span class="lf-small">تحريرا في : ${blank ? '<bdi dir="ltr">....... / ....... / 202...</bdi>' : ymd(todayISO())}</span></div><div><b>التوقيع :</b> ........................</div><div><b>اعتماد المدير المسئول</b></div></div>
  </div>`;
}
function printForms(keys, fromQueue = false) {
  const list = keys.map(k => S.reqs.find(r => r.key === k)).filter(Boolean);
  if (!list.length) return toast('مفيش نماذج للطباعة', 'err');
  const pages = []; for (let i = 0; i < list.length; i += 2) pages.push(list.slice(i, i + 2));
  $('#print-sheet').innerHTML = pages.map(p => `<div class="sheet">${leaveFormHTML(p[0])}<div class="cut">✂</div>${leaveFormHTML(p[1] || null)}</div>`).join('');
  document.body.classList.add('print-forms');
  const done = async () => {
    document.body.classList.remove('print-forms'); window.removeEventListener('afterprint', done);
    if (fromQueue && await confirmBox('الورقة اتطبعت؟ أفرّغ ورقة الطباعة؟', { okLabel: 'أيوه، فرّغ', title: 'ورقة الطباعة' })) { F.queue = []; saveQueue(); VIEWS.records.update(); }
  };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 80);
}
async function deleteReq(key) {
  const r = S.reqs.find(x => x.key === key); if (!r) return;
  const emp = findEmp(r.fingerprint), kind = deductKind(r.type), days = num(r.daysCount);
  const refund = r.status === ST.DONE && !!kind && days > 0 && !!emp;
  if (!(await confirmBox(`حذف الطلب ${r.id} الخاص بـ ${r.name}؟` + (refund ? `\nسيتم إرجاع ${fmt(days)} يوم إلى ${kind === 'carriedBalance' ? 'الرصيد المرحل' : 'الرصيد الأساسي'}.` : ''), { danger: true, okLabel: 'حذف' }))) return;
  await act(async () => {
    if (refund) await runTransaction(ref(db, `${P.employees}/${emp.key}/${kind}`), cur => (Number(cur) || 0) + days);
    await remove(ref(db, `${P.requests}/${key}`));
    audit('delete', { ref: r.id, emp: r.name, detail: refund ? `+${fmt(days)} رجوع للرصيد` : 'بدون رجوع رصيد' });
  }, 'تم الحذف');
}
async function resetRecords() {
  const targets = S.reqs.filter(r => r.status === ST.APPROVED || r.status === ST.DONE || isRej(r));
  if (!targets.length) return toast('لا توجد سجلات للتصفير');
  const word = await dialog({
    title: 'تأكيد التصفير', dismissible: true,
    html: `<p>سيتم حذف <b>${targets.length}</b> سجل نهائيًا (معتمد / منفذ / مرفوض). الأرصدة <b>لن</b> تتغير.</p><p class="muted" style="margin:8px 0">هيتحمّل ملف نسخة احتياطية تلقائيًا قبل الحذف. للتأكيد اكتب كلمة: <b>تصفير</b></p><input id="rstWord" autocomplete="off">`,
    buttons: [{ label: 'إلغاء', value: null, cls: 'btn-ghost' }, { label: 'حذف نهائي', cls: 'btn-bad', value: 'go', onClick: w => { if ($('#rstWord', w).value.trim() !== 'تصفير') { toast('اكتب كلمة تصفير للتأكيد', 'err'); return false; } } }]
  });
  if (word !== 'go') return;
  await act(async () => {
    await downloadBackup('before-reset');
    const upd = {}; targets.forEach(r => { upd[`${P.requests}/${r.key}`] = null; });
    await update(ref(db), upd);
    audit('reset', { detail: `${targets.length} سجل` });
  }, `تم التصفير وحذف ${targets.length} سجل (النسخة الاحتياطية اتحملت)`);
}

/* ---------- قائمة العاملين (إدارة) ---------- */
VIEWS.employees = {
  mount(el) {
    el.innerHTML = `
      <div class="card">
        <h2>➕ إضافة عامل جديد</h2><div class="sub">يظهر فورًا في كل الاستعلامات وحسابات الإجازات.</div>
        <form id="addEmpForm">
          <div class="form-grid">
            <div><label>اسم العامل</label><input id="neName" required></div>
            <div><label>رقم البصمة</label><input id="neFp" inputmode="numeric" required></div>
            <div><label>القسم</label><input id="neDept" value="مصنع 5" required></div>
            <div><label>الرصيد الأساسي</label><input id="neTotal" type="number" min="0" step="0.5" value="0" required></div>
            <div><label>الإجازات المرحلة</label><input id="neCarried" type="number" min="0" step="0.5" value="0" required></div>
          </div>
          <button class="btn btn-ok" style="margin-top:14px">حفظ العامل الجديد</button>
        </form>
      </div>
      <div class="card">
        <div class="head-row"><div><h2>قائمة العاملين</h2><div class="sub" id="empInfo"></div></div><button class="btn btn-ghost btn-sm" data-act="empCsv">⬇ تصدير Excel</button></div>
        <input id="empQ" placeholder="ابحث بالبصمة أو الاسم أو القسم" value="${esc(F.empQ)}" style="margin-bottom:12px">
        <div id="empTable"></div>
      </div>`;
  },
  update() {
    const box = $('#empTable'); if (!box) return;
    if (!isLoaded()) { box.innerHTML = loading(); return; }
    if (document.activeElement?.classList?.contains('num-input') && box.contains(document.activeElement)) return; // لا نقاطع الكتابة
    const q = norm(F.empQ).toLowerCase();
    const rows = S.emps.filter(e => !q || [e.fingerprint, e.name, e.dept].some(v => norm(v).toLowerCase().includes(q)));
    $('#empInfo').textContent = q ? `${rows.length} عامل من ${S.emps.length}` : `${S.emps.length} عامل`;
    const inp = (e, f) => `<input class="num-input" type="number" min="0" step="0.5" value="${esc(e[f] ?? 0)}" data-emp="${esc(e.key)}" data-field="${f}">`;
    box.innerHTML = table([
      { h: 'البصمة', f: e => `<b>${esc(e.fingerprint)}</b>` }, { h: 'اسم العامل', f: e => esc(e.name) }, { h: 'القسم', f: e => esc(e.dept) },
      { h: 'الرصيد الأساسي (تعديل مباشر)', f: e => inp(e, 'totalBalance') }, { h: 'إجازات مرحلة', f: e => inp(e, 'carriedBalance') },
      { h: 'الإجراءات', cls: 'act', f: e => `<div class="cell-actions"><button class="btn btn-ghost btn-sm" data-act="statement" data-fp="${esc(e.fingerprint)}">🖨 كشف</button><button class="btn btn-bad btn-sm" data-act="delEmp" data-key="${esc(e.key)}">حذف</button></div>` }
    ], rows, 'لا توجد بيانات مطابقة');
  }
};
async function addEmployee() {
  const name = $('#neName').value.trim(), fp = norm($('#neFp').value), dept = $('#neDept').value.trim();
  const total = Number($('#neTotal').value), carried = Number($('#neCarried').value);
  if (!name || !fp || !dept) return toast('أكمل الاسم والبصمة والقسم', 'err');
  if (!Number.isFinite(total) || total < 0 || !Number.isFinite(carried) || carried < 0) return toast('الأرصدة لازم تكون أرقام موجبة (أو نصف يوم)', 'err');
  if (S.emps.some(e => norm(e.fingerprint) === fp)) return toast('رقم البصمة موجود بالفعل لعامل آخر', 'err');
  const key = push(ref(db, P.employees)).key;
  const ok = await act(() => set(ref(db, `${P.employees}/${key}`), { name, fingerprint: fp, dept, totalBalance: total, carriedBalance: carried }), 'تمت إضافة العامل');
  if (ok) { audit('add_emp', { emp: name, fp }); $('#addEmpForm').reset(); $('#neDept').value = dept; }
}
async function saveBalance(input) {
  const e = S.emps.find(x => x.key === input.dataset.emp), f = input.dataset.field, v = Number(input.value);
  if (!e) return;
  if (!Number.isFinite(v) || v < 0 || input.value === '') { toast('قيمة غير صالحة', 'err'); input.value = e[f] ?? 0; return; }
  if (v === num(e[f])) return;
  const ok = await act(() => update(ref(db, `${P.employees}/${e.key}`), { [f]: v }), 'تم حفظ الرصيد');
  if (ok) audit('balance', { emp: e.name, fp: e.fingerprint, field: f, from: fmt(e[f]), to: fmt(v) }); else input.value = e[f] ?? 0;
}
async function deleteEmployee(key) {
  const e = S.emps.find(x => x.key === key); if (!e) return;
  if (!(await confirmBox(`حذف العامل نهائيًا من القايمة؟\n\nالاسم: ${e.name}\nالبصمة: ${e.fingerprint}\nالقسم: ${e.dept}\n\nسجل إجازاته السابق مش هيتحذف.`, { danger: true, okLabel: 'حذف العامل' }))) return;
  const ok = await act(() => remove(ref(db, `${P.employees}/${key}`)), 'تم حذف العامل');
  if (ok) audit('del_emp', { emp: e.name, fp: e.fingerprint });
}

/* ---------- التقارير والطباعة (إدارة) ---------- */
const KIND_DEFS = () => [
  ['leaves', 'كل الإجازات (بدون الأذونات والمأموريات)', r => !C.nonLeaveTypes.includes(r.type)],
  ['unpaid', 'الإجازات بالخصم', r => C.unpaidTypes.includes(r.type)],
  ['permits', 'الأذونات', r => C.permitTypes.includes(r.type)],
  ['missions', 'المأموريات', r => r.type === 'مأمورية'],
  ['all', 'كل الحركات', () => true],
  ...C.leaveTypes.map(t => ['type:' + t.value, 'نوع واحد: ' + t.value, r => r.type === t.value])
];
const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'ar');
const rpPeriod = (from, to) => from === to ? `شهر ${monthLabel(from)}` : `من شهر ${monthLabel(from)} إلى شهر ${monthLabel(to)}`;
function rpHeader(title, sub) {
  return `<div class="rp-head"><div class="rp-brand"><div class="rp-logo">ACROW</div><div class="rp-logo-sub">Formwork Technology</div><div class="rp-hr">شئون العاملين</div></div>
    <div class="rp-title"><h1>${title}</h1><div class="rp-sub">${sub}</div></div><div class="rp-date">تاريخ الطباعة:<br>${ymd(todayISO())}</div></div>`;
}
function balanceRows() {
  const sorter = F.rp.sort === 'fp' ? (x, y) => num(x.fingerprint) - num(y.fingerprint) || cmpStr(x.fingerprint, y.fingerprint) : byName;
  return S.emps.slice().sort(sorter).map(e => ({ e, b: balanceBreakdown(e) }));
}
function balanceReportHTML() {
  const rows = balanceRows(), tot = { T: 0, A: 0, C: 0, R: 0, M: 0 };
  const body = rows.map(({ e, b }, i) => {
    tot.T += b.total; tot.A += b.annual; tot.C += b.casual; tot.R += b.regular; tot.M += num(e.carriedBalance);
    return `<tr><td>${i + 1}</td><td class="nm">${esc(e.name)}</td><td>${esc(e.fingerprint)}</td><td><b>${fmt(b.total)}</b></td><td>${fmt(b.casual)}</td><td>${fmt(b.annual)}</td><td>${fmt(b.regular)}</td><td>${fmt(e.carriedBalance)}</td><td>${b.halfCount ? `${b.halfCount} (${fmt(b.halfDays)} يوم)` : '—'}</td></tr>`;
  }).join('');
  return `<div class="rp">${rpHeader('رصيد الإجازات المتبقي للعاملين', `نظام الرصيد: ${C.quota.casual} عارضة + ${C.quota.annual} سنوي + الباقي اعتيادي — عدد العاملين: ${rows.length}`)}
    <div class="rp-scroll"><table class="rp-bal"><thead><tr><th>م</th><th>الاسم</th><th>الرقم الثابت</th><th>الرصيد المتبقي</th><th>عارضة متبقية</th><th>سنوي متبقي</th><th>اعتيادي</th><th>المرحل</th><th>نصف يوم (مرات)</th></tr></thead>
    <tbody>${body}<tr class="tot"><td colspan="3">الإجمالي</td><td>${fmt(tot.T)}</td><td>${fmt(tot.C)}</td><td>${fmt(tot.A)}</td><td>${fmt(tot.R)}</td><td>${fmt(tot.M)}</td><td></td></tr></tbody></table></div>
    <div class="rp-note">الرصيد المتبقي = سنوي + عارضة + اعتيادي. نصف يوم والاعتيادي والعارضة والسنوي هما اللي بيتخصموا من الرصيد، أما المرضي والأذونات والمأموريات والإجازات بالخصم فلا.</div>
    <div class="rp-foot"><span>إعداد: ........................</span><span>اعتماد المدير المسئول: ........................</span></div></div>`;
}
function moveData() {
  let { from, to, kind, status } = F.rp; if (from > to) [from, to] = [to, from];
  const def = KIND_DEFS().find(k => k[0] === kind) || KIND_DEFS()[0];
  const list = S.reqs.filter(r => def[2](r) && monthOf(r.start) >= from && monthOf(r.start) <= to && (r.status === ST.DONE || (status === 'both' && r.status === ST.APPROVED)));
  const by = new Map();
  list.forEach(r => { const k = norm(r.fingerprint); const o = by.get(k) || { fp: r.fingerprint, name: findEmp(r.fingerprint)?.name || r.name, items: [] }; o.items.push(r); by.set(k, o); });
  const emps = [...by.values()].map(o => { o.items.sort((x, y) => cmpStr(x.start, y.start)); o.days = o.items.reduce((s, r) => s + num(r.daysCount), 0); return o; }).sort(byName);
  const countOnly = kind === 'permits' || kind === 'missions' || (kind.startsWith('type:') && C.nonLeaveTypes.includes(kind.slice(5)));
  return { def, from, to, emps, list, countOnly, days: emps.reduce((s, o) => s + o.days, 0) };
}
function moveReportHTML() {
  const d = moveData();
  const line = r => `<div>${ymd(r.start)}${r.end !== r.start ? ' ← ' + ymd(r.end) : ''} — ${esc(r.type)}${r.subType ? ' (' + esc(r.subType) + ')' : ''}${r.status === ST.APPROVED ? ' <i>(معتمدة)</i>' : ''}${C.nonLeaveTypes.includes(r.type) ? '' : ' — <b>' + fmt(r.daysCount) + ' يوم</b>'}</div>`;
  const totalCell = o => d.countOnly ? `<b>${o.items.length}</b> مرة` : `<b>${fmt(o.days)}</b> يوم<br><small>(${o.items.length} مرة)</small>`;
  const body = d.emps.map((o, i) => `<tr><td>${i + 1}</td><td class="nm">${esc(o.name)}</td><td>${esc(o.fp)}</td><td class="dt">${o.items.map(line).join('')}</td><td>${totalCell(o)}</td></tr>`).join('');
  const grand = d.countOnly ? `${d.list.length} مرة` : `${fmt(d.days)} يوم (${d.list.length} مرة)`;
  return `<div class="rp">${rpHeader(esc(d.def[1].replace('نوع واحد: ', '')), `${rpPeriod(d.from, d.to)} — ${F.rp.status === 'both' ? 'المنفذة والمعتمدة' : 'المنفذة'}`)}
    ${d.emps.length ? `<div class="rp-scroll"><table><thead><tr><th>م</th><th>الاسم</th><th>الرقم الثابت</th><th>التفاصيل</th><th>الإجمالي</th></tr></thead>
    <tbody>${body}<tr class="tot"><td colspan="3">الإجمالي — عدد العاملين: ${d.emps.length}</td><td></td><td>${grand}</td></tr></tbody></table></div>` : `<div class="empty">لا توجد بيانات في هذه الفترة</div>`}
    <div class="rp-foot"><span>إعداد: ........................</span><span>اعتماد المدير المسئول: ........................</span></div></div>`;
}
const reportHTML = () => F.rp.tab === 'balance' ? balanceReportHTML() : moveReportHTML();
function drawRpFilters() {
  const box = $('#rpFilters'); if (!box) return;
  box.innerHTML = F.rp.tab === 'balance'
    ? `<div class="form-grid"><div><label>ترتيب العاملين</label><select id="rpSort"><option value="name"${F.rp.sort === 'name' ? ' selected' : ''}>بالاسم</option><option value="fp"${F.rp.sort === 'fp' ? ' selected' : ''}>بالرقم الثابت (البصمة)</option></select></div></div>`
    : `<div class="form-grid">
        <div><label>التقرير</label><select id="rpKind">${KIND_DEFS().map(k => `<option value="${esc(k[0])}"${F.rp.kind === k[0] ? ' selected' : ''}>${esc(k[1])}</option>`).join('')}</select></div>
        <div><label>من شهر</label><input type="month" id="rpFrom" value="${esc(F.rp.from)}"></div>
        <div><label>إلى شهر</label><input type="month" id="rpTo" value="${esc(F.rp.to)}"></div>
        <div><label>الحالة</label><select id="rpStatus"><option value="done"${F.rp.status === 'done' ? ' selected' : ''}>المنفذة فقط</option><option value="both"${F.rp.status === 'both' ? ' selected' : ''}>المنفذة + المعتمدة</option></select></div></div>`;
}
function renderRpPreview() {
  const box = $('#rpPreview'); if (!box) return;
  $('#rpTabs').innerHTML = [['balance', 'رصيد الإجازات المتبقي'], ['move', 'إجازات / أذونات حسب الفترة']].map(([k, l]) => `<button class="chip${F.rp.tab === k ? ' on' : ''}" data-act="rpTab" data-v="${k}">${l}</button>`).join('');
  box.innerHTML = isLoaded() ? reportHTML() : loading();
}
VIEWS.reports = {
  mount(el) {
    el.innerHTML = `<div class="card"><h2>🖨 التقارير والطباعة (A4)</h2><div class="sub">اختار التقرير وراجعه على الشاشة، وبعدين اطبعه. بتطلع كل البيانات من الداتا الحالية.</div>
      <div class="chips" id="rpTabs"></div><div id="rpFilters" style="margin:14px 0"></div>
      <div class="row" style="margin-bottom:12px"><button class="btn btn-primary" data-act="rpPrint">🖨 طباعة التقرير</button><button class="btn btn-ghost" data-act="rpCsv">⬇ تصدير Excel</button></div>
      <div id="rpPreview" class="rp-box"></div></div>`;
    drawRpFilters();
  },
  update() { renderRpPreview(); }
};
function printReport() {
  if (!isLoaded()) return;
  $('#print-sheet').innerHTML = reportHTML();
  document.body.classList.add('print-report');
  const done = () => { document.body.classList.remove('print-report'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done); setTimeout(() => window.print(), 80);
}
function reportCSV() {
  if (F.rp.tab === 'balance') {
    downloadCSV(`leave-balances-${todayISO()}.csv`, [['الاسم', 'الرقم الثابت', 'الرصيد المتبقي', 'عارضة متبقية', 'سنوي متبقي', 'اعتيادي', 'المرحل', 'نصف يوم (مرات)'],
      ...balanceRows().map(({ e, b }) => [e.name, e.fingerprint, b.total, b.casual, b.annual, b.regular, num(e.carriedBalance), b.halfCount])]);
  } else {
    const d = moveData();
    downloadCSV(`report-${F.rp.kind.replace(/[^\w]/g, '')}-${d.from}_${d.to}.csv`, [['الاسم', 'الرقم الثابت', 'من', 'إلى', 'النوع', 'الأيام', 'الحالة'],
      ...d.emps.flatMap(o => o.items.map(r => [o.name, o.fp, r.start, r.end, r.type + (r.subType ? ' (' + r.subType + ')' : ''), r.daysCount, r.status]))]);
  }
}

/* ---------- أدوات الإدارة ---------- */
const ACTION_LABEL = { execute: 'تنفيذ إجازة', delete: 'حذف طلب', reset: 'تصفير السجل', sup_approve: 'موافقة مشرف', sup_reject: 'رفض مشرف', head_approve: 'اعتماد رئيس القسم', head_reject: 'رفض رئيس القسم', add_emp: 'إضافة عامل', del_emp: 'حذف عامل', balance: 'تعديل رصيد', fixids: 'إصلاح أرقام مكررة', backup: 'نسخة احتياطية' };
let auditUnsub = null;
function ensureAuditListener() {
  if (auditUnsub || S.role !== 'admin') return;
  auditUnsub = onValue(query(ref(db, P.audit), orderByKey(), limitToLast(200)), snap => {
    const a = []; snap.forEach(c => { a.push({ key: c.key, ...c.val() }); });
    S.audit = a.reverse(); scheduleRender();
  }, () => { auditUnsub = null; });
}
VIEWS.tools = {
  mount(el) {
    el.innerHTML = `
      <div class="grid two">
        <div class="card"><h2>💾 نسخة احتياطية</h2><div class="sub">تحميل كل الداتا (العاملين + الطلبات) في ملف JSON. يُنصح بعملها كل أسبوع.</div><button class="btn btn-primary" data-act="backup">تحميل نسخة احتياطية الآن</button></div>
        <div class="card"><h2>🔢 أرقام الطلبات المكررة</h2><div class="sub" id="dupInfo"></div><button class="btn btn-ghost" data-act="fixIds" id="fixIdsBtn">إصلاح الأرقام المكررة</button></div>
      </div>
      <div class="card"><h2>🧾 سجل العمليات (آخر 200)</h2><div class="sub">كل تنفيذ وحذف وتعديل رصيد بيتسجل هنا بالوقت والدور.</div><div id="auditTable"></div></div>`;
  },
  update() {
    ensureAuditListener();
    const g = dupGroups(), n = g.reduce((s, a) => s + a.length - 1, 0);
    $('#dupInfo').textContent = n ? `فيه ${g.length} رقم مكرر (${n} طلب هياخد رقم جديد، والرقم القديم هيتحفظ في legacyId). الإجازات نفسها مش هتتأثر.` : 'مفيش أرقام مكررة ✔';
    $('#fixIdsBtn').classList.toggle('hidden', !n);
    $('#auditTable').innerHTML = table([
      { h: 'الوقت', f: a => `<bdi>${esc(nowAr(a.ts))}</bdi>` }, { h: 'الدور', f: a => esc(ROLE_LABEL[a.role] || a.role) },
      { h: 'العملية', f: a => esc(ACTION_LABEL[a.action] || a.action) },
      { h: 'التفاصيل', f: a => esc([a.emp, a.ref, a.who && `المشرف: ${a.who}`, a.field && `${a.field}: ${a.from} ← ${a.to}`, a.detail].filter(Boolean).join(' · ')) }
    ], S.audit, 'لا توجد عمليات مسجلة بعد');
  }
};
async function fixDuplicateIds() {
  const groups = dupGroups(); if (!groups.length) return;
  const n = groups.reduce((s, a) => s + a.length - 1, 0);
  if (!(await confirmBox(`هيتغير رقم ${n} طلب (بيتحفظ الرقم القديم في legacyId). الإجازات والأرصدة مش هتتأثر. متابعة؟`, { okLabel: 'إصلاح' }))) return;
  await act(async () => {
    const used = new Set(), upd = {};
    groups.forEach(g => g.sort((a, b) => cmpStr(a.createdAt || a.key, b.createdAt || b.key)).slice(1).forEach(r => {
      const id = newReqId(used); used.add(id);
      upd[`${P.requests}/${r.key}/id`] = id; upd[`${P.requests}/${r.key}/legacyId`] = r.id;
    }));
    await update(ref(db), upd);
    audit('fixids', { detail: `${n} طلب` });
  }, 'تم إصلاح الأرقام المكررة');
}

/* ============================================================
   الدخول والتنقل
   ============================================================ */
const roleOf = email => Object.entries(C.emails).find(([, v]) => v === email)?.[0] ?? null;
const can = v => !ACCESS[v] || ACCESS[v].includes(S.role);
let loginBusy = false;
let authReadyResolve; const authReady = new Promise(r => { authReadyResolve = r; });
onAuthStateChanged(auth, u => {
  S.role = roleOf(u?.email);
  authReadyResolve(); drawNav(); drawSideFoot();
  if (!loginBusy && S.view && !can(S.view)) location.hash = '#dashboard';
  if (S.role !== 'admin' && auditUnsub) { auditUnsub(); auditUnsub = null; S.audit = []; }
});

async function login(view) {
  const roles = ACCESS[view];
  return dialog({
    title: '🔒 تسجيل الدخول',
    html: `<p class="muted">أدخل كلمة مرور صفحة «${esc(TITLES[view])}»</p><div class="field" style="margin-top:10px"><input type="password" id="pw" autocomplete="current-password" placeholder="كلمة المرور"></div><div class="form-error" id="pwErr"></div>`,
    buttons: [
      { label: 'إلغاء', value: false, cls: 'btn-ghost' },
      { label: 'دخول', value: true, cls: 'btn-primary', onClick: (w, close) => { attempt(w, close); return false; } }
    ],
    init: (w, close) => {
      const pw = $('#pw', w); pw.focus();
      pw.addEventListener('keydown', e => { if (e.key === 'Enter') attempt(w, close); });
    }
  });
  async function attempt(w, close) {
    const pw = $('#pw', w).value, errBox = $('#pwErr', w);
    if (!pw) { errBox.textContent = 'اكتب كلمة المرور'; return; }
    errBox.textContent = 'جاري التحقق…';
    await persistReady;
    loginBusy = true;
    try { await tryRoles(); } finally { loginBusy = false; }
    async function tryRoles() {
    for (const r of roles) {
      try { const cred = await signInWithEmailAndPassword(auth, C.emails[r], pw); S.role = roleOf(cred.user.email); close(true); return; }
      catch (e) {
        if (e.code === 'auth/network-request-failed') { errBox.textContent = 'مفيش اتصال بالإنترنت'; return; }
        if (e.code === 'auth/too-many-requests') { errBox.textContent = 'محاولات كتير غلط، استنى شوية وحاول تاني'; return; }
        if (e.code === 'auth/operation-not-allowed') { errBox.textContent = 'لازم تفعّل Email/Password في Firebase Authentication'; return; }
      }
    }
    errBox.textContent = 'كلمة المرور غير صحيحة!';
    }
  }
}

function drawNav() {
  const item = id => {
    const n = id === 'supervisor' ? S.reqs.filter(r => r.status === ST.SUP).length : id === 'head' ? S.reqs.filter(r => r.status === ST.HEAD).length : 0;
    const tag = n ? `<span class="count">${n}</span>` : (!can(id) ? '<span class="lock">🔒</span>' : '');
    return `<a class="nav-link${S.view === id ? ' active' : ''}" href="#${id}"><svg viewBox="0 0 24 24">${ICONS[id]}</svg><span>${TITLES[id]}</span>${tag}</a>`;
  };
  $('#nav').innerHTML = `<div class="nav-sep">عام</div>${['dashboard', 'apply', 'calendar'].map(item).join('')}<div class="nav-sep">الإدارة</div>${['supervisor', 'head', 'records', 'employees', 'reports', 'tools'].map(item).join('')}`;
}
function drawSideFoot() {
  $('#sideFoot').innerHTML = S.role
    ? `<div class="who"><span>دخلت كـ <b>${esc(ROLE_LABEL[S.role])}</b></span><button data-act="logout">خروج</button></div>`
    : `<div style="color:#94a3b8;font-size:.78rem">الصفحات اللي عليها 🔒 بتطلب كلمة مرور</div>`;
}
function updateConn() {
  const c = $('#conn'); if (S.online === null) return;
  c.className = 'conn ' + (S.online ? 'on' : 'off');
  c.querySelector('span').textContent = S.online ? 'متصل بقاعدة البيانات' : 'غير متصل';
}

function show(view) {
  S.view = view;
  const main = $('#main');
  let el = $('#view-' + view, main);
  if (!el) { el = document.createElement('section'); el.id = 'view-' + view; el.className = 'view'; main.append(el); }
  const v = VIEWS[view];
  if (!v.mounted) { v.mount(el); v.mounted = true; }
  $$('.view', main).forEach(x => x.classList.toggle('on', x === el));
  $('#pageTitle').textContent = TITLES[view]; document.title = `${TITLES[view]} — إجازات المصنع 2027`;
  closeMenu(); drawNav(); v.update(); window.scrollTo(0, 0);
}
async function route() {
  await authReady;
  let v = location.hash.slice(1) || 'dashboard';
  if (!VIEWS[v]) v = 'dashboard';
  if (!can(v)) {
    const ok = await login(v);
    if (!ok || !can(v)) { v = S.view && can(S.view) ? S.view : 'dashboard'; if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v); }
  }
  show(v); drawSideFoot();
}
const closeMenu = () => { $('#sidebar').classList.remove('open'); $('#scrim').style.display = ''; };
const scheduleRender = (() => { let raf = 0; return () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; drawNav(); const v = VIEWS[S.view]; if (v?.mounted) v.update(); }); }; })();

/* ---------- الأحداث ---------- */
const H = {
  logout: async () => { await signOut(auth); S.role = null; toast('تم تسجيل الخروج'); if (!can(S.view)) location.hash = '#dashboard'; else { drawNav(); drawSideFoot(); } },
  statement: t => printStatement(t.dataset.fp),
  lookupMore: () => { F.lookupAll = true; renderLookup(); },
  rpTab: t => { F.rp.tab = t.dataset.v; drawRpFilters(); renderRpPreview(); },
  rpPrint: printReport, rpCsv: reportCSV,
  printOne: t => printForms([t.dataset.key]),
  queueToggle: t => queueToggle(t.dataset.key),
  printQueue: () => printForms(F.queue, true),
  queueClear: () => { F.queue = []; saveQueue(); VIEWS.records.update(); },
  exCsv: () => downloadCSV(`executed-leaves-${todayISO()}.csv`, [REQ_CSV_HEAD, ...executedList().map(reqCSVRow)]),
  exClear: () => { F.ex = { q: '', type: '', month: '', limit: 100 }; $('#exQ').value = ''; $('#exType').value = ''; $('#exMonth').value = ''; renderExecuted(); },
  exMore: () => { F.ex.limit += 100; renderExecuted(); },
  supApprove: t => supDecide(t.dataset.key, true), supReject: t => supDecide(t.dataset.key, false),
  headApprove: t => headDecide(t.dataset.key, true), headReject: t => headDecide(t.dataset.key, false),
  exec: t => executeReq(t.dataset.key), del: t => deleteReq(t.dataset.key),
  recFilter: t => { F.rec.filter = t.dataset.v; F.rec.limit = 150; VIEWS.records.update(); },
  recMore: () => { F.rec.limit += 150; VIEWS.records.update(); },
  recCsv: () => downloadCSV(`leave-records-${todayISO()}.csv`, [REQ_CSV_HEAD, ...recList().map(reqCSVRow)]),
  resetRecords, delEmp: t => deleteEmployee(t.dataset.key),
  empCsv: () => downloadCSV(`employees-${todayISO()}.csv`, [['رقم البصمة', 'الاسم', 'القسم', 'الرصيد الأساسي', 'المرحل'], ...S.emps.map(e => [e.fingerprint, e.name, e.dept, e.totalBalance, e.carriedBalance])]),
  backup: async () => { if (await act(() => downloadBackup('backup'), 'تم تحميل النسخة الاحتياطية')) audit('backup'); },
  fixIds: fixDuplicateIds,
  calPrev: () => { F.cal.m--; if (F.cal.m < 0) { F.cal.m = 11; F.cal.y--; } VIEWS.calendar.update(); },
  calNext: () => { F.cal.m++; if (F.cal.m > 11) { F.cal.m = 0; F.cal.y++; } VIEWS.calendar.update(); },
  calToday: () => { const d = new Date(); F.cal = { y: d.getFullYear(), m: d.getMonth(), sel: todayISO() }; VIEWS.calendar.update(); },
  calDay: t => { F.cal.sel = t.dataset.date; VIEWS.calendar.update(); }
};
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]');
  if (t && H[t.dataset.act]) { e.preventDefault(); H[t.dataset.act](t, e); }
});
document.addEventListener('submit', e => {
  e.preventDefault();
  ({
    lookupForm: () => { F.lookupFp = norm($('#lookupFp').value); F.lookupAll = false; renderLookup(); },
    fpForm: () => { F.appFp = norm($('#appFp').value); $('#appInfo').innerHTML = ''; renderApplyInfo(); },
    leaveForm: submitLeave,
    addEmpForm: addEmployee
  })[e.target.id]?.();
});
document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'exQ') { F.ex.q = e.target.value; F.ex.limit = 100; renderExecuted(); }
  else if (id === 'exMonth') { F.ex.month = e.target.value; F.ex.limit = 100; renderExecuted(); }
  else if (id === 'recQ') { F.rec.q = e.target.value; VIEWS.records.update(); }
  else if (id === 'empQ') { F.empQ = e.target.value; VIEWS.employees.update(); }
  else if (id === 'rpFrom' || id === 'rpTo') { F.rp[id === 'rpFrom' ? 'from' : 'to'] = e.target.value || todayISO().slice(0, 7); renderRpPreview(); }
  else if (id === 'vacStart') { if (!$('#vacEnd').value || $('#vacEnd').value < e.target.value) $('#vacEnd').value = e.target.value; updateDaysPreview(); }
  else if (id === 'vacEnd') updateDaysPreview();
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'exType') { F.ex.type = t.value; F.ex.limit = 100; renderExecuted(); }
  else if (t.id === 'vacType') updateDaysPreview();
  else if (t.id === 'rpSort' || t.id === 'rpKind' || t.id === 'rpStatus') { F.rp[t.id.slice(2).toLowerCase()] = t.value; renderRpPreview(); }
  else if (t.dataset.sup) F.supPick[t.dataset.sup] = t.value;
  else if (t.classList.contains('num-input')) saveBalance(t);
});
document.addEventListener('focusout', e => { if (e.target.classList?.contains('num-input')) setTimeout(() => S.view === 'employees' && VIEWS.employees.update(), 150); });
$('#menuBtn').addEventListener('click', () => { $('#sidebar').classList.add('open'); $('#scrim').style.display = 'block'; });
$('#scrim').addEventListener('click', closeMenu);
window.addEventListener('hashchange', route);

/* ---------- التشغيل ---------- */
function listen(path, key) {
  onValue(ref(db, path), snap => {
    const arr = [];
    snap.forEach(ch => { const v = ch.val(); if (v && typeof v === 'object') arr.push({ key: ch.key, ...v }); });
    S[key] = arr; S.loaded[key] = true; scheduleRender();
  }, err => { console.error(err); toast('تعذر قراءة البيانات: ' + err.message, 'err'); });
}
onValue(ref(db, '.info/connected'), s => { S.online = !!s.val(); updateConn(); });
listen(P.employees, 'emps');
listen(P.requests, 'reqs');

/* ---------- زر تثبيت التطبيق ---------- */
let installEvt = window.__bip || null;
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function drawInstall() { $$('.install-btn').forEach(b => b.classList.toggle('hidden', isStandalone())); }
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; drawInstall(); });
window.addEventListener('appinstalled', () => { installEvt = null; drawInstall(); toast('تم تثبيت التطبيق ✔'); });
H.install = async () => {
  if (installEvt) {
    try { installEvt.prompt(); await installEvt.userChoice; } catch (e) { /* تجاهل */ }
    installEvt = null; return;
  }
  const steps = isIOS()
    ? ['افتح الموقع في متصفح <b>Safari</b> (مش Chrome).', 'دوس على زر المشاركة <b>⬆</b> (المربع اللي فيه سهم).', 'اختار <b>إضافة إلى الشاشة الرئيسية</b>.', 'دوس <b>إضافة</b>.']
    : ['دوس على النقط التلاتة <b>⋮</b> فوق في المتصفح.', 'اختار <b>تثبيت التطبيق</b> أو <b>إضافة إلى الشاشة الرئيسية</b>.', 'دوس <b>تثبيت</b>.'];
  dialog({ title: '📲 تثبيت التطبيق', html: `<ol class="steps">${steps.map(s => `<li>${s}</li>`).join('')}</ol><p class="muted" style="margin-top:8px">هتلاقي أيقونة التطبيق على الشاشة الرئيسية وتفتح زي أي تطبيق.</p>`, buttons: [{ label: 'تمام', value: true, cls: 'btn-primary' }] });
};
drawInstall();

drawNav(); drawSideFoot();
route();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
