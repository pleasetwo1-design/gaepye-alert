// 화면·자료는 항상 새로 받고, 안 되면(오프라인) 저장본으로. 지도 프로그램은 저장본 우선
const V = 'gaepye-v23';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'welcome.js', 'exit-guard.js', 'icons/welcome.png', 'privacy.html', 'fonts/pretendard.css'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const isData = u.origin === location.origin && u.pathname.includes('/data/');
  const isPage = u.origin === location.origin && !isData;
  const isLib = u.hostname === 'cdnjs.cloudflare.com' || u.hostname === 'cdn.jsdelivr.net';
  if (!(isData || isPage || isLib)) return;  // 지도 그림 등은 그대로
  if (isData || e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(r => {
      const copy = r.clone(); if (r.ok) caches.open(V).then(c => c.put(e.request, copy)); return r;
    }).catch(() => caches.match(e.request, {ignoreSearch: true})));
    return;
  }
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => {
    const copy = r.clone(); if (r.ok) caches.open(V).then(c => c.put(e.request, copy)); return r;
  })));
});
