// 올인영업 올리기 한 번에.
//   node check/release.js <승인받은 번호>              미리 해 보기(아무것도 올리지 않음)
//   node check/release.js <승인받은 번호> --go         올리기
//   node check/release.js --rollback <되돌릴 번호> [--go]
// 사장님 승인('번호 배포해')이 있은 뒤에만 --go 를 붙인다.
// 승인 뒤에 달라질 수 있는 것은 두 가지뿐: 매일 받는 자료(data, icons)와 '(올리는 날)' 자리의 날짜. 그 밖에는 멈춘다.
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const REPO = path.resolve(__dirname, '..');
const args = process.argv.slice(2), GO = args.includes('--go'), BACK = args.includes('--rollback');
const target = args.find(a => !a.startsWith('--'));
const stop = m => { console.log('멈춤:', m); cleanup(); process.exit(1); };
let tmp = '';
const git = (a, cwd = tmp || REPO) => cp.execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const cleanup = () => { if (tmp) { try { git(['worktree', 'remove', '--force', tmp], REPO); } catch (e) {} tmp = ''; } };
const check = extra => cp.spawnSync(process.execPath, [path.join(__dirname, 'check.js'), ...extra], { stdio: 'inherit', env: { ...process.env, CHECK_ROOT: extra.includes('--live') ? REPO : tmp } }).status === 0;
const DATA = /^(data|icons)\//;

(async () => {
  if (!target) stop('번호가 없습니다. node check/release.js <번호>');
  git(['fetch', 'origin']);
  const prev = git(['rev-parse', 'origin/main']);
  let commit; try { commit = git(['rev-parse', '--verify', target + '^{commit}']); } catch (e) { stop('이 번호를 찾지 못했습니다: ' + target); }
  tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'radar-')), 'w');
  git(['worktree', 'add', '--detach', tmp, BACK ? prev : commit], REPO);

  if (BACK) {
    const ver = () => +fs.readFileSync(path.join(tmp, 'sw.js'), 'utf8').match(/gaepye-v(\d+)/)[1];
    const now = ver();
    const rows = git(['diff', '--no-renames', '--name-status', commit, prev]).split('\n').filter(Boolean).map(l => l.split('\t')).filter(([, f]) => !DATA.test(f) && !f.startsWith('check/'));
    if (!rows.length) stop('되돌릴 화면 차이가 없습니다.');
    for (const [s, f] of rows) s === 'A' ? git(['rm', '-q', '--', f]) : git(['checkout', commit, '--', f]);
    const sw = path.join(tmp, 'sw.js');
    fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace(/gaepye-v\d+/, 'gaepye-v' + (now + 1)));
    git(['add', '-A']); git(['commit', '-q', '-m', `되돌리기: ${commit.slice(0, 7)} 화면으로 (저장 이름 v${now + 1})`]);
    console.log('되돌리는 파일:', rows.map(r => r[1]).join(', '));
    if (!check([])) console.log('주의: 옛 화면이라 확인 일부가 실패할 수 있습니다. 위 실패를 읽고 올리세요.');
  } else {
    const base = git(['merge-base', commit, prev]);
    const other = git(['diff', '--no-renames', '--name-only', base, prev]).split('\n').filter(f => f && !DATA.test(f));
    if (other.length) stop('승인받은 번호 뒤에 다른 고침이 main에 들어갔습니다: ' + other.join(', '));
    try { git(['merge', '--no-edit', '-q', prev]); } catch (e) { stop('자료를 합치다 겹침이 생겼습니다.'); }
    const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
    const ko = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let stamped = false;
    for (const f of ['index.html', 'privacy.html']) {
      const p = path.join(tmp, f), s = fs.readFileSync(p, 'utf8');
      const t = s.split('(올리는 날)').join(ko).split('(올리는 날짜)').join(iso);
      if (t !== s) { fs.writeFileSync(p, t); stamped = true; }
    }
    if (stamped) { git(['commit', '-q', '-am', '시행일 ' + iso]); console.log('시행일을 넣었습니다:', iso); }
    if (!check([])) stop('자동 확인이 실패했습니다. 올리지 않았습니다.');
  }

  const out = git(['rev-parse', 'HEAD']);
  console.log(`\n지금 운영 ${prev.slice(0, 7)} → 올릴 것 ${out.slice(0, 7)} (${BACK ? '되돌리기' : '승인 번호 ' + commit.slice(0, 7)})`);
  console.log(`되돌리기: node check/release.js --rollback ${prev.slice(0, 7)} --go`);
  if (!GO) { console.log('미리 해 보기였습니다. 올리려면 --go 를 붙이세요.'); return cleanup(); }

  try { git(['push', 'origin', 'HEAD:main']); } catch (e) { stop('올리기가 거절됐습니다(그사이 자료가 들어왔을 수 있음). 한 번 더 실행하세요.'); }
  const want = fs.readFileSync(path.join(tmp, 'sw.js'), 'utf8').replace(/\r/g, '');
  cleanup();
  console.log('올렸습니다. 운영 주소에 반영될 때까지 기다립니다(몇 분).');
  let live = false;
  for (let i = 0; i < 40 && !live; i++) {
    await new Promise(r => setTimeout(r, 15000));
    try { live = (await (await fetch('https://radar.gotganlink.com/sw.js?x=' + Date.now())).text()).replace(/\r/g, '') === want; } catch (e) {}
  }
  if (!live) console.log('주의: 10분 안에 새 저장 이름이 보이지 않았습니다. 잠시 뒤 node check/check.js --live 를 다시 돌리세요.');
  if (!check(['--live'])) { console.log('배포 뒤 확인 실패. 위의 되돌리기 명령을 쓸지 판단하세요.'); process.exit(1); }
  console.log('배포 뒤 확인까지 끝. 실제 휴대폰 확인은 따로 필요합니다.');
})().catch(e => stop(String(e.stderr || e.message).split('\n')[0]));
