'use strict';
// ---------- storage: survives closing the app (native store on the phone, localStorage in a browser)
const store = {
  get(k, d) { try { const v = window.Native ? Native.load(k) : localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { const t = JSON.stringify(v); if (window.Native) { if (!Native.save(k, t)) throw new Error('storage'); } else localStorage.setItem(k, t); }
};
const D = { conn: store.get('conn', null), users: store.get('users', []), data: store.get('data', {}), queue: store.get('queue', []), cancels: store.get('cancels', []), edits: store.get('edits', []), pins: store.get('pins', {}) };
const save = (k) => store.set(k, D[k]);
const S = { screen: D.conn ? 'login' : 'pair', user: '', pin: '', msg: '', q: '', cart: {}, final: null, pay: 'usd', note: '', open: null, reason: '', period: 'day', range: 'day', day: '', hist: null, histAt: 0, histErr: '', sync: 'idle', err: '', last: null };
const PAY = { usd: 'كاش دولار', ll: 'كاش ليرة', whish: 'Whish / OMT', card: 'بطاقة' };
const PAYNAME = { 'Cash USD': PAY.usd, 'Cash LL': PAY.ll, 'Whish / OMT': PAY.whish, 'Card': PAY.card };
const REASONS = ['خطأ بالإدخال', 'الزبون رجّع القطعة', 'سبب آخر'];
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (n) => Number.isInteger(r2(n)) || Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 ? n.toFixed(2) : String(+n.toFixed(4));
const usd = (n) => '<span class="l">' + (n < 0 ? '−' : '') + '$' + num(Math.abs(n)) + '</span>';
const ll = (n) => '<span class="l">' + Math.round(n * (cat().rate || 90000)).toLocaleString('en-US') + ' ل.ل</span>';
const digits = (s) => String(s).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٫,،]/g, '.');
const norm = (s) => digits(String(s).toLowerCase()).replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
const ymd = (d) => { const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const today = () => ymd(new Date());
const time = () => new Date().toTimeString().slice(0, 5);
const cat = () => D.data.cat || { items: [], rate: 90000, limit: 10 };
const mine = () => (D.data.view || {})[S.user] || { orders: [], summary: null };
const isOwner = () => !!(D.users.find((u) => u.name === S.user) || {}).owner;
const uid = () => { const a = crypto.getRandomValues(new Uint8Array(16)); return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join(''); };
const hash = async (p) => { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(D.conn.key + '|' + S.user + '|' + p)); return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join(''); };
const ic = (d, n = 22, w = 2.5) => `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
let toastT; const toast = (t) => { const e = $('#toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => { e.style.display = 'none'; }, 3500); };

// ---------- network
async function call(body) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 60000);
  try {
    const r = await fetch(D.conn.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ key: D.conn.key }, body)), signal: c.signal, redirect: 'follow' });
    return JSON.parse(await r.text());
  } finally { clearTimeout(t); }
}
let busy = false, again = false;
async function sync(pin) {
  if (busy) { again = true; return null; }
  busy = true; S.sync = 'busy'; paintStatus();
  const user = S.user, orders = D.queue.slice(0, 20), cancels = D.cancels.filter((c) => !D.queue.some((o) => o.id === c.id)).slice(0, 20);
  let res = null;
  try {
    res = await call({ action: 'sync', user, pin: pin || S.pinOk, orders, cancels });
    if (res.users) { D.users = res.users; save('users'); }
    if (res.ok) {
      const bad = [];
      const sent = new Set();
      res.saved.forEach((x) => { if (x.no) sent.add(x.id); else bad.push('طلب لم يُقبل'); });
      if (S.last && !S.last.no) { const x = res.saved.find((y) => y.id === S.last.id && y.no); if (x) S.last.no = x.no; }
      D.data.cat = { items: res.items, rate: res.rate, limit: res.limit };
      D.data.view = D.data.view || {}; D.data.view[user] = { orders: res.orders, summary: res.summary, at: Date.now() };
      save('data');                                                  // server copy first, then clear the queue
      D.queue = D.queue.filter((o) => !sent.has(o.id)); save('queue');
      const okc = new Set(res.cancelled.map((x) => x.id));
      res.cancelled.forEach((x) => { if (!x.ok) bad.push('الإلغاء لم يُقبل، راجع المالك'); });
      res.cancelled.forEach((x) => { const h = x.ok && (S.hist || []).find((o) => o.id === x.id), c = D.cancels.find((y) => y.id === x.id); if (h && c) h.reason = c.reason; });
      D.cancels = D.cancels.filter((c) => !okc.has(c.id)); save('cancels');
      S.sync = 'idle'; S.err = '';
      if (bad.length) toast(bad[0]);
      if (D.queue.length && sent.size) again = true;
    } else {
      S.sync = 'fail'; S.err = res.error;
      if (S.pinOk && (res.error === 'pin' || res.error === 'key')) { delete D.pins[user]; save('pins'); logout('تغيّر الرقم السري أو كود الاتصال. ادخل من جديد.'); }
    }
  } catch (e) { S.sync = 'fail'; S.err = 'net'; }
  busy = false;
  if (S.pinOk) { paintStatus(true); if (res && res.ok) sendEdits(); }
  if (again) { again = false; if (S.pinOk && S.err !== 'net') setTimeout(sync, 50); }
  return res;
}
// earlier orders, for the owner only; loaded when asked for and not kept on the phone
let histBusy = false;
async function loadHist(force) {
  if (histBusy || (!force && S.hist && Date.now() - S.histAt < 60000)) return;
  histBusy = true; S.histErr = ''; render(true);
  const user = S.user; let r = null;
  try { r = await call({ action: 'sync', user, pin: S.pinOk, orders: [], cancels: [], history: true }); } catch (e) {}
  histBusy = false;
  if (user !== S.user || !S.pinOk) return;
  if (r && r.ok && r.history) { S.hist = r.history; S.histAt = Date.now(); }
  else S.histErr = !r ? 'ما في اتصال. الطلبات القديمة بدها انترنت.' : r.ok ? 'لازم تحديث السكريبت بالملف (Deploy > New version).' : 'الملف ما عم يجاوب. جرّب بعد شوي.';
  if (S.screen === 'orders') render(true);
}
const pending = () => D.queue.length + D.cancels.length + D.edits.length;
setInterval(() => { if (S.pinOk && !document.hidden && (pending() || Date.now() - (mine().at || 0) > 180000)) sync(); }, 30000);
addEventListener('online', () => S.pinOk && sync());
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.pinOk) sync(); });

// ---------- data for the screens
function reserved() { const m = {}; D.queue.forEach((o) => { if (!D.cancels.some((c) => c.id === o.id)) o.lines.forEach((l) => { m[l.c] = (m[l.c] || 0) + l.q; }); }); return m; }
function orders() {
  const own = isOwner(), t = today(), seen = new Set(D.queue.map((o) => o.id));
  const all = D.queue.filter((o) => own || o.by === S.user).slice().reverse().map((o) => Object.assign({ wait: true, reason: '' }, o)).concat(mine().orders.filter((o) => !seen.has(o.id)));
  return all.filter((o) => o.date === t || o.wait).map(marked);
}
const marked = (o) => { const c = D.cancels.find((x) => x.id === o.id); return c ? Object.assign({}, o, { reason: c.reason, wait: true }) : o; };
function ranged() {
  const now = orders(); if (!isOwner() || S.range === 'day') return now;
  const t = today(), d = new Date(); d.setDate(d.getDate() - 29);
  const from = S.range === 'month' ? t.slice(0, 8) + '01' : ymd(d), seen = new Set(now.map((o) => o.id));
  return now.concat((S.hist || []).filter((o) => o.date >= from && !seen.has(o.id)).map(marked)).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
}
const dayName = (s) => { const p = s.split('-'); return new Intl.DateTimeFormat('ar-LB', { weekday: 'long' }).format(new Date(+p[0], p[1] - 1, +p[2])) + ' <span class="l">' + p[2] + '/' + p[1] + '</span>'; };
const item = (c) => cat().items.find((i) => i.c === +c);
const lines = () => Object.keys(S.cart).map((c) => ({ i: item(c), q: S.cart[c] })).filter((l) => l.i);
const sub = () => r2(lines().reduce((t, l) => t + l.i.p * l.q, 0));
function price() {
  const s = sub(), v = S.final === null ? s : parseFloat(digits(S.final)), k = cat().limit || 10, okText = S.final === null || /^\s*\d*\.?\d*\s*$/.test(digits(S.final));
  const lo = Math.ceil(s * (100 - k) - 1e-6) / 100, hi = Math.floor(s * (100 + k) + 1e-6) / 100, valid = v >= 0 && okText;
  return { s, v: valid ? r2(v) : 0, lo, hi, bad: !valid || (!isOwner() && (v < lo || v > hi)), valid };
}

// ---------- screens
const head = (t, back, extra = '') => `<header>${back ? `<button data-a="go" data-v="${back}" aria-label="رجوع">${ic('M9 5l7 7-7 7')}</button>` : ''}<h1>${esc(t)}</h1>${extra}</header>`;
const nav = () => `<nav>${[['home', 'الرئيسية'], ['items', 'الأصناف'], ['orders', isOwner() ? 'كل المبيعات' : 'مبيعاتي']].map((n) => `<button data-a="go" data-v="${n[0]}" class="${S.screen === n[0] ? 'on' : ''}">${n[1]}</button>`).join('')}</nav>`;
function status() {
  const n = pending(), why = { net: 'ما في اتصال بالانترنت', setup: 'الملف بحاجة إعداد من المالك', key: 'كود الاتصال غير صحيح', locked: 'محاولات كثيرة، انتظر 10 دقائق', server: 'الملف ما عم يجاوب، رح نجرّب بعد شوي' }[S.err] || '';
  if (n) return `<div class="warn r"><span>${n} ${n === 1 ? 'عملية محفوظة' : 'عمليات محفوظة'} على التلفون وبعدها ما وصلت${S.sync === 'busy' ? '. عم تنبعت...' : why ? '. ' + why : ''}</span><button data-a="sync" class="alt" style="height:44px">إرسال</button></div>`;
  if (S.sync === 'busy') return '<div class="ok">عم يتم التحديث...</div>';
  if (S.sync === 'fail') return `<div class="warn r"><span>${why || 'صار خطأ'}. فيك تكمّل البيع.</span><button data-a="sync" class="alt" style="height:44px">تحديث</button></div>`;
  return '<div class="ok">كل المبيعات وصلت على الملف الرئيسي</div>';
}
function paintStatus(fresh) {
  if (fresh && ['home', 'orders', 'done', 'detail'].includes(S.screen)) return render(true);
  if (fresh && S.screen === 'order') return paintList();
  if (fresh && S.screen === 'items') return paintItems();
  if (fresh && S.screen === 'item') return render(true);
  const e = $('#st'); if (e) e.innerHTML = status();
}
const V = {
  pair: () => `<div class="login"><div><h1 style="font-size:30px">عالم الالكترونيات</h1><div>ربط التطبيق بالملف الرئيسي</div></div>
    <label>كود الاتصال من المالك<textarea id="code" class="box" dir="ltr" style="height:140px;padding:12px;color:#18283B;margin-top:8px;resize:none"></textarea></label>
    ${S.msg ? `<div class="err">${esc(S.msg)}</div>` : ''}<button class="go" data-a="pair" ${S.sync === 'busy' ? 'disabled' : ''}>${S.sync === 'busy' ? 'عم يتصل...' : 'ربط'}</button>
    ${D.conn ? '<button class="alt" data-a="go" data-v="login">رجوع</button>' : ''}</div>`,
  login: () => `<div class="login"><div class="r"><div><h1 style="font-size:28px">عالم الالكترونيات</h1><div>تسجيل المبيعات</div></div><button data-a="go" data-v="pair" style="background:#2F4E78;color:#fff;height:44px;padding:0 14px;border-radius:12px">الاتصال</button></div>
    <div class="b">مين عم يستعمل التطبيق؟</div><div class="users">${D.users.map((u) => `<button data-a="user" data-v="${esc(u.name)}" class="${u.name === S.user ? 'on' : ''}">${esc(u.name)}</button>`).join('')}</div>
    ${S.msg ? `<div class="err">${esc(S.msg)}</div>` : ''}<div class="b" style="text-align:center">${S.sync === 'busy' ? 'عم يتم الدخول...' : 'الرقم السري'}</div>
    <div class="dots">${[0, 1, 2, 3].map((i) => `<i class="${i < S.pin.length ? 'on' : ''}"></i>`).join('')}</div>
    <div class="pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k) => k ? `<button data-a="key" data-v="${k}" aria-label="${k === '⌫' ? 'مسح' : k}">${k}</button>` : '<span></span>').join('')}</div></div>`,
  home() {
    const own = isOwner(), os = orders().filter((o) => !o.reason), m = mine().summary, p = own && m ? m[S.period] : null;
    // sales still on this phone are added so the owner sees them at once; profit comes from the sheet only
    const wait = os.filter((o) => o.wait && !mine().orders.some((x) => x.id === o.id));
    const add = wait.reduce((t, o) => t + o.total, 0);
    const total = own ? (p ? p.sales : 0) + add : os.reduce((t, o) => t + o.total, 0), count = own ? (p ? p.count : 0) + wait.length : os.length;
    const low = cat().items.filter((i) => i.k === 'Low stock' || i.k === 'Out of stock');
    return head('أهلا، ' + S.user, '', '<button data-a="logout">خروج</button>') + `<main>
    <button class="go big" data-a="new" style="height:${own ? 84 : 140}px"><span class="r" style="justify-content:center">${ic('M12 5v14M5 12h14', 30, 3)}طلب جديد</span></button><div id="st">${status()}</div>${prepCard()}
    ${own ? `<div class="seg" style="grid-template-columns:1fr 1fr">${[['day', 'اليوم'], ['month', 'هذا الشهر']].map((x) => `<button data-a="period" data-v="${x[0]}" class="${S.period === x[0] ? 'on' : ''}">${x[1]}</button>`).join('')}</div>` : ''}
    <div class="card" style="gap:2px"><div class="m">${own ? (S.period === 'day' ? 'مبيعات اليوم' : 'مبيعات الشهر') : 'مبيعاتي اليوم'}</div><div class="r"><span style="font-size:36px" class="b">${usd(r2(total))}</span><span class="m">${count} طلبات</span></div><div class="m">${ll(total)}</div>
    ${p ? `<div class="r" style="border-top:1px solid #DFE6EE;margin-top:10px;padding-top:10px"><span class="b">الربح</span><span class="b" style="font-size:25px;color:${p.profit < 0 ? '#8C1616' : '#1B6B45'}">${usd(r2(p.profit))}</span></div>` : ''}</div>
    ${p ? `<div class="card">${D.users.map((u) => `<div class="r"><span>${esc(u.name)}</span><span class="b">${usd(p.by[u.name] || 0)}</span></div>`).join('')}</div>` : ''}
    ${own && low.length ? `<div class="card"><div class="b">قارب على النفاد (${low.length})</div>${low.slice(0, 30).map((i) => `<div class="r"><span class="g">${esc(i.n)}</span><span class="b" style="color:#7A4E00">${i.s > 0 ? 'باقي ' + i.s : 'نفد'}</span></div>`).join('')}</div>` : ''}</main>` + nav();
  },
  order: () => head('طلب جديد', 'home') + `<label class="find">${ic('M20 20l-4.3-4.3M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0')}<input id="q" value="${esc(S.q)}" placeholder="اسم، كود أو باركود" aria-label="بحث" autocomplete="off"><button data-a="scanSale" class="scan" aria-label="سكان">${ic(BAR, 26, 2)}</button></label><main id="list">${list()}</main><div class="foot" id="foot">${foot()}</div>`,
  confirm() {
    const left = reserved();
    return head('تأكيد البيع', 'order') + `<main><div class="card">${lines().map((l) => `<div class="r">${thumb(l.i.c, 44)}<div class="g"><div class="nm">${esc(l.i.n)}</div><div class="s ${l.q > l.i.s - (left[l.i.c] || 0) ? 'red' : 'm'}">${l.q} × ${usd(l.i.p)}${l.q > l.i.s - (left[l.i.c] || 0) ? ' · أكثر من المخزون' : ''}</div></div><span class="b">${usd(l.i.p * l.q)}</span></div>`).join('')}
    <div class="r" style="border-top:1px solid #DFE6EE;padding-top:10px"><span>المجموع</span><span class="b">${usd(sub())}</span></div></div>
    <div class="card"><div class="r"><span class="b">تعديل السعر</span><span class="m s">${isOwner() ? 'المالك: بدون حد' : `الحد: ${cat().limit}% زيادة أو نقصان`}</span></div><div class="seg l" id="pct" style="grid-template-columns:repeat(5,1fr)">${pcts()}</div>
    <label class="r"><span class="b">المبلغ النهائي $</span><input id="fin" class="box l" inputmode="decimal" style="width:150px;text-align:center;font-size:22px;font-weight:700" value="${S.final === null ? sub().toFixed(2) : esc(S.final)}"></label><div id="bad">${badBox()}</div></div>
    <div class="card"><div class="b">طريقة الدفع</div><div class="seg" style="grid-template-columns:1fr 1fr">${Object.keys(PAY).map((k) => `<button data-a="pay" data-v="${k}" class="${S.pay === k ? 'on' : ''}">${PAY[k]}</button>`).join('')}</div>
    <input id="note" class="box" maxlength="200" placeholder="ملاحظة (اختياري)" value="${esc(S.note)}"></div></main><div class="foot" id="foot">${foot2()}</div>`;
  },
  done: () => `<div class="done"><div class="tick">${ic('M5 13l5 5 9-11', 54, 3)}</div><h1 style="font-size:28px">تم حفظ البيع</h1><div class="m" style="font-size:18px">${S.last.no ? 'طلب رقم ' + esc(S.last.no) : 'بياخد رقمه لما يوصل على الملف'}</div><div class="b" style="font-size:42px">${usd(S.last.total)}</div>
    ${S.last.no ? '<div class="ok">وصل على الملف الرئيسي وتعدّل المخزون</div>' : `<div class="warn">${S.sync === 'busy' ? 'محفوظ على التلفون، وعم ينبعت...' : 'محفوظ على التلفون. بينبعت لحاله لما يرجع الاتصال والتطبيق مفتوح.'}</div>`}<div class="g"></div>
    <button class="go" data-a="new" style="width:100%">طلب جديد</button><button class="alt" data-a="go" data-v="home" style="width:100%">الرئيسية</button></div>`,
  orders() {
    const own = isOwner(), os = ranged(), live = os.filter((o) => !o.reason), sum = (a) => a.filter((o) => !o.reason).reduce((t, o) => t + o.total, 0), long = own && S.range !== 'day';
    const row = (o) => `<button class="ord r" data-a="open" data-v="${o.id}"><span class="g"><span class="b">${o.no ? 'طلب ' + esc(o.no) : 'طلب جديد'}</span><br><span class="m s">${own ? esc(o.by) + ' · ' : ''}<span class="l">${esc(o.time)}</span> · ${esc(PAY[o.pay] || PAYNAME[o.pay] || o.pay)}${o.wait ? ' · بعده ما وصل' : ''}</span></span><span style="text-align:end"><span class="b ${o.reason ? 'x' : ''}" style="font-size:20px">${usd(o.total)}</span>${o.reason ? '<br><span class="red s">ملغى</span>' : ''}</span></button>`;
    const total = `<div class="card r" style="flex-direction:row"><span><span class="b">المجموع بدون الملغى</span><br><span class="m s">${live.length} طلبات</span></span><span class="b" style="font-size:24px">${usd(r2(sum(os)))}</span></div>`;
    const seg = own ? `<div class="seg" style="grid-template-columns:repeat(3,1fr)">${[['day', 'اليوم'], ['month', 'هذا الشهر'], ['30', 'آخر 30 يوم']].map((x) => `<button data-a="range" data-v="${x[0]}" class="${S.range === x[0] ? 'on' : ''}">${x[1]}</button>`).join('')}</div>` : '';
    let body;
    if (long && !S.hist) body = S.histErr ? `<div class="warn r"><span>${S.histErr}</span><button data-a="hist" class="alt" style="height:44px">إعادة</button></div>` : '<div class="ok">عم يتم تحميل الطلبات...</div>';
    else if (long) {
      const days = [...new Set(os.map((o) => o.date))];
      body = (S.histErr ? `<div class="warn">${S.histErr}</div>` : '') + total + days.map((d) => { const a = os.filter((o) => o.date === d), open = S.day === d; return `<button class="ord r day" data-a="day" data-v="${d}" aria-expanded="${open}"><span class="g"><span class="b">${dayName(d)}</span><br><span class="m s">${a.filter((o) => !o.reason).length} طلبات${a.some((o) => o.reason) ? ' · ' + a.filter((o) => o.reason).length + ' ملغى' : ''}</span></span><span class="b" style="font-size:20px">${usd(r2(sum(a)))}</span><span class="m" style="display:flex;transform:rotate(${open ? 180 : 0}deg)">${ic('M6 9l6 6 6-6', 20)}</span></button>${open ? `<div class="in">${a.map(row).join('')}</div>` : ''}`; }).join('');
    } else body = os.map(row).join('') + (os.length ? total : '');
    return head(own ? 'كل المبيعات' : 'مبيعاتي اليوم') + `<main><div id="st">${status()}</div>${seg}${body}${os.length || (long && !S.hist) ? '' : '<div class="m" style="text-align:center;padding:40px 0">ما في مبيعات بعد.</div>'}</main>` + nav();
  },
  detail() {
    const o = ranged().find((x) => x.id === S.open); if (!o) return V.orders();
    return head(o.no ? 'طلب ' + o.no : 'طلب جديد', 'orders') + `<main><div class="card"><div class="m">${esc(o.by)} · ${o.date === today() ? '' : dayName(o.date) + ' · '}<span class="l">${esc(o.time)}</span> · ${esc(PAY[o.pay] || PAYNAME[o.pay] || o.pay)}</div>${o.lines.map((l) => `<div class="r"><span class="g">${esc(l.n)} × ${l.q}</span><span class="b">${usd(l.p * l.q)}</span></div>`).join('')}<div class="r b" style="border-top:1px solid #DFE6EE;padding-top:10px;font-size:19px"><span>المدفوع</span>${usd(o.total)}</div></div>
    ${o.reason ? `<div class="err">هالطلب ملغى: ${esc(o.reason)}</div>` : `<div class="card"><div class="b" style="font-size:18px">إلغاء الطلب</div><div class="m s">اختر السبب. القطع بترجع على المخزون، والطلب بيضل ظاهر كملغى.</div>${REASONS.map((x) => `<button class="pick ${S.reason === x ? 'on' : ''}" data-a="reason" data-v="${x}">${x}</button>`).join('')}<button class="go" data-a="cancel" ${S.reason ? 'style="background:#A61B1B"' : 'disabled'}>تأكيد الإلغاء</button></div>`}</main>`;
  }
};
function list() {
  const w = norm(S.q).split(/\s+/).filter(Boolean), left = reserved();
  let a = cat().items.filter((i) => { const t = norm(i.n + ' ' + i.e + ' ' + i.c + ' ' + info(i.c).b.join(' ')); return w.every((x) => t.includes(x)); });
  if (!w.length) a = a.filter((i) => S.cart[i.c]).concat(a.filter((i) => !S.cart[i.c]));
  const more = a.length - 60;
  return a.slice(0, 60).map((i) => { const n = S.cart[i.c] || 0, st = i.s - (left[i.c] || 0);
    return `<div class="it ${n ? 'on' : ''}"><div class="r">${thumb(i.c, 60, true)}<div class="g"><div class="nm">${esc(i.n)}</div><div class="m s">كود ${i.c} · ${st > 0 ? 'متوفر ' + st : 'غير متوفر'}</div><div><span class="b" style="font-size:18px">${usd(i.p)}</span> <span class="m s">${ll(i.p)}</span></div></div>
    ${n ? '' : `<button class="add" data-a="inc" data-v="${i.c}">أضف</button>`}</div>
    ${n ? `<div class="r" style="margin-top:8px"><span class="b">${usd(r2(i.p * n))}</span><div class="step"><button data-a="dec" data-v="${i.c}" aria-label="ناقص">−</button><input data-c="${i.c}" inputmode="numeric" value="${n}" aria-label="الكمية"><button class="p" data-a="inc" data-v="${i.c}" aria-label="زائد">+</button></div></div>` : ''}
    ${n > st ? '<div class="warn s" style="margin-top:8px">الكمية أكثر من المخزون. تأكد من القطع، وفيك تكمّل.</div>' : ''}</div>`; }).join('') +
    (more > 0 ? `<div class="m" style="text-align:center">في ${more} صنف بعد. اكتب بالبحث لتلاقيهم.</div>` : '') + (a.length ? '' : `<div class="m" style="text-align:center;padding:30px 0">${cat().items.length ? 'ما في صنف بهالاسم. جرّب كلمة أقصر أو الكود.' : 'الأصناف بعدها ما نزلت. لازم انترنت لأول مرة.'}</div>`);
}
const foot = () => { const l = lines(); return `<div class="g"><div class="m s">${l.length ? l.length + ' أصناف · ' + l.reduce((t, x) => t + x.q, 0) + ' قطع' : 'الطلب فاضي'}</div><div class="tot">${usd(sub())}</div></div><button class="go" data-a="go" data-v="confirm" ${l.length ? '' : 'disabled'}>متابعة</button>`; };
const foot2 = () => { const p = price(); return `<div class="g"><div class="tot">${usd(p.v)}</div><div class="m s">${ll(p.v)}</div></div><button class="go" data-a="save" ${p.bad ? 'disabled' : ''}>حفظ البيع</button>`; };
const pval = (k) => (k < 0 ? Math.ceil(sub() * (100 + k) - 1e-6) : Math.floor(sub() * (100 + k) + 1e-6)) / 100;
const pcts = () => { const p = price(); return [-10, -5, 0, 5, 10].map((k) => { const v = k ? pval(k) : sub(); return `<button data-a="pct" data-v="${k}" class="${Math.abs(p.v - v) < 0.001 ? 'on' : ''}">${k > 0 ? '+' : k < 0 ? '−' : ''}${Math.abs(k)}%</button>`; }).join(''); };
const badBox = () => { const p = price(); return p.bad ? `<div class="err s">${p.valid ? `مسموح من ${usd(p.lo)} إلى ${usd(p.hi)}. لأكثر من هيك، راجع المالك.` : 'اكتب مبلغ صحيح.'}</div>` : ''; };
const paintList = () => { const f = document.activeElement, c = f && f.dataset ? f.dataset.c : null; if (c) return; $('#list').innerHTML = list(); $('#foot').innerHTML = foot(); };
const paintPrice = () => { $('#pct').innerHTML = pcts(); $('#bad').innerHTML = badBox(); $('#foot').innerHTML = foot2(); };
function render(keep) { const m = $('main'), y = keep && m ? m.scrollTop : 0; $('#app').innerHTML = V[S.screen](); if (y && $('main')) $('main').scrollTop = y; }
const go = (s) => { if (s === 'home') { S.range = 'day'; S.day = ''; } S.screen = s; S.msg = ''; if (s === 'detail') S.reason = ''; render(); };
function logout(msg) { S.pinOk = ''; S.pin = ''; S.cart = {}; S.hist = null; S.range = 'day'; S.day = ''; S.screen = 'login'; S.msg = msg || ''; render(); }

async function login() {
  const pin = S.pin; S.msg = ''; render();
  if (!S.user) { S.pin = ''; S.msg = 'اختر الاسم أولاً.'; return render(); }
  const h = await hash(pin);
  if (D.pins[S.user] === h) { S.pinOk = pin; S.pin = ''; go('home'); sync(); return; }   // works without internet after the first time
  S.sync = 'busy'; render();
  const user = S.user, r = await sync(pin); S.pin = ''; if (S.sync === 'busy') S.sync = 'idle';
  if (r && r.ok && user === S.user) { D.pins[user] = h; save('pins'); S.pinOk = pin; go('home'); sendEdits(); return; }
  S.msg = !r ? 'ما في اتصال. أول دخول بدو انترنت.' : { pin: 'الرقم السري غلط.', locked: 'محاولات كثيرة. جرّب بعد 10 دقائق.', key: 'كود الاتصال تغيّر. اضغط "الاتصال" وحط الكود الجديد.' }[r.error] || 'الملف ما عم يجاوب. جرّب بعد شوي.';
  render();
}
async function pair() {
  const m = $('#code').value.replace(/\s/g, '').match(/^(https?:\/\/[^#]+)#([0-9a-f]{32})$/), old = D.conn;
  if (!m || !(/^https:\/\/script\.google\.com\//.test(m[1]) || /^http:\/\/localhost[:/]/.test(m[1]))) { S.msg = 'الكود ناقص أو غلط. انسخه كله من الملف.'; return render(); }
  D.conn = { url: m[1], key: m[2] }; S.msg = ''; S.sync = 'busy'; render();
  let r = null; try { r = await call({ action: 'pair' }); } catch (e) {}
  S.sync = 'idle';
  if (r && r.ok) { D.users = r.users; D.pins = {}; save('conn'); save('users'); save('pins'); S.user = ''; return go('login'); }
  D.conn = old; S.msg = !r ? 'ما قدر يتصل. تأكد من الانترنت، وإنو الـ Web app مفتوح لـ Anyone.' : r.error === 'key' ? 'الكود قديم أو غلط.' : 'لازم المالك يعمل Setup بالملف أولاً.'; render();
}
let saving = false;
function saveSale() {
  const p = price(), l = lines(); if (saving || p.bad || !l.length) return;
  saving = true;
  const o = { id: uid(), date: today(), time: time(), by: S.user, pay: S.pay, note: S.note.trim(), total: p.v, lines: l.map((x) => ({ c: x.i.c, q: x.q, p: x.i.p, n: x.i.n })) };
  D.queue.push(o);
  try { save('queue'); } catch (e) { D.queue.pop(); saving = false; return toast('ذاكرة التلفون ممتلئة. البيع ما انحفظ.'); }
  S.last = { id: o.id, no: '', total: o.total }; S.cart = {}; S.final = null; S.note = ''; S.pay = 'usd'; S.sync = 'busy'; go('done'); saving = false; sync();
}
const setQty = (c, n) => { n = Math.max(0, Math.min(10000, Math.floor(n) || 0)); if (n) S.cart[c] = n; else delete S.cart[c]; S.final = null; };
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; const v = b.dataset.v;
  ({ go: () => go(v), user: () => { S.user = v; S.pin = ''; S.msg = ''; render(); }, pair, logout: () => logout(), sync: () => sync(),
    key: () => { if (S.sync === 'busy' && !S.pinOk && busy) return; S.pin = v === '⌫' ? S.pin.slice(0, -1) : (S.pin + v).slice(0, 4); if (S.pin.length === 4) login(); else render(); },
    new: () => { S.cart = {}; S.q = ''; S.final = null; S.note = ''; S.pay = 'usd'; go('order'); },
    period: () => { S.period = v; render(true); }, range: () => { S.range = v; S.day = ''; render(); if (v !== 'day') loadHist(); }, day: () => { S.day = S.day === v ? '' : v; render(true); }, hist: () => loadHist(true), inc: () => { setQty(v, (S.cart[v] || 0) + 1); if (document.activeElement.dataset.c) document.activeElement.blur(); paintList(); }, dec: () => { setQty(v, (S.cart[v] || 0) - 1); if (document.activeElement.dataset.c) document.activeElement.blur(); paintList(); },
    pct: () => { S.final = v === '0' ? null : pval(+v).toFixed(2); $('#fin').value = S.final === null ? sub().toFixed(2) : S.final; paintPrice(); }, pay: () => { S.pay = v; render(true); }, save: saveSale,
    open: () => { S.open = v; go('detail'); }, reason: () => { S.reason = v; render(true); },
    cancel: () => { const o = ranged().find((x) => x.id === S.open); if (!o || !S.reason) return; D.cancels.push({ id: o.id, by: S.user, date: today(), reason: S.reason }); save('cancels'); go('orders'); toast('انلغى الطلب'); sync(); } }[b.dataset.a] || (() => A3[b.dataset.a](v, b)))();
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'q') { S.q = t.value; paintList(); $('#list').scrollTop = 0; } else if (t.id === 'fin') { S.final = t.value; paintPrice(); } else if (t.id === 'note') S.note = t.value;
  else if (t.dataset.c) { setQty(t.dataset.c, +digits(t.value)); $('#foot').innerHTML = foot(); }
});
document.addEventListener('focusin', (e) => { if (e.target.dataset.c || e.target.id === 'fin') e.target.select(); });
document.addEventListener('focusout', (e) => { if (e.target.dataset.c) setTimeout(() => { if (S.screen === 'order') paintList(); }, 150); });
window.onBack = () => { if (closeCam()) return true; const b = { order: 'home', confirm: 'order', orders: 'home', detail: 'orders', done: 'home', items: 'home', item: S.itemBack, pick: S.pickBack }[S.screen]; if (b) { go(b); return true; } return false; };
