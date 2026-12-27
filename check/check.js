// 올인영업 올리기 전·뒤 자동 확인.  node check/check.js          이 폴더의 화면을 확인
//                                   node check/check.js --live   운영 주소(radar.gotganlink.com)를 확인
// 방문 세기는 항상 막아 우리 확인이 손님 숫자에 섞이지 않는다. 실제 휴대폰 확인을 대신하지는 않는다.
const fs = require('fs'), path = require('path'), http = require('http'), cp = require('child_process');
let pw; try { pw = require('playwright'); } catch (e) { pw = require('playwright-core'); }

const ROOT = process.env.CHECK_ROOT || path.resolve(__dirname, '..');
const LIVE = process.argv.includes('--live');
const LIVE_URL = 'https://radar.gotganlink.com/';
const SHOTS = path.join(__dirname, 'shots');
let failed = 0;
const ok = (name, cond, extra = '') => { if (!cond) failed++; console.log(cond ? '통과' : '실패', name, cond ? '' : extra); };

function fileChecks() {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const sw = read('sw.js'), html = read('index.html');
  const shell = (sw.match(/SHELL\s*=\s*\[([^\]]*)\]/) || [, ''])[1].match(/'[^']+'/g) || [];
  const missing = shell.map(s => s.slice(1, -1)).filter(f => f !== './' && f !== 'fonts/pretendard.css' && !fs.existsSync(path.join(ROOT, f)));
  ok('저장 목록(sw.js)의 파일이 모두 있음', shell.length > 0 && !missing.length, missing.join());
  ok('방문 세기 줄이 남아 있음', /count\.js"[^>]*data-app="radar"/.test(html));
  ok('방침에 시행일이 있음(빈칸 아님)', /시행일:\s*\d{4}년 \d{1,2}월 \d{1,2}일/.test(read('privacy.html')));
  try {
    const git = a => cp.execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const changed = git(['diff', '--name-only', 'origin/main']).split('\n').filter(f => /^(index\.html|exit-guard\.js|welcome\.js|manifest\.webmanifest|privacy\.html)$/.test(f));
    const ver = s => +(s.match(/gaepye-v(\d+)/) || [0, 0])[1];
    ok('화면이 바뀌면 저장 이름(sw.js)도 올라감', !changed.length || ver(sw) > ver(git(['show', 'origin/main:sw.js'])), changed.join());
  } catch (e) { console.log('건너뜀 저장 이름 비교(origin/main 없음)'); }
}

function serve() {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
  const srv = http.createServer((req, res) => {
    let p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    if (p.endsWith(path.sep) || p === ROOT) p = path.join(p, 'index.html');
    fs.readFile(p, (err, body) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(body); });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}

const PHONE = { viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36' };
const day = n => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };

// 가로로 넘치거나 화면 밖으로 잘린 입력칸·단추
const cut = p => p.evaluate(() => {
  const out = [];
  if (document.documentElement.scrollWidth > innerWidth) out.push('화면 가로 넘침');
  for (const el of document.querySelectorAll('input,select,textarea,button')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || el.closest('[hidden]') || getComputedStyle(el).visibility === 'hidden') continue;
    let box = el.parentElement; while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowX)) box = box.parentElement;
    if (!box && r.top < innerHeight && r.bottom > 0 && (r.left < -1 || r.right > innerWidth + 1)) out.push(el.id || el.textContent.trim().slice(0, 10) || el.tagName);
  }
  return out;
});

(async () => {
  fileChecks();
  const srv = LIVE ? null : await serve();
  const url = (LIVE ? LIVE_URL : `http://127.0.0.1:${srv.address().port}/`) + '?nowelcome&nocount';
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } : undefined;
  let browser;
  try { browser = await pw.chromium.launch({ proxy, channel: process.env.CHECK_CHANNEL || undefined }); }
  catch (e) { browser = await pw.chromium.launch({ proxy, channel: 'chrome' }); }
  fs.mkdirSync(SHOTS, { recursive: true });

  const open = async (opts, store) => {
    const ctx = await browser.newContext({ ...opts, ignoreHTTPSErrors: !!proxy, serviceWorkers: 'block' });
    await ctx.route(/count\.js|supabase\.co/, r => r.fulfill({ body: '', contentType: 'text/javascript' }));
    // 휴대폰 크롬의 CloseWatcher는 시험 도구의 '뒤로'로 누를 수 없어, 같은 일을 하는 history 방식으로 확인
    await ctx.addInitScript(s => { delete window.CloseWatcher; if (s && !sessionStorage.getItem('seeded')) { localStorage.setItem('gaepye.v2', s); sessionStorage.setItem('seeded', '1'); } }, store || null);
    const p = await ctx.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(e.message));
    await p.goto(url); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA, null, { timeout: 40000 });
    return p;
  };

  // 1. 첫 화면과 목록
  let p = await open(PHONE);
  const info = await p.evaluate(() => ({ sample: !!DATA.sample, n: DATA.opened.length, today: DATA.today, cards: document.querySelectorAll('.card').length }));
  ok('첫 화면에 실제 자료가 1건 이상', !info.sample && info.n > 0 && info.cards > 0, JSON.stringify(info));
  if (LIVE) ok('운영 자료가 3일 안의 것', info.today >= day(-3), info.today);
  let bad = await cut(p); ok('첫 화면 잘림 없음(휴대폰)', !bad.length, bad.join());
  await p.screenshot({ path: path.join(SHOTS, '1-첫화면.png') });

  // 2. 내 조건 창: 잘림, 뒤로 가기
  await p.click('#cond'); bad = await cut(p); ok('내 조건 창 잘림 없음', !bad.length, bad.join());
  await p.screenshot({ path: path.join(SHOTS, '2-내조건.png') });
  await p.goBack(); ok('뒤로 1번: 내 조건 창만 닫힘', await p.evaluate(() => document.querySelector('#fsheet').hidden));

  // 3. 지역을 고른 첫 화면('이번 주 갈 곳')과 저장한 방문 기록
  const region = await p.evaluate(() => { const c = {}; rowsOf('opened', { noJob: 1 }).forEach(r => { if (r.lat != null && r.sido && r.sigungu) { const k = r.sido + '|' + r.sigungu; (c[k] = c[k] || []).push(r); } });
    const [k, rows] = Object.entries(c).sort((a, b) => b[1].length - a[1].length)[0]; const [sido, sgg] = k.split('|'); const r = rows[0]; return { sido, sgg, r, id: rid(r, 'opened') }; });
  const rec = { r: region.r, memo: '', done: true, at: 1, res: 'absent', vat: Date.now() - 6 * 864e5, next: day(-1), nextAt: Date.now() - 6 * 864e5 };
  const store = JSON.stringify({ cond: { sido: region.sido, sgg: region.sgg, days: 7 }, visits: { [region.id]: rec, 'opened|깨진줄': 123 } });
  p = await open(PHONE, store);
  ok('지역을 고르면 이번 주 갈 곳이 나옴', await p.locator('#week .wc').count() > 0);
  // 지도 프로그램은 지역을 고른 뒤에야 받는다. 받을 수 있는 컴퓨터인데 안 뜨면 실패
  const mapUp = await p.waitForFunction(() => typeof L !== 'undefined' && L.maplibreGL && document.querySelector('#map .leaflet-marker-pane *') && document.querySelector('#map canvas'), null, { timeout: 20000 }).then(() => true, () => false);
  await p.waitForTimeout(3000);
  const reach = async u => { try { return (await fetch(u, { signal: AbortSignal.timeout(10000) })).ok; } catch (e) { return false; } };
  const canGet = mapUp || (await reach('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js') && await reach('https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js') && await reach('https://tiles.openfreemap.org/styles/liberty'));
  if (!canGet) console.log('건너뜀 지도 확인(이 컴퓨터에서 지도 서버에 닿지 않음)');
  else ok('지도와 가게 표시가 뜸', mapUp && await p.evaluate(() => document.querySelector('#mapFail').hidden), mapUp ? '바탕 지도 실패 알림' : '20초 안에 안 뜸');
  ok('깨진 줄이 있어도 다른 방문 기록이 남음', await p.evaluate(id => !!visits[id] && visits[id].res === 'absent', region.id));
  bad = await cut(p); ok('이번 주 화면 잘림 없음', !bad.length, bad.join());
  await p.screenshot({ path: path.join(SHOTS, '3-이번주.png') });
  const card = p.locator(`#week .wc[data-id="${region.id.replace(/["\\]/g, '\\$&')}"]`);
  const got = () => p.evaluate(id => { const v = JSON.parse(localStorage.getItem('gaepye.v2')).visits[id] || {}; return { res: v.res, next: v.next, memo: v.memo }; }, region.id);

  await card.locator('[data-day]').click();
  bad = await cut(p); ok('다녀온 결과 창 잘림 없음', !bad.length, bad.join());
  await p.fill('#sheet .memo', '확인 메모'); await p.click('#sheet [data-k=ok]');
  let v = await got(); ok('메모만 고쳐도 지난 결과·날짜가 남음', v.res === 'absent' && v.next === rec.next && v.memo === '확인 메모', JSON.stringify(v));
  await p.reload(); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA);
  await card.locator('[data-day]').click();
  await p.click('#sheet [data-r=absent]'); await p.click('#sheet [data-k=ok]');
  v = await got(); ok("다시 '부재'를 눌러도 기록이 지워지지 않고 새 날짜가 잡힘", v.res === 'absent' && v.next > day(0), JSON.stringify(v));

  // 4. 상세 화면과 뒤로 가기
  p = await open(PHONE, store);
  await p.locator('#week .wc .wt').first().click();
  ok('가게 상세가 열림', await p.locator('#detail').isVisible());
  bad = await cut(p); ok('상세 화면 잘림 없음', !bad.length, bad.join());
  await p.screenshot({ path: path.join(SHOTS, '4-상세.png') });
  await p.goBack(); await p.waitForTimeout(200); ok('뒤로 1번: 상세만 닫힘', !(await p.locator('#detail').isVisible()));
  await p.goBack(); await p.waitForTimeout(200); ok('첫 화면에서 뒤로 1번: 종료 안내', await p.locator('#ggt').isVisible());
  ok('휴대폰 화면 오류 없음', !p.errors.length, p.errors.join(' / '));

  // 5. PC
  p = await open({ viewport: { width: 1280, height: 800 } });
  bad = await cut(p); ok('PC 첫 화면 잘림 없음', !bad.length, bad.join());
  await p.screenshot({ path: path.join(SHOTS, '5-PC.png') });
  ok('PC 화면 오류 없음', !p.errors.length, p.errors.join(' / '));

  await browser.close(); if (srv) srv.close();
  console.log(failed ? `\n실패 ${failed}건. 올리지 마세요.` : '\n모두 통과. 화면 사진은 check/shots 에서 눈으로 봅니다.');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.log('실패 확인이 끝까지 돌지 못함:', e.message.split('\n')[0]); process.exit(1); });
