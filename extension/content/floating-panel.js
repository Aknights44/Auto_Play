function fitQuestionPanel(p, width, height) {
  const clamp=(x,min,max)=>Math.max(0,Math.min(max,Math.max(min,x)));
  const w=clamp(p.w||322,244,width), h=clamp(p.h||500,184,height);
  return {w,h,x:clamp(p.x??12,0,width-w),y:clamp(p.y??74,0,height-(p.mini?44:h)),mini:!!p.mini};
}

function createQuestionPanel(initial, actions) {
  const host=document.createElement("div");
  host.id="auto-play-question-panel";
  const shadow=host.attachShadow({mode:"closed"});
  const make=(tag,parent,text="")=>{
    const el=document.createElement(tag);
    el.textContent=text; parent.append(el); return el;
  };
  make("style",shadow,QUESTION_PANEL_STYLE);
  const box=make("section",shadow);
  box.setAttribute("aria-label","Auto_Play 题目助手");
  const bar=make("header",box);
  make("strong",bar,"识别题目");
  const button=(text,title,fn)=>{
    const b=make("button",bar,text);
    b.title=title;b.setAttribute("aria-label",title);
    b.onclick=fn;return b;
  };
  button("重新识别","重新识别",actions.scan);
  const mini=button("−","最小化",()=>{layout({...state,mini:!state.mini});save();});
  button("×","关闭悬浮窗",actions.close);
  const area=make("main",box);
  area.tabIndex=0;
  const foot=make("footer",box);
  make("strong",foot,"参考答案");
  const ds=actions.provider==="deepseek";
  const label=ds?"问 DeepSeek":"问 GPT";
  const ask=make("button",foot,label);
  ask.disabled=true;
  ask.onclick=e=>{if(e.isTrusted)actions.ask?.();};
  make("small",foot,ds?"已选 DeepSeek Flash · 默认联网 · API 计费":"已选 GPT-6 Luna · 不联网搜索 · ChatGPT 计划");
  ask.title=ds?"发送本题及关联图片至 DeepSeek，按 API 用量计费":"仅限允许辅助的练习。发送当前题目及关联图像至 OpenAI，可能使用计划额度或 credits";
  const phase=make("small",foot,"");
  const answer=make("div",foot,"等待请求");
  const handle=make("i",box);
  handle.title="拖动调整宽度和高度";
  let state;
  function layout(p) {
    state=fitQuestionPanel(p,innerWidth,innerHeight);
    const {x,y,w,h,mini:fold}=state;
    Object.assign(box.style,{left:x+"px",top:y+"px",width:w+"px",height:(fold?44:h)+"px"});
    box.classList.toggle("mini",fold);
    mini.textContent=fold?"＋":"−";
    mini.title=fold?"展开":"最小化";mini.setAttribute("aria-label",mini.title);
  }
  const save=()=>actions.save({...state});
  function start(target,resize) {
    target.onpointerdown=e=>{
      if(e.button!==0 || e.target.closest("button")) return;
      const {clientX,clientY,pointerId}=e, origin=state;
      target.setPointerCapture(pointerId);
      target.onpointermove=ev=>{
        if (ev.pointerId!==pointerId) return;
        const dx=ev.clientX-clientX,dy=ev.clientY-clientY;
        layout(resize?{...origin,w:Math.min(innerWidth-origin.x,origin.w+dx),
          h:Math.min(innerHeight-origin.y,origin.h+dy)}:{...origin,x:origin.x+dx,y:origin.y+dy});
      };
      target.onlostpointercapture=()=>{target.onpointermove=null;save();};
    };
  }
  start(bar,false);start(handle,true);
  const refit=()=>layout(state);
  window.addEventListener("resize",refit);
  layout(initial);
  // A prior extension context may have left an inert panel after reload.
  document.getElementById(host.id)?.remove();
  document.documentElement.append(host);
  function display(q,error) {
    const scroll=q?.questionId && q.questionId===area.dataset.q ? area.scrollTop : 0;
    area.dataset.q=q?.questionId||'';
    area.replaceChildren();
    answer.textContent=q?"等待请求":"等待识别";
    ask.disabled=!q;ask.textContent=label;phase.textContent="";
    if (!q) {make("p",area,error);return;}
    function rich(parent,value) {
      for(const part of value.split(/(⟦图\d+⟧)/)) {
        const item=q.images[Number(part.match(/^⟦图(\d+)⟧$/)?.[1])-1];
        if(!item) {parent.append(part);continue;}
        if (!item.data) {parent.append("【"+(item.alt||"请查看原图")+"】");continue;}
        const img=make("img",parent);
        img.alt=item.alt||"原题片段";
        if (item.kind==="font") img.className="glyph";
        img.src=item.data;
      }
    }
    make("small",area,(q.questionNumber?"第 "+q.questionNumber+" 题 · ":"")+q.questionType);
    if(q.context) rich(make("blockquote",area),q.context);
    rich(make("p",area),q.stem);
    q.options.forEach(({label,content})=>{
      const row=make("div",area);
      if(label) make("b",row,label);
      rich(make("span",row),content);
    });
    if(q.warnings.length) make("aside",area,q.warnings.join(" "));
    area.scrollTop=scroll;
  }
  return {host,display,showAnswer(text,busy=false,links=[],status=""){
      ask.textContent=busy?"取消请求":label;
      phase.textContent=status;
      answer.textContent=text;
      for(const link of links){
        if(!/^https?:\/\//.test(link.url))continue;
        answer.append("\n");
        const a=make("a",answer,link.title||"来源");
        a.href=link.url;a.target="_blank";a.rel="noopener noreferrer";
      }
    },
    destroy(){window.removeEventListener("resize",refit);host.remove();}};
}

const QUESTION_PANEL_STYLE = `
:host{all:initial!important;position:fixed!important;left:0!important;top:0!important;z-index:2147483646!important;width:0!important;height:0!important}
*{box-sizing:border-box}
section{position:fixed;display:grid;grid-template-rows:44px minmax(0,1fr) auto;border:1px solid #c4d7df;background:white;color:#192f46;font:15px/1.65 "Microsoft YaHei",sans-serif;border-radius:13px;box-shadow:0 8px 30px #14334826;overflow:hidden}
header{display:flex;align-items:center;gap:4px;padding:0 9px 0 15px;background:#13374a;color:white;cursor:move;user-select:none;touch-action:none}
header strong{margin-right:auto}
button{font:19px/28px system-ui;min-width:28px;border:none;background:transparent;color:white;border-radius:6px;cursor:pointer}
header button:first-of-type{font:13px/26px "Microsoft YaHei";background:#ffffff20}
button:hover{background:#ffffff38}
main,footer{overflow:auto;overscroll-behavior:contain;padding:12px 15px;overflow-wrap:anywhere;user-select:text;white-space:pre-wrap}
small,footer strong{color:#006c61;font-size:13px;font-weight:bold}
p,blockquote{margin:7px 0 12px}
blockquote{padding-left:10px;border-left:3px solid #a1c7c5;color:#455968}
main div{display:flex;gap:9px;margin:7px 0;align-items:baseline}
b{color:#006c61;background:#e5f5ef;min-width:23px;border-radius:6px;text-align:center;font:600 13px/23px system-ui}
span{min-width:0}
img{display:block;max-width:100%;height:auto}
img.glyph{display:inline-block;height:1.625em;vertical-align:-.46em}
aside{font-size:12px;color:#805623;margin-top:12px}
footer{background:#f0f8f7;border-top:1px solid #dbeae9;color:#5b6e7a;font-size:14px;max-height:45%;padding:9px 15px}
i{position:absolute;right:0;bottom:0;width:20px;height:20px;cursor:nwse-resize;touch-action:none;background:linear-gradient(135deg,transparent 46%,#498a86 47% 54%,transparent 55% 63%,#498a86 64% 71%,transparent 72%)}
footer{max-height:150px}
footer button{font:13px/26px "Microsoft YaHei";background:#006c61;margin-left:10px}
footer button:disabled{background:#526578;cursor:default}
footer button:enabled:hover{background:#174359}
footer small,footer a{display:block;font-size:12px;color:#006c61}
.mini main,.mini footer,.mini i{display:none}
`;
