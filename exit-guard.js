/* 곳간링크 공통 종료 확인 v1 (개폐업 팀장, 12/20)
   휴대폰 '뒤로가기'를 누르면 바로 꺼지지 않고 "앱을 종료할까요?" 팝업을 보여 줍니다.
   사용법: <script src="exit-guard.js"></script> 한 줄을 화면 맨 아래에 넣기
   - 취소(또는 바깥을 누름): 앱에 그대로 머무름 / 종료: 앱(창)을 닫음. 창 닫기가 막힌 곳(일반 브라우저 탭)에서는 이전 페이지로 나감
   - 홈 화면에 설치했거나 Play 앱(TWA)으로 켰을 때만 동작(검수용: 주소에 ?exitguard=force)
   - 열려 있는 안내 창(#sheet)이 있으면 뒤로가기는 그 창만 닫음
   - 문구·색 바꾸기: data-msg, data-yes, data-no, data-color / 주소에 ?noexitguard 붙이면 끔(검수용) */
(function(){
  var s=document.currentScript||{dataset:{}};
  var force=/[?&]exitguard=force/.test(location.search);
  var installed=(window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||window.navigator.standalone===true||/^android-app:\/\//.test(document.referrer||'');
  if(!history.pushState||/[?&]noexitguard/.test(location.search)||(!installed&&!force)) return;
  var MSG=s.dataset.msg||'앱을 종료할까요?', YES=s.dataset.yes||'종료', NO=s.dataset.no||'취소';
  var css=document.createElement('style');
  var BR=s.dataset.color||'#12452b';
  css.textContent='#ggx{position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:16px;z-index:2147482000;font-family:Pretendard,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif}'+
   '#ggx div.p{background:#fff;color:#111;width:100%;max-width:320px;border-radius:12px;box-shadow:0 4px 16px rgba(0,0,0,.2);padding:22px 16px 16px}'+
   '#ggx p{margin:0 0 18px;text-align:center;font-size:17px;font-weight:700}#ggx .r{display:flex;gap:8px}'+
   '#ggx button{flex:1;height:48px;border-radius:8px;border:1px solid #cfcfcf;background:#fff;color:#444;font:inherit;font-size:16px;font-weight:700;cursor:pointer}'+
   '#ggx button.y{background:'+BR+';color:#fff;border-color:'+BR+'}';
  document.head.appendChild(css);
  var asking=false, leaving=false;
  // 크롬은 사용자가 만지기 전에 쌓은 기록은 뒤로가기 때 건너뛰므로, 화면을 만질 때마다 보호 기록이 있는지 확인해 없으면 쌓음
  function guard(){ if(!(history.state&&history.state.ggGuard)) history.pushState({ggGuard:1},''); }
  history.replaceState(Object.assign({},history.state,{ggBase:1}),'');
  ['touchend','pointerup','click','keydown'].forEach(function(t){ window.addEventListener(t,function(){ if(!leaving) guard(); },{passive:true,capture:true}); });
  guard();
  function leave(){
    leaving=true;
    try{ window.close(); }catch(e){}
    setTimeout(function(){ history.go(-2); },150);
  }
  function ask(){
    asking=true;
    var w=document.createElement('div'); w.id='ggx';
    w.innerHTML='<div class="p" role="dialog" aria-modal="true" aria-label="'+MSG+'"><p></p><div class="r"><button type="button" data-k="n"></button><button type="button" class="y" data-k="y"></button></div></div>';
    w.querySelector('p').textContent=MSG;
    w.querySelector('[data-k=n]').textContent=NO; w.querySelector('[data-k=y]').textContent=YES;
    w.onclick=function(e){
      var k=e.target.dataset&&e.target.dataset.k;
      if(k==='y'){ w.remove(); asking=false; leave(); }
      else if(k==='n'||e.target===w){ w.remove(); asking=false; }
    };
    document.body.appendChild(w);
    w.querySelector('[data-k=n]').focus();
  }
  window.addEventListener('popstate',function(){
    if(leaving) return;
    var sheet=document.getElementById('sheet');
    guard();                       // 뒤로가기 한 칸을 항상 다시 채워 둠
    if(asking) return;             // 팝업이 떠 있을 때 또 누르면 그대로 둠
    if(sheet){ sheet.remove(); return; }
    ask();
  });
})();
