'use strict';
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// iPhone keeps separate storage for Safari and for the Home Screen icon, so connecting is only offered inside the icon.
if (ios && !standalone) {
  const steps = () => `<div class="login"><div><h1 style="font-size:30px">عالم الالكترونيات</h1><div>أول شي ضيف التطبيق على الشاشة الرئيسية</div></div>
    <div class="steps"><ol><li>افتح هالصفحة بـ <b>Safari</b>.</li><li>اضغط زر المشاركة <b>Share</b>.</li><li>اختر <b>Add to Home Screen</b> (إضافة إلى الشاشة الرئيسية).</li><li>اضغط <b>Add</b>.</li><li>سكّر Safari وافتح أيقونة <b>المبيعات</b>، وحط كود الاتصال هونيك.</li></ol></div></div>`;
  V.pair = steps; V.login = steps; render();
}
// keep the total and the save button above the iPhone keyboard
const vv = window.visualViewport;
if (vv) {
  const fit = () => {
    const kb = innerHeight - vv.height > 120;
    document.documentElement.style.setProperty('--h', kb ? vv.height + 'px' : '100%');
    document.body.classList.toggle('kb', kb);
    if (kb) { scrollTo(0, 0); const f = document.activeElement; if (f && f.closest('main')) f.scrollIntoView({ block: 'center' }); }
  };
  vv.addEventListener('resize', fit);
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) {
  // a new version replaces the old one by itself, but never in the middle of a sale
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && (S.screen === 'login' || S.screen === 'home') && !S.pin && !busy && !CM.on) location.reload(); });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
