/* 곳간링크 공통 종료 방식 v4.1 "뒤로 두 번" (개폐업 팀장, 12/22)
   휴대폰 '뒤로가기'를 한 번 누르면 아래쪽에 "한 번 더 누르면 종료됩니다"를 2초 보여 주고,
   2초 안에 한 번 더 누르면 막지 않아 앱이 바로 꺼집니다. 팝업은 없습니다.
   사용법: <script src="exit-guard.js" data-color="#12452b"></script> 한 줄을 화면 맨 아래에 넣기
   - 열려 있는 창이 있으면 뒤로가기는 그 창만 닫음(먼저 닫기 순서):
       1) window.ggCloseTop() — 앱이 연 시트 등을 닫고 true를 돌려주는 함수(있으면)
       2) window.gtBack()    — KNM 방식 훅(true면 처리됨)
       3) #sheet 요소(있으면 제거)
   - 첫 화면에서만 막음: 앱이 window.ggIsRoot() 함수를 만들어 두면(첫 화면이면 true) 그 값이 false인 화면에서는 안내도 막는 장치도 없이 뒤로가기가 그대로 이전 화면으로 감.
     화면이 바뀔 때(hashchange·popstate·pushState) 자동으로 다시 확인. 함수가 없으면 늘 첫 화면으로 봄(한 화면짜리 앱)
   - 휴대폰이면 모두 동작(설치형·Play 앱·모바일 브라우저). PC는 꺼짐(검수용: 주소에 ?exitguard=force). 주소에 ?noexitguard를 붙이면 끔
   - 크롬(안드로이드)은 CloseWatcher를 먼저 쓰고, 지원하지 않으면 history 방식
   - 옵션: data-msg(안내 문구), data-ms(보여 주는 시간, 기본 2000), data-color(안내 바탕색 대신 글자 강조 없음, 호환용) */
(function(){
  var s=document.currentScript||{dataset:{}};
  var force=/[?&]exitguard=force/.test(location.search);
  var phone=/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent||'')||(window.matchMedia&&matchMedia('(pointer: coarse)').matches)||(window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||window.navigator.standalone===true||/^android-app:\/\//.test(document.referrer||'');
  if(!history.pushState||/[?&]noexitguard/.test(location.search)||(!phone&&!force)) return;
  var MSG=s.dataset.msg||'한 번 더 누르면 종료됩니다', MS=+s.dataset.ms||2000;
  var useCW=typeof window.CloseWatcher==='function', cw=null, waiting=false, timer=0, skip=false;
  var css=document.createElement('style');
  css.textContent='#ggt{position:fixed;left:50%;bottom:48px;transform:translateX(-50%);width:max-content;max-width:88%;white-space:nowrap;background:rgba(30,30,30,.92);color:#fff;font:600 15px/1.4 Pretendard,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;padding:12px 18px;border-radius:10px;text-align:center;z-index:2147482001;pointer-events:none}';
  document.head.appendChild(css);

  // 열린 창이 있으면 그것만 닫음 → true
  function closeOpen(){
    try{ if(window.ggCloseTop&&window.ggCloseTop()) return true; }catch(e){}
    try{ if(window.gtBack&&window.gtBack()) return true; }catch(e){}
    var sh=document.getElementById('sheet'); if(sh){ sh.remove(); return true; }
    return false;
  }
  function toast(){
    var n=document.getElementById('ggt'); if(n) n.remove();
    n=document.createElement('div'); n.id='ggt'; n.setAttribute('role','status'); n.textContent=MSG;
    document.body.appendChild(n);
  }
  function unwait(){
    waiting=false; var n=document.getElementById('ggt'); if(n) n.remove();
    guard();
  }
  // 뒤로가기 한 번 받음
  function onBack(){
    if(closeOpen()){ guard(); return; }
    if(waiting) return;            // 안전장치(2초 안에는 막는 장치가 없어 보통 여기 오지 않음)
    waiting=true; toast();
    clearTimeout(timer); timer=setTimeout(unwait,MS);
    // 2초 동안은 막는 장치를 다시 만들지 않음 → 두 번째 뒤로가기는 그대로 앱을 끈다
  }
  function arm(){
    if(!useCW||cw||waiting||!isRoot()) return;
    try{
      var w=new CloseWatcher();
      w.onclose=function(){ cw=null; onBack(); };
      cw=w;
    }catch(e){}
  }
  function isRoot(){ try{ return !(window.ggIsRoot&&window.ggIsRoot()===false); }catch(e){ return true; } }
  function guard(){
    if(!isRoot()){ if(cw){ try{ cw.destroy(); }catch(e){} cw=null; } return; }
    if(waiting) return;
    if(useCW){ arm(); return; }
    if(!(history.state&&history.state.ggGuard)) history.pushState({ggGuard:1},'');
  }
  if(!useCW) history.replaceState(Object.assign({},history.state,{ggBase:1}),'');
  // 크롬은 사용자가 만지기 전에 쌓은 기록·감시기는 건너뛰므로, 화면을 만질 때마다 다시 확인
  ['touchend','pointerup','click','keydown'].forEach(function(t){ window.addEventListener(t,function(){ if(!waiting) guard(); },{passive:true,capture:true}); });
  window.addEventListener('hashchange',guard);
  window.addEventListener('popstate',function(){ setTimeout(guard,0); });
  guard();
  if(!useCW) window.addEventListener('popstate',function(){
    if(skip){ skip=false; return; }
    if(waiting) return;            // 두 번째 뒤로가기: 막지 않음
    if(!isRoot()) return;          // 첫 화면이 아니면 그대로 이전 화면으로
    // 첫 번째 뒤로가기: 보호 기록은 이미 소비됨. 열린 창이면 닫고 다시 쌓음
    if(closeOpen()){ guard(); return; }
    onBack();
  });
})();
