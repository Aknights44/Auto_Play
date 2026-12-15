function practiceDiagnostics(render){
 const labels={on:"开始记录",off:"停止记录",manual:"手动点击提交",auto:"插件点击提交",hide:"页面隐藏",show:"页面恢复",dialog:"出现普通弹窗",challenge:"出现疑似验证",gone:"弹窗消失",start:"启动练习流程",stop:"练习流程结束",load:"练习文档就绪"};
 let enabled=false,rows=[],timer,watchers=[],last="";
 function log(kind){
   if(!enabled||!Object.hasOwn(labels,kind))return;
   rows.unshift(new Date().toTimeString().slice(0,8)+" "+labels[kind]);
   rows.length=Math.min(40,rows.length);
   render(rows.join("\n"));
 }
 function detach(){
   clearTimeout(timer);timer=null;
   watchers.forEach(w=>w.disconnect());
   watchers=[];last="";
 }
 function bind(top,frame){
   detach();
   if (!enabled)return;
   const docs=[...new Set([top,frame].filter(Boolean))];
   function inspect(){
     if (!enabled)return;
     let state="";
     for (const d of docs){
       const blocks=[...d.querySelectorAll('dialog[open],[role="dialog"],[aria-modal="true"]')].filter(questionVisible);
       const challenge=[...d.querySelectorAll('[id*="captcha" i],[class*="captcha" i],iframe[title*="验证"],iframe[src*="captcha" i]')].some(questionVisible);
       if (challenge||blocks.some(el=>/滑块|拼图|人机验证|安全验证/.test(el.innerText))){state="challenge";break;}
       if(blocks.length)state="dialog";
     }
     if(last!==state){last=state;log(state||"gone");}
   }
   for (const d of docs){
     const observer=new MutationObserver(()=>{
       if(timer!=null)return;
       timer=setTimeout(()=>{timer=null;inspect();},150);
     });
     observer.observe(d.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["hidden","style","class","aria-hidden","open","title","src"]});
     watchers.push(observer);
   }
   inspect();
 }
 return {log,bind,detach,erase(){rows=[];render("");},toggle(value,top,frame){
   if (!value)log("off");
   enabled=value;
   log("on");bind(top,frame);
 }};
}
(() => {
  if(window !== window.top || !document.documentElement) return;
  const answers=createAnswers();
  const prefs={answerProvider:'gpt',enabled:true,panelOpen:null,otherPanelOpen:false,panelGeometry:{}};
  const write=data=>chrome.storage.local.set(data).catch(()=>console.warn("[Auto_Play] 无法保存窗口设置"));
  const setting=()=>isExercisePage()?'panelOpen':'otherPanelOpen';
  let panel, frame, doc, picked, timer, frameWatch, watch, abort, previous, route;
  let batch,solveEnabled=false;
  function solveCurrent(){
    if (solveEnabled && !batch && valid())answers.solve(panel,prefs.answerProvider,true);
  }
  const diag=practiceDiagnostics(lines=>panel?.showHistory(lines));
  function halt(message){
    if(!batch)return;
    batch.abort();batch=null;diag.log('stop');
    panel?.batchStatus(false,message);
  }
  async function toggleBatch(enabled){
    if (!enabled)return halt('已停止，已经选中的答案不会被撤回');
    if (batch)return;
    if(!valid()||!panel){panel?.batchStatus(false,"请先定位当前练习题");return;}
    if (answers.busy()){panel.batchStatus(false,"请等待当前回答完成后再开启");return;}
    const cached=answers.last();
    const job=batch=new AbortController();
    const update=(message,reply)=>{
      if (batch!==job)return;
      panel?.batchStatus(true,message);
      if (reply)panel?.showAnswer(reply.answer,false,reply.links||[],reply.searched?"已联网搜索":"参考答案");
    };
    try{
      diag.log('start');update("准备开始");
      const count=await practiceSession(prefs.answerProvider,update,job.signal,cached,diag.log);
      if (batch===job)halt("已完成 "+count+" 份模拟练习");
    }catch(error){
      if (batch===job)halt("已停止 · "+error.message);
    }
  }
  function valid(){
    return !!panel && !!doc && !document.hidden && !doc.hidden && isExercisePage() &&
      location.pathname===route && previous?.root.isConnected && questionVisible(previous.root) && previous.key===[location.pathname,doc.location.pathname,previous.number,previous.root.innerText].join("|") &&
      (!frame||frame.contentDocument===doc);
  }
  function clear() {
    clearTimeout(timer);
    diag.detach();watch?.disconnect();
    abort?.abort();
    doc=picked=previous=null;
    answers.reset(); questionState.replace(null);
  }
  function showError(message) {
    previous=null;
    answers.reset(); questionState.replace(null);
    panel?.display(null,message);
  }
  function scan(force=false) {
    if (!panel || !doc) return;
    try {
      const found=detectQuestion(doc,picked);
      if(found.error) return showError(found.error);
      const {root,number}=found;
      const key=[location.pathname,doc.location.pathname,number,root.innerText].join("|");
      if(!force && previous?.key===key) return;
      const id=previous?.key===key && previous.root===root ? previous.id : crypto.randomUUID();
      const q=parseQuestion(found,id);
      previous={key,root,id,number};
      questionState.replace(q);
      answers.update(panel,q);
      solveCurrent();
    } catch {
      showError("题干不完整或结构不明确，请等待加载后重新识别。");
    }
  }
  function schedule(force=false) {
    clearTimeout(timer);
    timer=setTimeout(()=>scan(force),140);
  }
  function connect() {
    clear();
    if (!panel) return;
    let target;
    try {target=frame ? frame.contentDocument : document;} catch {target=null;}
    if (!target || !target.documentElement) return showError("练习框架尚未就绪或不同源，无法读取。");
    doc=target;diag.log('load');diag.bind(document,doc);
    const {signal}=abort=new AbortController();
    for(const name of ["pointerdown","keydown"])doc.addEventListener(name,e=>{
      if(batch&&e.isTrusted&&e.target!==panel?.host)halt("检测到手动操作，已停止");
    },{signal,capture:true});
    document.addEventListener("visibilitychange",()=>{diag.log(document.hidden?'hide':'show');if(!document.hidden)schedule(true);},{signal});
    doc.addEventListener("click",e=>{
      if(e.target===panel?.host) return;
      const btn=e.target.closest?.('button,[role="button"],input[type="submit"],input[type="button"]');
      if (e.isTrusted&&btn&&(btn.innerText||btn.value||btn.getAttribute("aria-label")||"").replace(/\s/g,"")==="提交")diag.log("manual");
      const item=e.target.closest?.(".container-problem .subject-item,fieldset");
      if(item) {picked=item;schedule(true);}
    },{signal,capture:true});
    const changed=()=>schedule(true);
    doc.addEventListener("load",e=>{if(e.target.matches?.(".problem-body img,.item-body img,fieldset img")) changed();},
      {signal,capture:true});
    doc.fonts?.addEventListener("loadingdone",changed,{signal});
    const scope=".container-problem .subject-item,.problems-aside .J_order,fieldset";
    watch=new MutationObserver(records=>{
      for(const r of records) {
        const el=r.target.nodeType===1?r.target:r.target.parentElement;
        if(el?.closest(scope) || (r.type==="attributes" && el?.matches(".container-problem,.problem-box")) || [...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1 &&
            (n.matches(scope)||n.querySelector(scope)))) return schedule(true);
      }
    });
    watch.observe(doc.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,
      attributeFilter:["class","hidden","aria-hidden","aria-current","style","src"]});
    scan(true);
  }
  function bind() {
    const next=document.querySelector("iframe.exercise-iframe");
    if (next===frame && doc) return;
    frame?.removeEventListener("load",connect);
    frame=next;
    frame?.addEventListener("load",connect);
    connect();
  }
  function stop() {
    solveEnabled=false;
    halt("已停止");
    frameWatch?.disconnect();
    frame?.removeEventListener("load",connect);
    frame=null;
    clear();
    diag.toggle(false);diag.erase();panel?.destroy();
    panel=null;
  }
  function sync() {
    if (route!==location.pathname) {
      if (batch&&isExercisePage()&&route?.split("/exercise/")[0]===location.pathname.split("/exercise/")[0]){
        route=location.pathname;bind();schedule(true);
      }else{stop();route=location.pathname;}
    }
    if(!prefs.enabled || !(prefs[setting()] ?? isExercisePage())) return stop();
    if(panel) return;
    try {
      panel=createQuestionPanel(prefs.panelGeometry||{},{
        provider:prefs.answerProvider,
        practice:isExercisePage(),
        batch:toggleBatch,
        solve:on=>{
          solveEnabled=on;
          if (on)solveCurrent();
          else answers.solve(panel,prefs.answerProvider,false);
        },
        diagnose:value=>diag.toggle(value,document,doc),erase:()=>diag.erase(),

        ask:()=>!batch&&answers.click(panel,prefs.answerProvider),
        scan:()=>{if(doc) scan(true);else bind();},
        close:()=>{const key=setting();prefs[key]=false;stop();write({[key]:false});},
        save:panelGeometry=>{prefs.panelGeometry=panelGeometry;write({panelGeometry});}
      });
      frameWatch=new MutationObserver(records=>{
        if (frame && !frame.isConnected) return bind();
        if (!frame && records.some(r=>[...r.addedNodes].some(n=>n.nodeType===1 &&
            (n.matches("iframe.exercise-iframe")||n.querySelector("iframe.exercise-iframe"))))) bind();
      });
      frameWatch.observe(document.documentElement,{subtree:true,childList:true});
      bind();
    } catch {stop();console.warn("[Auto_Play] 题目窗口初始化失败");}
  }
  // Returning to the tab refreshes the panel. Only pagehide tears down the session.
  for(const name of ["pointerdown","keydown"])document.addEventListener(name,e=>{
    if (batch&&e.isTrusted&&e.target!==panel?.host)halt("检测到手动操作，已停止");
  },true);
  const delta={};
  let ready=false;
  chrome.storage.onChanged.addListener((changes,area)=>{
    if (area!=="local") return;
    for (const k of Object.keys(prefs)) if(changes[k]) delta[k]=changes[k].newValue;
    if (changes.answerProvider) {
      delta.answerProvider=changes.answerProvider.newValue || "gpt";
      if (prefs.answerProvider!==delta.answerProvider) stop();
    }
    Object.assign(prefs,delta);
    if (ready) sync();
  });
  chrome.storage.local.get(prefs).then(values=>{
    Object.assign(prefs,values,delta);
    ready=true;
    sync();
    window.navigation?.addEventListener("currententrychange",sync);
    window.addEventListener("popstate",sync);
    window.addEventListener("pagehide",stop);
    window.addEventListener("pageshow",sync);
  }).catch(()=>console.warn("[Auto_Play] 请刷新题目页面"));
})();
