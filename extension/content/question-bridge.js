(() => {
  if(window !== window.top || !document.documentElement) return;
  const answers=createAnswers();
  const prefs={answerProvider:'gpt',enabled:true,panelOpen:null,otherPanelOpen:false,panelGeometry:{}};
  const write=data=>chrome.storage.local.set(data).catch(()=>console.warn("[Auto_Play] 无法保存窗口设置"));
  const setting=()=>isExercisePage()?'panelOpen':'otherPanelOpen';
  let panel, frame, doc, picked, timer, frameWatch, watch, abort, previous, route;
  function clear() {
    clearTimeout(timer);
    watch?.disconnect();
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
      if (found.error) return showError(found.error);
      const {root,number}=found;
      const key=[location.pathname,doc.location.pathname,number,root.innerText].join("|");
      if(!force && previous?.key===key) return;
      const id=previous?.key===key && previous.root===root ? previous.id : crypto.randomUUID();
      const q=parseQuestion(found,id);
      previous={key,root,id};
      questionState.replace(q);
      answers.update(panel,q);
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
    if(!panel) return;
    let target;
    try {target=frame ? frame.contentDocument : document;} catch {target=null;}
    if(!target || !target.documentElement) return showError("练习框架尚未就绪或不同源，无法读取。");
    doc=target;
    const {signal}=abort=new AbortController();
    doc.addEventListener("click",e=>{
      if (e.target===panel?.host) return;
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
        if (el?.closest(scope) || (r.type==="attributes" && el?.matches(".container-problem,.problem-box")) || [...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1 &&
            (n.matches(scope)||n.querySelector(scope)))) return schedule(true);
      }
    });
    watch.observe(doc.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,
      attributeFilter:["class","hidden","aria-hidden","aria-current","style","src"]});
    scan(true);
  }
  function bind() {
    const next=document.querySelector("iframe.exercise-iframe");
    if(next===frame && doc) return;
    frame?.removeEventListener("load",connect);
    frame=next;
    frame?.addEventListener("load",connect);
    connect();
  }
  function stop() {
    frameWatch?.disconnect();
    frame?.removeEventListener("load",connect);
    frame=null;
    clear();
    panel?.destroy();
    panel=null;
  }
  function sync() {
    if (route!==location.pathname) {stop();route=location.pathname;}
    if (!prefs.enabled || !(prefs[setting()] ?? isExercisePage())) return stop();
    if (panel) return;
    try {
      panel=createQuestionPanel(prefs.panelGeometry||{},{
        provider:prefs.answerProvider,
        ask:()=>answers.click(panel,prefs.answerProvider),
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
  const delta={};
  let ready=false;
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=="local") return;
    for(const k of Object.keys(prefs)) if(changes[k]) delta[k]=changes[k].newValue;
    if (changes.answerProvider) {
      delta.answerProvider=changes.answerProvider.newValue || "gpt";
      if(prefs.answerProvider!==delta.answerProvider) stop();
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
