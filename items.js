'use strict';
// Version 3: barcodes and photos for each item.
const BAR = 'M4 6v12M8 6v12M11 6v12M15 6v12M17 6v12M20 6v12', CAM = 'M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7';
Object.assign(S, { flt: 'all', iq: '', it: 0, itemBack: 'items', pickBack: 'items', newBar: '', toCart: false, pq: '', pickC: 0 });

// ---------- photo storage on the phone
const DBNAME = 'woe-' + (window.MODE || 'real');
const idb = new Promise((ok, no) => { const r = indexedDB.open(DBNAME, 1); r.onupgradeneeded = () => { r.result.createObjectStore('photos'); r.result.createObjectStore('srv'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const db = async (st, mode, fn) => { const t = (await idb).transaction(st, mode), r = fn(t.objectStore(st)); return new Promise((ok, no) => { t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); }); };
const P = new Map();   // item code -> { v: photo version, d: picture }
const photosReady = (async () => { try { const k = await db('photos', 'readonly', (s) => s.getAllKeys()), v = await db('photos', 'readonly', (s) => s.getAll()); k.forEach((c, i) => P.set(c, v[i])); } catch (e) {} })();
async function keepPhoto(c, v, d) { P.set(c, { v, d }); await db('photos', 'readwrite', (s) => s.put({ v, d }, c)); }

// ---------- barcodes, label mark and photo of one item, with the changes still waiting on this phone
function info(c) {
  const i = item(c) || {}, r = { b: (i.b || []).slice(), nb: !!i.nb, pv: i.pv || '' };
  D.edits.forEach((e) => { if (e.c !== +c) return; if (e.t === 'link') { if (!r.b.includes(e.b)) r.b.push(e.b); r.nb = false; } else if (e.t === 'unlink') r.b = r.b.filter((x) => x !== e.b); else if (e.t === 'nobar') r.nb = e.on; else if (e.t === 'photo') r.pv = e.id; else if (e.t === 'delphoto') r.pv = ''; });
  return r;
}
const cleanBar = (s) => { const t = digits(String(s).trim()).replace(/\s/g, ''); return /^0\d{12}$/.test(t) ? t.slice(1) : t; };   // UPC and EAN forms of the same code
function find(bar) { const b = cleanBar(bar), i = cat().items.find((x) => info(x.c).b.includes(b)); return i || (/^\d{5}$/.test(b) ? item(b) : null) || null; }
const hasPhoto = (c) => { const f = info(c), p = P.get(+c); return f.pv && p ? p.d : ''; };
const thumb = (c, n, zoom) => { const d = hasPhoto(c); return d ? `<img class="th" ${zoom ? `data-a="zoom" data-v="${c}"` : ''} src="${d}" alt="" style="width:${n}px;height:${n}px">` : `<span class="th no" style="width:${n}px;height:${n}px">${ic(CAM, n * 0.45, 1.8)}</span>`; };
const stat = () => { const a = cat().items.map((i) => info(i.c)); return { n: a.length, photo: a.filter((x) => !x.pv).length, bar: a.filter((x) => !x.b.length && !x.nb).length, label: a.filter((x) => !x.b.length && x.nb).length, ready: a.filter((x) => x.pv && (x.b.length || x.nb)).length }; };

// ---------- sending the changes
let sending = false;
async function sendEdits() {
  if (sending || !S.pinOk) return;
  if (!D.edits.length) return getPhotos();
  sending = true; const user = S.user;
  try {
    while (D.edits.length && S.pinOk) {
      const e = Object.assign({}, D.edits[0]);
      if (e.t === 'photo') { await photosReady; const p = P.get(e.c); if (!p || p.v !== e.id) { D.edits.shift(); save('edits'); continue; } e.data = p.d; }   // a newer photo replaced it
      const r = await call({ action: 'edits', user, pin: S.pinOk, edits: [e] });
      if (!r.ok) break;
      const x = r.done[0], i = item(e.c); if (i && x.meta) Object.assign(i, x.meta);
      D.edits.shift(); save('data'); save('edits');
      if (x.error) { if (e.t === 'photo') { P.delete(e.c); getPhotos(); } toast({ taken: 'هالباركود مربوط بصنف تاني.', owner: 'التعديل بدو المالك.' }[x.error] || 'التعديل ما انقبل.'); }
    }
  } catch (e) {}
  sending = false; if (S.pinOk) paintStatus(true); getPhotos();
}
function edit(e) { D.edits.push(Object.assign({ id: uid(), by: S.user, at: today() + ' ' + time() }, e)); save('edits'); sendEdits(); }
let getting = false;
async function getPhotos() {
  if (getting || !S.pinOk) return; getting = true;
  try {
    await photosReady;
    const tried = new Set();
    for (;;) {
      const need = cat().items.filter((i) => i.pv && !tried.has(i.c) && (P.get(i.c) || {}).v !== i.pv && !D.edits.some((e) => e.c === i.c)).slice(0, 10); if (!need.length) break;
      const r = await call({ action: 'photos', user: S.user, pin: S.pinOk, list: need.map((i) => i.c) }); if (!r.ok) break; need.forEach((i) => tried.add(i.c));
      for (const p of r.photos) await keepPhoto(p.c, p.v, p.d);
      paintStatus(true);
    }
  } catch (e) {}
  getting = false;
}

// ---------- camera window: scanning and taking photos
const CM = { on: false, stream: null, timer: 0, kind: '', last: '', seen: 0, cand: '', candAt: 0, hold: false, back: true };
document.body.insertAdjacentHTML('beforeend', '<div id="cam" hidden></div>');
let audio; const beep = (ok) => { try { audio = audio || new AudioContext(); const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = ok ? 1250 : 320; g.gain.value = 0.15; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + (ok ? 0.09 : 0.28)); if (navigator.vibrate) navigator.vibrate(ok ? 50 : [80, 60, 80]); } catch (e) {} };
function stopStream() { clearTimeout(CM.timer); if (CM.stream) CM.stream.getTracks().forEach((t) => t.stop()); CM.stream = null; }
function closeCam() { if (!CM.on) return false; CM.on = false; stopStream(); $('#cam').hidden = true; $('#cam').innerHTML = ''; render(true); return true; }
async function openCam(kind, title) {
  Object.assign(CM, { on: true, kind, last: '', cand: '', hold: false, shot: '' }); const c = $('#cam'); c.hidden = false;
  c.innerHTML = `<header><button data-a="camX" aria-label="إغلاق">${ic('M6 6l12 12M18 6L6 18')}</button><h1>${esc(title)}</h1><button data-a="flip" id="flip" hidden>تبديل الكاميرا</button></header>
    <div class="view ${kind === 'photo' ? 'sq' : ''}"><video id="vid" playsinline muted autoplay></video><img id="shot" alt="" hidden><div class="frame"></div><div id="camMsg">عم تفتح الكاميرا...</div></div>
    <div class="under"><div id="camInfo"></div>${kind === 'photo' ? '<div id="camBtn"></div>' : `<form id="man" class="r"><input id="manIn" class="box l" inputmode="numeric" autocomplete="off" placeholder="أو اكتب رقم الباركود"><button class="add">تم</button></form><label class="alt file">سكان من صورة<input type="file" accept="image/*" data-file="bar"></label>`}</div>`;
  if (kind === 'photo') camButtons();
  await startStream();
}
async function startStream() {
  stopStream(); const msg = (t) => { const m = $('#camMsg'); if (m) { m.textContent = t; m.hidden = !t; } };
  if (!navigator.mediaDevices) return msg('الكاميرا مش متوفرة هون. فيك تستعمل صورة.');
  try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: CM.back ? 'environment' : 'user' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (!CM.on) return st.getTracks().forEach((t) => t.stop());
    CM.stream = st; const v = $('#vid'), t = st.getVideoTracks()[0]; v.srcObject = st; await v.play().catch(() => {}); msg('');
    try { if ((t.getCapabilities().focusMode || []).includes('continuous')) t.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}); } catch (e) {}
    v.style.transform = (t.getSettings().facingMode || 'user') === 'user' ? 'scaleX(-1)' : '';
    const n = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').length; if ($('#flip')) $('#flip').hidden = n < 2;
    if (CM.kind !== 'photo') tick();
  } catch (e) { msg(e.name === 'NotAllowedError' ? 'اسمح باستعمال الكاميرا من إعدادات المتصفح، وجرّب من جديد.' : e.name === 'NotFoundError' ? 'ما في كاميرا على هالجهاز. اكتب الرقم أو استعمل صورة.' : 'الكاميرا ما فتحت. يمكن برنامج تاني عم يستعملها.'); }
}
const FORMATS = ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39'];
let engine; const reader = () => engine || (engine = loadReader());
async function decode(data) { const z = await reader(), r = await z.readBarcodes(data, { formats: FORMATS, tryHarder: true, tryRotate: true, maxNumberOfSymbols: 1 }); const t = r[0] && r[0].isValid !== false ? cleanBar(r[0].text) : ''; return t.length >= 4 ? t : ''; }
const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
async function tick() {
  if (!CM.on || CM.kind === 'photo') return; const v = $('#vid');
  try {
    if (v && v.videoWidth && !CM.hold) {
      const k = Math.min(1, 1280 / v.videoWidth); cv.width = v.videoWidth * k; cv.height = v.videoHeight * k; cx.drawImage(v, 0, 0, cv.width, cv.height);
      const t = await decode(cx.getImageData(0, 0, cv.width, cv.height)), now = Date.now();
      if (CM.on && !CM.hold && t) {
        if (t === CM.last && now - CM.seen < 1000) CM.seen = now;                              // still in front of the camera: count it once
        else if (t === CM.cand && now - CM.candAt < 900) { CM.last = t; CM.seen = now; CM.cand = ''; gotBar(t); }   // read the same twice before using it
        else { CM.cand = t; CM.candAt = now; }
      }
    }
  } catch (e) { const m = $('#camMsg'); if (m) { m.hidden = false; m.textContent = 'السكانر ما اشتغل. اكتب الرقم.'; } }
  if (CM.on) CM.timer = setTimeout(tick, 90);
}
function gotBar(raw) {
  const b = cleanBar(raw); if (!b) return; const i = find(b), kind = CM.on ? CM.kind : S.screen === 'order' ? 'sale' : S.screen === 'item' ? 'link' : 'prep';
  if (kind === 'photo') return;
  if (kind === 'sale') {
    if (i) { setQty(i.c, (S.cart[i.c] || 0) + 1); beep(true); if (CM.on) saleInfo(i.c); else { S.q = ''; if ($('#q')) $('#q').value = ''; paintList(true); toast('انضاف: ' + i.n); } }
    else { beep(false); if (CM.on) unknown(b); else startPick(b, true, 'order'); }
  } else if (kind === 'link') {
    if (i && i.c !== S.it) { beep(false); note(`<div class="err">هالباركود مربوط بـ: ${esc(i.n)}</div>`); }
    else if (i && info(i.c).b.includes(b)) { beep(true); note('<div class="ok">هالباركود مربوط من قبل بهالصنف.</div>'); }
    else if (i) { beep(false); note('<div class="err">هيدا كود الصنف نفسه، مش باركود المصنع.</div>'); }
    else { beep(true); link(S.it, b); closeCam(); toast('انربط الباركود'); }
  } else { beep(!!i); closeCam(); if (i) openItem(i.c, 'items'); else startPick(b, false, 'items'); }
}
const note = (h) => { const e = $('#camInfo'); if (e) e.innerHTML = h; else toast(h.replace(/<[^>]+>/g, '')); };
function saleInfo(c) {
  const i = item(c), n = S.cart[c] || 0, st = i.s - (reserved()[c] || 0);
  note(`<div class="it on"><div class="r">${thumb(c, 60)}<div class="g"><div class="nm">${esc(i.n)}</div><div class="b">${usd(i.p)}</div></div><div class="step"><button data-a="sDec" data-v="${c}" aria-label="ناقص">−</button><b style="min-width:34px;text-align:center;font-size:20px">${n}</b><button class="p" data-a="sInc" data-v="${c}" aria-label="زائد">+</button></div></div>${n > st ? '<div class="warn s" style="margin-top:8px">أكثر من المخزون</div>' : ''}</div>
    <div class="r"><span>${lines().length} أصناف · <b>${usd(sub())}</b></span><button class="go" style="height:48px" data-a="camX">خلصت</button></div>`);
}
function unknown(b) { CM.hold = true; note(`<div class="warn">باركود جديد: <span class="l">${esc(b)}</span></div><div class="r"><button class="go g" style="height:48px;padding:0 8px" data-a="pickSale" data-v="${esc(b)}">ربطه بصنف</button><button class="alt" data-a="resume">تجاهل</button></div>`); }
const link = (c, b) => edit({ t: 'link', c: +c, b });

// ---------- photo
function camButtons() {
  $('#camBtn').innerHTML = CM.shot ? '<div class="r"><button class="go g" data-a="usePhoto">حفظ الصورة</button><button class="alt" data-a="retake">إعادة</button></div>'
    : '<div class="r"><button class="go g" data-a="snap">صوّر</button><label class="alt file">من الصور<input type="file" accept="image/*" data-file="photo"></label></div>';
}
function square(src, w, h) { const n = Math.min(w, h), c = document.createElement('canvas'); c.width = c.height = Math.min(600, n); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, (w - n) / 2, (h - n) / 2, n, n, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.75); }
function preview(d) { CM.shot = d; const s = $('#shot'); s.src = d; s.hidden = false; $('#camMsg').hidden = true; camButtons(); }

// ---------- pages
const openItem = (c, back) => { S.it = +c; S.itemBack = back; S.del = ''; go('item'); };
function startPick(b, toCart, back) { Object.assign(S, { newBar: b, toCart, pickBack: back, pq: '', pickC: 0 }); go('pick'); }
const prepCard = () => { const s = stat(); return s.n && s.ready < s.n ? `<button class="card prep" data-a="go" data-v="items"><span class="r"><span class="b">تجهيز الأصناف</span><span class="m">${s.ready} من ${s.n}</span></span><span class="barp"><i style="width:${100 * s.ready / s.n}%"></i></span></button>` : ''; };
const badges = (f) => (f.pv ? '' : '<span class="tag">بدون صورة</span>') + (f.b.length ? '' : f.nb ? '<span class="tag blue">بدها لصاقة</span>' : '<span class="tag">بدون باركود</span>');
const FLT = { all: ['الكل', () => true], photo: ['بدون صورة', (f) => !f.pv], bar: ['بدون باركود', (f) => !f.b.length && !f.nb], label: ['بدها لصاقة', (f) => !f.b.length && f.nb] };
const hit = (q) => { const w = norm(q).split(/\s+/).filter(Boolean); return (i) => { const t = norm(i.n + ' ' + i.e + ' ' + i.c + ' ' + info(i.c).b.join(' ')); return w.every((x) => t.includes(x)); }; };
const rows = (a, act) => a.slice(0, 60).map((i) => `<button class="ord r" data-a="${act}" data-v="${i.c}">${thumb(i.c, 56)}<span class="g"><span class="nm">${esc(i.n)}</span><br><span class="m s">كود ${i.c} · ${usd(i.p)}</span><br>${badges(info(i.c))}</span></button>`).join('') + (a.length > 60 ? `<div class="m" style="text-align:center">في ${a.length - 60} صنف بعد. استعمل البحث.</div>` : a.length ? '' : '<div class="m" style="text-align:center;padding:30px 0">ما في أصناف هون.</div>');
const itemList = () => rows(cat().items.filter((i) => FLT[S.flt][1](info(i.c))).filter(hit(S.iq)), 'item');
const chips = () => { const s = stat(), n = { all: s.n, photo: s.photo, bar: s.bar, label: s.label }; return Object.keys(FLT).map((k) => `<button data-a="flt" data-v="${k}" class="${S.flt === k ? 'on' : ''}">${FLT[k][0]} ${n[k]}</button>`).join(''); };
function paintItems() { if (S.screen !== 'items') return; $('#chips').innerHTML = chips(); $('#il').innerHTML = itemList(); }
V.items = () => { const s = stat(); return head('الأصناف') + `<div class="find">${ic('M20 20l-4.3-4.3M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0')}<input id="iq" value="${esc(S.iq)}" placeholder="اسم، كود أو باركود" aria-label="بحث" autocomplete="off"><button data-a="scanPrep" class="scan" aria-label="سكان">${ic(BAR, 26, 2)}</button></div>
  <main><button class="go" data-a="scanPrep"><span class="r" style="justify-content:center">${ic(BAR, 26, 2.4)}سكان صنف وتجهيزه</span></button><div class="card" style="gap:6px"><div class="r"><span class="b">جاهز</span><span class="b">${s.ready} من ${s.n}</span></div><span class="barp"><i style="width:${s.n ? 100 * s.ready / s.n : 0}%"></i></span></div><div class="chips" id="chips">${chips()}</div><div id="il" class="il">${itemList()}</div></main>` + nav(); };
V.item = () => {
  const i = item(S.it); if (!i) return V.items(); const f = info(i.c), own = isOwner(), d = hasPhoto(i.c);
  const lock = '<div class="m s">التغيير أو الحذف من المالك فقط.</div>';
  return head('الصنف', S.itemBack) + `<main><div class="card">${d ? `<img class="bigp" src="${d}" alt="">` : `<button class="bigp no" data-a="photo">${ic(CAM, 54, 1.6)}<span class="b">${f.pv ? 'عم تنزل الصورة...' : 'خود صورة'}</span></button>`}
    <div><div class="b" style="font-size:20px">${esc(i.n)}</div><div class="m s">${esc(i.e)}</div></div><div class="r"><span class="b" style="font-size:24px">${usd(i.p)}</span><span class="m">${ll(i.p)}</span></div><div class="r m s"><span>كود ${i.c}</span><span>${i.s > 0 ? 'متوفر ' + i.s : 'غير متوفر'}</span></div>
    ${f.pv ? (own ? `<div class="r"><button class="alt g" data-a="photo">تغيير الصورة</button><button class="alt red" data-a="delPhoto">${S.del === 'photo' ? 'أكيد؟ حذف' : 'حذف'}</button></div>` : lock) : ''}</div>
    <div class="card"><div class="b">الباركود</div>${f.b.map((b) => `<div class="r bar"><span class="l b">${esc(b)}</span>${own ? `<button class="alt red" data-a="unlink" data-v="${esc(b)}">${S.del === b ? 'أكيد؟ حذف' : 'حذف'}</button>` : ''}</div>`).join('')}
    ${!f.b.length && f.nb ? `<div class="ok">بدها لصاقة. منطبعها بالكود ${i.c} لما يجي البرنتر.</div>` : ''}
    <button class="${f.b.length || f.nb ? 'alt' : 'go'}" data-a="scanLink">${f.b.length ? 'زيد باركود تاني' : 'سكان باركود المصنع'}</button>
    ${f.b.length ? '' : `<button class="alt" data-a="nobar" data-v="${f.nb ? '' : 1}">${f.nb ? 'لقيت باركود، شيل علامة اللصاقة' : 'ما في باركود، بدها لصاقة'}</button>`}</div></main>
    <div class="foot"><button class="go g" data-a="scanPrep">سكان الصنف التالي</button></div>`;
};
const pickList = () => { const a = cat().items.filter(hit(S.pq)), z = (i) => (info(i.c).b.length ? 1 : 0); return rows(a.slice().sort((x, y) => z(x) - z(y)), 'choose'); };
V.pick = () => head('باركود جديد', S.pickBack) + `<div class="find">${ic('M20 20l-4.3-4.3M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0')}<input id="pq" value="${esc(S.pq)}" placeholder="أي صنف هيدا؟" aria-label="بحث" autocomplete="off"></div>
  <main><div class="warn">الباركود <span class="l">${esc(S.newBar)}</span> مش مربوط. اختر الصنف.</div><div id="pl" class="il">${pickList()}</div><div class="m s" style="text-align:center">إذا الصنف مش باللائحة، المالك بيزيده بصفحة New Orders.</div></main>
  ${S.pickC ? `<div class="foot" style="flex-wrap:wrap"><div class="r" style="width:100%">${thumb(S.pickC, 52)}<span class="g nm">${esc(item(S.pickC).n)}</span></div><button class="go g" data-a="linkOk">ربط${S.toCart ? ' وزيده عالطلب' : ''}</button><button class="alt" data-a="linkNo">لا</button></div>` : ''}`;

const A3 = {
  scanSale: () => openCam('sale', 'سكان للبيع'), scanPrep: () => openCam('prep', 'سكان صنف'), scanLink: () => openCam('link', 'باركود المصنع'), camX: () => closeCam(),
  flip: () => { CM.back = !CM.back; startStream(); }, resume: () => { CM.hold = false; CM.seen = Date.now(); note(''); },
  sInc: (c) => { setQty(c, (S.cart[c] || 0) + 1); saleInfo(+c); }, sDec: (c) => { setQty(c, (S.cart[c] || 0) - 1); saleInfo(+c); },
  pickSale: (b) => { closeCam(); startPick(b, true, 'order'); }, flt: (k) => { S.flt = k; paintItems(); }, item: (c) => openItem(c, 'items'), choose: (c) => { S.pickC = +c; render(true); }, linkNo: () => { S.pickC = 0; render(true); },
  linkOk: () => { const c = S.pickC; if (find(S.newBar)) { toast('هالباركود مربوط بصنف تاني.'); return go(S.pickBack); } link(c, S.newBar); if (S.toCart) { setQty(c, (S.cart[c] || 0) + 1); S.q = ''; go('order'); openCam('sale', 'سكان للبيع'); CM.last = S.newBar; CM.seen = Date.now() + 4000; saleInfo(c); } else openItem(c, 'items'); toast('انربط الباركود'); },
  nobar: (v) => { edit({ t: 'nobar', c: S.it, on: !!v }); render(true); },
  unlink: (b) => { if (S.del !== b) { S.del = b; return render(true); } S.del = ''; edit({ t: 'unlink', c: S.it, b }); render(true); },
  delPhoto: () => { if (S.del !== 'photo') { S.del = 'photo'; return render(true); } S.del = ''; P.delete(S.it); db('photos', 'readwrite', (s) => s.delete(S.it)); edit({ t: 'delphoto', c: S.it }); render(true); },
  photo: () => { const f = info(S.it); if (f.pv && !isOwner()) return; openCam('photo', 'صورة الصنف'); },
  snap: () => { const v = $('#vid'); if (!v || !v.videoWidth) return toast('الكاميرا بعدها ما فتحت.'); preview(square(v, v.videoWidth, v.videoHeight)); }, retake: () => { CM.shot = ''; $('#shot').hidden = true; camButtons(); },
  usePhoto: async () => { const id = uid(), c = S.it, d = CM.shot; if (!d) return; CM.shot = ''; try { await keepPhoto(c, id, d); } catch (e) { return toast('ذاكرة التلفون ممتلئة. الصورة ما انحفظت.'); } D.edits = D.edits.filter((e) => !(e.t === 'photo' && e.c === c && e !== (sending && D.edits[0]))); edit({ t: 'photo', id, c }); closeCam(); toast('انحفظت الصورة'); },
  zoom: (c) => { $('#cam').hidden = false; CM.on = true; CM.kind = 'photo'; $('#cam').innerHTML = `<header><button data-a="camX" aria-label="إغلاق">${ic('M6 6l12 12M18 6L6 18')}</button><h1>${esc(item(c).n)}</h1></header><div class="view sq"><img src="${hasPhoto(c)}" alt=""></div>`; }
};
document.addEventListener('input', (e) => { if (e.target.id === 'iq') { S.iq = e.target.value; $('#il').innerHTML = itemList(); } else if (e.target.id === 'pq') { S.pq = e.target.value; $('#pl').innerHTML = pickList(); } });
document.addEventListener('submit', (e) => { if (e.target.id !== 'man') return; e.preventDefault(); const v = $('#manIn').value; $('#manIn').value = ''; if (cleanBar(v)) { CM.hold = false; gotBar(v); } });
document.addEventListener('change', async (e) => {
  const k = e.target.dataset.file, f = e.target.files && e.target.files[0]; if (!k || !f) return; e.target.value = '';
  try {
    const u = URL.createObjectURL(f), m = new Image(); m.src = u; await m.decode();
    if (k === 'photo') preview(square(m, m.naturalWidth, m.naturalHeight));
    else { const z = Math.min(1, 2000 / Math.max(m.naturalWidth, m.naturalHeight)); cv.width = m.naturalWidth * z; cv.height = m.naturalHeight * z; cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(m, 0, 0, cv.width, cv.height); const t = await decode(cx.getImageData(0, 0, cv.width, cv.height)); if (t) { CM.hold = false; gotBar(t); } else { beep(false); note('<div class="err">ما لقينا باركود بهالصورة.</div>'); } }
    URL.revokeObjectURL(u);
  } catch (x) { note('<div class="err">الصورة ما فتحت.</div>'); }
});
// a hand scanner types the number very fast and ends with Enter
let buf = '', bufAt = 0;
document.addEventListener('keydown', (e) => {
  const t = e.target;
  if (e.key === 'Enter' && (t.id === 'q' || t.id === 'iq')) { const v = cleanBar(t.value); if (/^\d{8,14}$/.test(v) || find(v)) { e.preventDefault(); t.value = ''; S.q = S.iq = ''; gotBar(v); } return; }
  if (/^(INPUT|TEXTAREA)$/.test(t.tagName) || !(CM.on ? CM.kind !== 'photo' : ['order', 'items', 'item'].includes(S.screen))) return;
  if (e.timeStamp - bufAt > 80) buf = ''; bufAt = e.timeStamp;
  if (e.key === 'Enter') { if (buf.length >= 4) { e.preventDefault(); const b = buf; buf = ''; CM.hold = false; gotBar(b); } } else if (e.key.length === 1) buf += e.key;
});
addEventListener('pagehide', stopStream);
document.addEventListener('visibilitychange', () => { if (!CM.on || !$('#vid')) return; if (document.hidden) stopStream(); else startStream(); });
photosReady.then(() => S.pinOk && paintStatus(true));
render();
