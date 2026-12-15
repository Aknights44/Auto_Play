"use strict";
// Same-document, user-started practice sessions only. Do not infer URL destinations.
function practiceSession(provider,update,signal,cached,diagnostic=()=>{}){
 const visible=(root,selector)=>[...root.querySelectorAll(selector)].filter(questionVisible);
 const unique=nodes=>nodes.length===1?nodes[0]:null;
 const route=()=>location.pathname.match(/^\/ai-workspace\/lms-graph\/(\d+)\/exercise\/(\d+)\/?$/);
 const course=route()?.[1];
 const frameDoc=()=>unique(visible(document,"iframe.exercise-iframe"))?.contentDocument;
 const text=n=>n?.innerText?.trim()||"";
 const enabled=n=>!!n&&!n.disabled&&!n.closest('[aria-disabled=true],[inert]');
 function button(d,name){
   const candidates=visible(d,'button,[role="button"],input[type="submit"],input[type="button"]');
   const target=unique(candidates.filter(n=>{
     const caption=text(n)||n.getAttribute?.("aria-label")||n.value||"";
     return caption.replace(/\s/g,"")===name;
   }));
   return enabled(target)?target:null;
 }
 function directory(){
   const menu=unique(visible(document,".learning-space-student-chapter-nav .nav-list"));
   if (!menu)return [];
   return visible(menu,".leaf-item").map(row=>({row,title:text(row.querySelector(".leaf-item-title")),kind:text(row.querySelector(".leaf-item-tag"))}));
 }
 const rows=directory();
 const first=rows.findIndex(r=>r.row.classList.contains("is-active"));
 if (!course||first<0||rows[first].kind!=="作业"||rows.filter(r=>r.row.classList.contains("is-active")).length!==1)
   throw Error("请展开练习目录并确认当前作业");
 const signature=JSON.stringify(rows.map(r=>[r.kind,r.title]));
 const sheets=rows.map((r,i)=>i>=first&&r.kind==="作业"&&!/考试|测验|期末|期中/.test(r.title)?String(i):null).filter(Boolean);
 if (sheets[0]!==String(first))throw Error("当前页面不属于练习");
 const names=sheets.map((i,n)=>(n+1)+". "+rows[i].title).join("\n");
 if (!window.confirm("仅限允许自动提交的模拟练习。将按目录处理以下 "+sheets.length+" 份作业，发送题目及图片至 "+(provider==="deepseek"?"DeepSeek":"GPT")+"，可能产生费用。已有选择将原样提交，未选题将自动选择并提交，可能无法撤销。确认全部允许后开始。\n"+names))throw Error("未开始");
 const scope={course,sheets};
 let current,doc,lastRoute;
 const visited=new Set();
 const inScope=()=>route()?.[1]===course&&!signal.aborted;
 function active(sheet){
   const list=directory();
   if(JSON.stringify(list.map(r=>[r.kind,r.title]))!==signature)return false;
   return list[sheet]?.row.classList.contains("is-active")&&list.filter(r=>r.row.classList.contains("is-active")).length===1;
 }
 function checkPrompt(d){
   if (!d)return;
   const blocks=visible(d,'dialog[open],[role="dialog"],[aria-modal="true"]');
   const challenge=visible(d,'[id*="captcha" i],[class*="captcha" i],iframe[title*="验证"],iframe[src*="captcha" i]');
   if (challenge.length||blocks.some(el=>/滑块|拼图|人机验证|安全验证/.test(text(el))))
     throw Error("检测到验证，请返回页面手动完成，核对进度后再开启");
   if(blocks.length)throw Error("页面弹窗需要人工确认");
 }
 function safe(sheet){
   checkPrompt(document);
   checkPrompt(doc);
   if (!inScope()||current!==sheet||!active(sheet)||doc!==frameDoc()||route()?.[2]!==lastRoute)
     throw Error("页面变化或需要人工确认");
 }
 const normalDelay=()=>500+Math.floor(Math.random()*501);
 const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 async function wait(fn,reason,interval=()=>250){
   const end=Date.now()+15000;
   do{
     signal.throwIfAborted();
     if (!inScope())throw Error("练习已切换或任务已取消");
     const result=fn();
     if(result)return result;
     await delay(interval());
   }while(Date.now()<end);
   throw Error(reason);
 }
 const numbers=d=>visible(d,".problems-aside .J_order");
 const number=d=>text(unique(numbers(d).filter(n=>n.classList.contains("active"))));
 function controls(root,type){
   const labels=visible(root,"label").filter(l=>l.querySelector('input[type="radio"],input[type="checkbox"]'));
   if (type==="判断题"){
     const pair=labels.map(label=>({label,input:label.querySelector("input")}));
     return judgmentControls(pair);
   }
   return labels.map(label=>{
     const input=label.querySelector("input");
     const name=text(label.querySelector(".radioInput"))||text(label)||input.getAttribute("aria-label")||label.getAttribute("aria-label")||"";
     const key=name.match(/^([A-Z])(?:[.、\s]|$)/)?.[1];
     return {label,input,key};
   });
 }
 function fingerprint(q){return JSON.stringify([q.questionType,q.stem,q.context,q.options,q.images]);}
 function progress(){
   const m=doc.body.innerText.match(/(?:^|\s)(\d+)\s*\/\s*(\d+)\s*题/);
   return m?{done:Number(m[1]),total:Number(m[2])}:null;
 }
 function graded(found,id){
   if (found.number!==id||!found.root||number(doc)!==id)return false;
   const value=text(found.root);
   return /本题得分\s*[:：]\s*\d/.test(value)&&/正确答案\s*[:：]\s*\S/.test(value);
 }
 function forwardButton(){
   const direct=button(doc,"下一题");
   if (direct)return direct;
   // Prefer the navigation row containing both Previous and Next over auxiliary controls.
   const prev=unique(visible(doc,'button,[role="button"]').filter(n=>text(n).replace(/\s/g,"")==="上一题"));
   for (let el=prev?.parentElement;el&&el!==doc.body;el=el.parentElement){
     const next=button(el,"下一题");
     if (next)return next;
   }
 }
 async function waitForResult(sheet,id,next){
   let recordedAt,normal,remaining=250,advanced=false,confirmed=false;
   try{
     return await wait(()=>{
       safe(sheet);
       const after=progress();
       if (after&&(after.total!==total||after.done>Number(id)))throw Error("提交后进度异常");
       const counted=after?.done===Number(id);
       const activeId=number(doc),found=detectQuestion(doc);
       const marked=graded(found,id);
       if (marked||counted)confirmed=true;
       if(!confirmed)return;
       if(next===null){
         if (counted&&(marked||!button(doc,"提交")))return {sheet,id,accepted:true,finished:true};
         return;
       }
       if (activeId&&activeId!==id&&activeId!==next)throw Error("平台切换到了非预期题号");
       if(activeId===next&&found.number===next)return {sheet,id,accepted:true,next};
       if(advanced||activeId!==id||found.number!==id||(!marked&&(!counted||button(doc,"提交"))))return;
       recordedAt??=Date.now();
       normal??=normalDelay();
       const zero=marked&&/本题得分\s*[:：]\s*0(?:\.0+)?(?![\d.])/.test(text(found.root));
       const left=(zero?1500:normal)-(Date.now()-recordedAt);
       remaining=left>0?Math.min(250,left):250;
       if (left>0)return;
       const forward=forwardButton();
       if(!forward)return;
       advanced=true;
       update("第 "+id+" 题已提交，继续下一题");
       forward.click();
     },"RESULT_TIMEOUT",()=>remaining);
   }catch(e){
     if(e.message!=="RESULT_TIMEOUT")throw e;
     if (advanced)throw Error("已点击下一题，页面未切换，不重复点击");
     if(confirmed)throw Error(next?"已确认提交，未找到唯一可用的下一题入口":"等待整份完成进度超时");
     throw Error("未确认第 "+id+" 题提交结果，不重复提交");
   }
 }
 let total;
 const adapter={
   inScope,
   async open(sheet){
     update("正在核对练习目录");
     if(current!==undefined){
       safe(current);
       const row=directory()[sheet]?.row;
       const link=row?.querySelector(".leaf-item-title");
       if(!enabled(link)||!questionVisible(link)||row.querySelector(".icon-suoding"))throw Error("下一份不可用");
       link.click();
     }
     const old=lastRoute;
     doc=await wait(()=>{
       const d=frameDoc(),id=route()?.[2];
       checkPrompt(document);checkPrompt(d);
       if (!d||!id||id===old||!active(sheet)||!d.location.pathname.endsWith("/iframe-exercise/"+course+"/"+id))return;
       if(numbers(d).length&&number(d))return d;
     },"未确认目标练习");
     current=sheet;lastRoute=route()[2];
     if(visited.has(lastRoute))throw Error("练习重复");
     visited.add(lastRoute);
     safe(sheet);
     const ids=numbers(doc).map(text);
     if (ids.some((id,i)=>Number(id)!==i+1))throw Error("题号不连续");
     total=ids.length;
     const start=ids.indexOf(number(doc));
     const initial=progress();
     if(start>=0&&graded(detectQuestion(doc),ids[start])){
       if(start===ids.length-1)throw Error("末题已判分，请核对整份进度");
       await waitForResult(sheet,ids[start],ids[start+1]);
       return ids.slice(start+1);
     }
     if(start<0||!initial||initial.total!==total||initial.done!==start)
       throw Error("请定位到第一道未提交的题目，核对已交进度");
     return ids.slice(start);
   },
   async read(sheet,id){
     safe(sheet);
     if(number(doc)!==id)throw Error("题号与平台进度不一致");
     const found=await wait(()=>{
       safe(sheet);
       const f=detectQuestion(doc);
       if(number(doc)===id&&f.number===id)return f;
     },"未定位到目标题号");
     await delay(650);
     safe(sheet);
     const f=detectQuestion(doc);
     if (f.root!==found.root||f.number!==id)throw Error("题目正在切换");
     if(graded(f,id))throw Error("本题已有判分，不重复提交");
     const data=parseQuestion(f,crypto.randomUUID());
     const type=f.type,choices=controls(f.root,type),labels=choices.map(c=>c.key);
     if(!/^(单选题|单项选择题|多选题|多项选择题|判断题)$/.test(type)||labels.length<2||
        labels.some(k=>!k)||new Set(labels).size!==labels.length||
        (type!=="判断题"&&data.options.some((o,i)=>o.label!==labels[i]))||
        data.warnings.some(w=>/不完整|为空|尚未就绪|无法在本地|查看原题/.test(w)))throw Error("题型或选项无法可靠对应");
     if (choices.some(c=>!enabled(c.input)))throw Error("题目不可编辑");
     const existing=choices.filter(c=>c.input.checked).map(c=>c.key);
     if (existing.length)update("第 "+id+" 题 · 沿用已有选择 "+existing.join("、"));
     return {sheet,id,type,labels,data,stem:data.stem,root:f.root,existing};
   },
   current(q){
     safe(q.sheet);
     const f=detectQuestion(doc);
     return f.root===q.root&&f.number===q.id&&number(doc)===q.id&&fingerprint(parseQuestion(f,"check"))===fingerprint(q.data);
   },
   solve(q){
     const d=q.data;
     const key=JSON.stringify([d.questionNumber,d.questionType,d.context,d.stem,d.options,d.images,d.warnings]);
     if (current===sheets[0]&&cached?.provider===provider&&cached.key===key){
       const reply=cached.message;cached=null;
       if(/不确定|无法核实|无法辨认|未找到可靠依据/.test(reply.answer))throw Error("答案缺少可靠依据");
       update("第 "+q.id+" 题 · 复用已有答案",reply);
       return reply.answer;
     }
     update("正在获取第 "+q.id+" 题参考答案");
     return new Promise((resolve,reject)=>{
       const port=chrome.runtime.connect({name:"answer"});
       let done=false;
       const finish=(err,value)=>{
         if (done)return;
         done=true;signal.removeEventListener("abort",abort);port.disconnect();
         if(err)reject(Error(err));else resolve(value);
       };
       const abort=()=>finish("已停止");
       signal.addEventListener("abort",abort,{once:true});
       port.onDisconnect.addListener(()=>finish("答题连接中断"));
       port.onMessage.addListener(m=>{
         if (m.error)finish("获取答案失败 "+m.error);
         else if(m.answer){
           if(/不确定|无法核实|无法辨认|未找到可靠依据/.test(m.answer))return finish("答案缺少可靠依据");
           update("第 "+q.id+" 题 · 核对选项",m);
           finish(null,m.answer);
         }
       });
       port.postMessage({provider,question:q.data});
     });
   },
   async select(q,keys){
     update('第 '+q.id+' 题 · 正在选中 '+keys.join('、'));
     const selected=()=>controls(q.root,q.type).filter(c=>c.input.checked).map(c=>c.key);
     if (selected().length)return false;
     for(const k of keys){
       if (!adapter.current(q))return false;
       const c=unique(controls(q.root,q.type).filter(c=>c.key===k));
       if(!c||!enabled(c.input)||c.input.checked)return false;
       c.label.click();
       if (k!==keys[keys.length-1])await delay(350);
     }
     const accepted=await wait(()=>{
       if(!adapter.current(q))throw Error("作答过程中题目发生变化");
       const actual=selected();
       return actual.length===keys.length&&keys.every(k=>actual.includes(k));
     },"未确认页面已选中答案");
     update('第 '+q.id+' 题 · 已确认选中 '+keys.join('、'));
     return accepted;
   },
   async submit(q,keys,next){
     await delay(normalDelay());
     signal.throwIfAborted();
     const {sheet,id}=q;
     safe(sheet);
     if (!adapter.current(q))throw Error("提交前题目发生变化");
     const live=controls(q.root,q.type);
     if(graded(detectQuestion(doc),id)||live.some(c=>!enabled(c.input)))throw Error("已判分或不可编辑，不重复提交");
     const selected=live.filter(c=>c.input.checked).map(c=>c.key);
     if(selected.length!==keys.length||!keys.every(k=>selected.includes(k)))throw Error("提交前选项发生变化");
     const before=progress();
     if(!before||before.total!==total||before.done!==Number(id)-1)throw Error("提交前进度不符");
     const submit=button(doc,"提交");
     if(!submit)throw Error("提交按钮不可用或不唯一，请手动核对");
     update("提交第 "+id+" 题 · "+(next?"等待平台自动切题":"等待整份完成"));
     diagnostic('auto');
     submit.click();
     return waitForResult(sheet,id,next);
   }
 };
 return runPractice(adapter,scope,signal);
}

function judgmentControls(pair){
 if(pair.length!==2)return [];
 for (const c of pair){
   const icon=c.label.querySelector(".radioInput");
   const hints=[icon?.innerText,c.label.innerText,...[c.input,c.label,icon].flatMap(n=>
     ["aria-label","title"].map(a=>n?.getAttribute?.(a)))];
   const keys=new Set(hints.filter(Boolean).map(t=>practiceChoice("判断题",t,[])?.[0]).filter(Boolean));
   if(keys.size>1)return [];
   c.key=[...keys][0];
 }
 if(pair.every(c=>c.key))return pair[0].key!==pair[1].key?pair:[];
 if(pair.some(c=>c.key)){
   const known=pair.find(c=>c.key);
   pair.find(c=>!c.key).key=known.key==="正确"?"错误":"正确";
   return pair;
 }
 // User-confirmed layout: two unlabelled icons, tick on the left and cross on the right.
 if (pair.some(c=>c.label.innerText?.trim()||c.input.type!=="radio"))return [];
 const [a,b]=pair.map(c=>c.label.getBoundingClientRect());
 if (![a,b].every(r=>r.width>0&&r.height>0)||Math.abs(a.top-b.top)>Math.min(a.height,b.height)/2||
    !(a.right<=b.left||b.right<=a.left))return [];
 pair[0].key=a.left<b.left?"正确":"错误";
 pair[1].key=a.left<b.left?"错误":"正确";
 return pair;
}
