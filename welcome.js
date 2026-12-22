/* 곳간링크 공통 웰컴 화면 v4 (v2: 디자인 팀장 12/20, v4: 앱출시 12/23)
   v4: 앱으로 켰을 때(플레이 앱, 홈 화면에 추가한 앱, 자산 앱)는 아이콘 시작 화면이 이미 있으므로 웰컴을 그리지 않음. 인터넷 창(탭)에서 열 때만 나옴. 이 파일은 지우지 말 것(사장님 12/23 01:03: 인터넷 창은 그대로)
   사용법: <head> 맨 위에 한 줄 넣기
   <script src="/welcome.js" data-name="입찰AI" data-line="나라장터 입찰 공고를 한곳에서" data-icon="/icon-192.png" data-color="#1f2d6b"></script>
   - 아이콘이 이미 네모 타일 모양이면 data-tile="1" 추가(테두리 없이 꽉 차게)
   - 앱을 처음 연 순간(브라우저 탭/앱 실행 1번)에만 보이고, 같은 세션 안 페이지 이동 때는 안 보임
   - 최소 1.5초 보인 뒤 0.5초 동안 사라짐(합계 약 2초). 페이지 로딩(window load)이 더 길면 끝날 때까지 유지, 최대 6초에서 닫음
   - 화면을 누르면 바로 닫힘
   - 움직임 줄이기 설정이면 0.6초 + 0.2초
   - 주소에 ?nowelcome 붙이면 끔(검수용) */
(function(){
  var s=document.currentScript; if(!s) return;
  // 앱으로 켰으면 아이콘 화면 하나만 보이게 여기서 끝낸다(사장님 12/23)
  try{
    if(/^android-app:\/\/(kr\.gotganlink|com\.sanjifresh)\./.test(document.referrer)||navigator.standalone===true||(window.Capacitor&&(!Capacitor.isNativePlatform||Capacitor.isNativePlatform()))||
      ['standalone','fullscreen','minimal-ui'].some(function(m){ return matchMedia('(display-mode: '+m+')').matches; })) return;
  }catch(e){}
  var key='gg-welcome-'+(s.dataset.name||'app');
  try{ if(sessionStorage.getItem(key)||/[?&]nowelcome/.test(location.search)) return; sessionStorage.setItem(key,'1'); }catch(e){}
  var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  var HOLD=reduce?600:1500, FADE=reduce?200:500, MAX=6000;
  var c=s.dataset.color||'#12452b';
  var css='#ggw{position:fixed;inset:0;z-index:2147483000;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;'+
    'font-family:Pretendard,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;transition:opacity '+FADE+'ms ease}'+
    '#ggw.out{opacity:0}#ggw .b{display:flex;flex-direction:column;align-items:center;transition:transform '+FADE+'ms ease}#ggw.out .b{transform:translateY(-6px)}'+
    '#ggw .ic{width:88px;height:88px;border-radius:22px;overflow:hidden;background:#fff;box-shadow:inset 0 0 0 1px #e6e6e6;display:flex;align-items:center;justify-content:center}'+
    '#ggw .ic img{width:84%;height:84%;object-fit:contain;display:block}#ggw .ic.full{box-shadow:none}#ggw .ic.full img{width:100%;height:100%}'+
    '#ggw .n{margin-top:18px;font-size:22px;font-weight:700;color:#111;letter-spacing:-.01em}'+
    '#ggw .l{margin-top:6px;font-size:14px;color:#666}'+
    '#ggw .f{position:absolute;bottom:calc(28px + env(safe-area-inset-bottom));font-size:12px;color:#9a9a9a;letter-spacing:.02em}'+
    '#ggw .f i{display:inline-block;width:6px;height:6px;border-radius:50%;background:'+c+';margin-right:6px;vertical-align:1px}';
  var st=document.createElement('style'); st.textContent=css; document.head.appendChild(st);
  var d=document.createElement('div'); d.id='ggw'; d.setAttribute('aria-hidden','true');
  d.innerHTML='<div class="b">'+(s.dataset.icon?'<div class="ic'+(s.dataset.tile?' full':'')+'"><img alt="" src="'+s.dataset.icon+'"></div>':'')+
    '<div class="n"></div>'+(s.dataset.line?'<div class="l"></div>':'')+'</div><div class="f"><i></i>곳간링크</div>';
  d.querySelector('.n').textContent=s.dataset.name||'';
  if(s.dataset.line) d.querySelector('.l').textContent=s.dataset.line;
  function mount(){ (document.body||document.documentElement).appendChild(d); }
  document.body?mount():document.addEventListener('DOMContentLoaded',mount);
  if(!document.body) document.documentElement.appendChild(d);
  var done=false;
  function go(){ if(done) return; done=true; clearTimeout(t1); clearTimeout(t2); d.classList.add('out'); setTimeout(function(){ d.remove(); st.remove(); },FADE+50); }
  // 최소 HOLD 동안 보이고, 로딩(load)이 끝나야 닫음. 최대 MAX에서 강제로 닫음
  var t0=Date.now(), loaded=document.readyState==='complete', minDone=false, t1, t2;
  function tryGo(){ if(minDone&&loaded) go(); }
  t1=setTimeout(function(){ minDone=true; tryGo(); },HOLD);
  t2=setTimeout(go,MAX);
  if(!loaded) addEventListener('load',function(){ loaded=true; tryGo(); });
  d.addEventListener('pointerdown',function(){ clearTimeout(t1); clearTimeout(t2); go(); });
})();
