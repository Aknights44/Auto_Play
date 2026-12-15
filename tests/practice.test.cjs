const test=require("node:test"),assert=require("node:assert/strict");
const {runPractice,practiceChoice}=require("../extension/content/practice-runner");
test("strict answer matching",()=>{
 assert.deepEqual(practiceChoice("单选题","答案：C\n依据：说明",["B","C"]),["C"]);
 assert.deepEqual(practiceChoice("多选题","A、B",["A","B"]),["A","B"]);
 assert.deepEqual(practiceChoice("判断题","错误",[]),["错误"]);
 for(const a of ["","不确定","AB","C","B 或 A"])assert.equal(practiceChoice("单选题",a,["A","B"]),null);
});
function fixture(change={}){
 const log=[],job=new AbortController(),scope={sheets:["first","second"]};
 const adapter={inScope:()=>true,open:s=>{log.push(s);return ["1","2"]},
 read:(sheet,id)=>({sheet,id,stem:"模拟",type:"单选题",labels:["A","B"]}),
 solve:()=>"答案：A",current:()=>true,select:(q,k)=>{log.push(k[0]);return true},
 submit:({sheet,id},keys,next)=>{log.push("submit"+id);return {sheet,id,next,finished:next===null,accepted:true}},...change};
 return {log,job,adapter,run:()=>runPractice(adapter,scope,job.signal)};
}
test("two simulated sheets, one submission per question",async()=>{
 const t=fixture();assert.equal(await t.run(),2);
 assert.deepEqual(t.log,["first","A","submit1","A","submit2","second","A","submit1","A","submit2"]);
});
test("stop on ambiguous result, stale question, failed selection, incomplete sheet or missing receipt",async()=>{
 for(const change of [{solve:()=>"不确定"},{current:()=>false},{select:()=>false},{submit:({sheet,id})=>({sheet,id,next:"2",finished:false,accepted:true})},{submit:()=>null},{submit:()=>({sheet:"other",accepted:true})}]){
  const t=fixture(change);await assert.rejects(t.run());assert.ok(!t.log.includes("second"));
 }
});
test("stop before choosing on cancellation",async()=>{
 const t=fixture();t.adapter.solve=()=>{t.job.abort();return "A"};
 await assert.rejects(t.run());assert.deepEqual(t.log,["first"]);
});
test("practice page reuses C, checks selection and stops on cancellation before submission",async()=>{
 const vm=require("node:vm"),fs=require("node:fs");
 for(const mode of ["normal","cancel","disabled","duplicate","existing"]){
  const stop=mode==="cancel";
  const job=new AbortController(),events=[];
  const active={contains:()=>true},value=innerText=>({innerText});
  const row={classList:active,querySelector:s=>s===".leaf-item-tag"?value("作业"):s===".leaf-item-title"?value("模拟练习"):null};
  const menu={querySelectorAll:()=>[row]};
  const labels=["A","B","C","D"].map(k=>{
   const input={checked:mode==="existing"&&k==="B",closest:()=>null};
   return {querySelector:s=>s===".radioInput"?value(k):input,click(){events.push(k);input.checked=true;submit.disabled=mode==="disabled";if(stop)job.abort()}};
  });
  const root={querySelectorAll:()=>labels};
  const submit={innerText:"提 交",disabled:mode!=="existing",closest:()=>null,click(){events.push("submit");this.disabled=true;doc.body.innerText="1/1 题"}};
  const doc={location:{pathname:"/v2/web/iframe-exercise/1/2"},body:value("0/1 题"),
   querySelectorAll:s=>s.includes("J_order")?[{innerText:"1",classList:active}]:s.startsWith("button,")?(mode==="duplicate"?[submit,submit]:[submit]):[]};
  const document={querySelectorAll:s=>s.startsWith("iframe")?[{contentDocument:doc}]:s.includes("nav-list")?[menu]:[]};
  const data={questionNumber:"1",questionType:"单选题",stem:"例题",options:["A","B","C","D"].map(label=>({label})),images:[],warnings:[]};
  const key=JSON.stringify(["1","单选题",null,"例题",data.options,[],[]]);
  const ctx=vm.createContext({window:{confirm:()=>true},document,location:{pathname:"/ai-workspace/lms-graph/1/exercise/2"},
   crypto:require("node:crypto"),questionVisible:()=>true,detectQuestion:()=>({number:"1",type:"单选题",root}),
   parseQuestion:()=>data,setTimeout:fn=>fn(),runPractice,practiceChoice});
  vm.runInContext(fs.readFileSync(__dirname+"/../extension/content/practice-page.js","utf8"),ctx);
  const task=ctx.practiceSession("deepseek",()=>{},job.signal,{provider:"deepseek",key,message:{answer:"答案：C\n依据：示例"}});
  if(mode==="existing"){assert.equal(await task,1);assert.deepEqual(events,["submit"]);continue;}
  if(stop)await assert.rejects(task);else if(mode!=="normal")await assert.rejects(task,/提交按钮不可用或不唯一/);else assert.equal(await task,1);
  assert.deepEqual(events,mode!=="normal"?["C"]:["C","submit"]);
 }
});
test("two independent practice switches default off",()=>{
 const vm=require("node:vm"),fs=require("node:fs"),nodes=[],changes=[];
 const node=tag=>{const el={tag,append(child){if(typeof child==="object")child.parentElement=this},style:{},classList:{toggle(){}},setAttribute(){},attachShadow(){return node("shadow")}};nodes.push(el);return el};
 const ctx=vm.createContext({document:{createElement:node,documentElement:node("html"),getElementById:()=>null},innerWidth:1200,innerHeight:800,window:{addEventListener(){}}});
 vm.runInContext(fs.readFileSync(__dirname+"/../extension/content/floating-panel.js","utf8"),ctx);
 const panel=ctx.createQuestionPanel({},{practice:true,solve:v=>changes.push("solve"+v),batch:v=>changes.push(v)});
 const boxes=nodes.filter(n=>n.type==="checkbox");assert.equal(boxes.length,2);
 const [solve,box]=boxes;
 assert.equal(solve.checked,false);assert.equal(box.checked,false);
 solve.checked=true;solve.onchange({isTrusted:true});
 assert.equal(box.checked,false);
 for(const on of [true,false]){
   box.checked=on;box.onchange({isTrusted:true});panel.batchStatus(on,"test");
   assert.equal(box.checked,on);assert.equal(box.disabled,false);
 }
 assert.deepEqual(changes,["solvetrue",true,false]);
});
test("platform advances itself after submit, delayed transition or missing response never causes a second click",async()=>{
 const vm=require("node:vm"),fs=require("node:fs");
 for(const mode of ["auto","stalled","wrong","marked","resume","hidden","challenge"]){
  const stalled=mode==="stalled",feedback=mode==="marked"||mode==="resume";
  let picked,submitted,tick=0,no=1,answered=0,checked=false,advanceAt=Infinity;
  const log=[],value=innerText=>({innerText});
  const row={classList:{contains:()=>true},querySelector:s=>s===".leaf-item-tag"?value("作业"):s===".leaf-item-title"?value("练习"):null};
  const labels=["A","B"].map(k=>{
    const input={get checked(){return checked&&k==="A"},closest:()=>null};
    return {querySelector:s=>s===".radioInput"?value(k):input,click(){picked=tick;log.push(k+no);checked=true}};
  });
  if(mode==="resume")answered=1;
  const root={querySelectorAll:()=>labels,get innerText(){return feedback&&no===1&&answered===1?"本题得分：0\n正确答案：错误":""}};
  const submit={innerText:"提交",get disabled(){return !checked},closest:()=>null,click(){
    assert.ok(tick-picked>=500&&tick-picked<=1000);submitted=tick;log.push("submit"+no);
    if(mode==="hidden"||mode==="challenge")document.hidden=doc.hidden=true;
    if(!stalled)advanceAt=tick+500;
  }};
  const forward={innerText:"下一题",closest:()=>null,click(){
   if(mode==="resume")assert.equal(tick,1500);
   else if(feedback)assert.equal(tick-submitted,2000);
   else assert.ok(tick-submitted>=1000&&tick-submitted<=1500);
   assert.equal(answered,1);assert.equal(no,1);log.push("next");no=2;
  }};
  const prev={innerText:"上一题",parentElement:{querySelectorAll:()=>[forward]}};
  const extra={innerText:"下一题",closest:()=>null,click(){throw Error("wrong control")}};
  const nums=[1,2].map(i=>({innerText:String(i),classList:{contains:()=>no===i},click(){throw Error("unexpected navigation")}}));
  const doc={location:{pathname:"/web/iframe-exercise/1/2"},body:{get innerText(){return feedback&&no===1?"0/2 题":answered+"/2 题"}},
    querySelectorAll:s=>s.includes("captcha")&&mode==="challenge"&&doc.hidden?[value("滑块验证")]:s.includes("J_order")?nums:s.startsWith("button,")?(feedback?[prev,submit,forward,extra]:[submit,forward]):[]};
  const document={querySelectorAll:s=>s.startsWith("iframe")?[{contentDocument:doc}]:s.includes("nav-list")?[{querySelectorAll:()=>[row]}]:[]};
  const ctx=vm.createContext({document,window:{confirm:()=>true},location:{pathname:"/ai-workspace/lms-graph/1/exercise/2"},
    chrome:{runtime:{connect(){let receive;return {onMessage:{addListener:f=>receive=f},onDisconnect:{addListener(){}},disconnect(){},postMessage(){receive({answer:"A"})}}}}},
    questionVisible:()=>true,detectQuestion:()=>({number:String(no),type:"单选题",root}),
    parseQuestion:()=>({stem:"Q"+no,options:[{label:"A"},{label:"B"}],warnings:[]}),
    Date:{now:()=>tick},setTimeout(fn,ms){tick+=ms;if(tick>=advanceAt){advanceAt=Infinity;checked=false;answered=no;if(mode==="auto"||mode==="hidden")no=2}fn()},
    crypto:require("node:crypto"),runPractice,practiceChoice});
  vm.runInContext(fs.readFileSync(__dirname+"/../extension/content/practice-page.js","utf8"),ctx);
  const task=ctx.practiceSession("gpt",()=>{},new AbortController().signal);
  if(mode==="challenge"){await assert.rejects(task,/检测到验证/);assert.deepEqual(log,["A1","submit1"]);continue;}
  if(stalled)await assert.rejects(task,/不重复提交/);else assert.equal(await task,1);
  assert.deepEqual(log,stalled?["A1","submit1"]:mode==="resume"?["next","A2","submit2"]:mode!=="auto"&&mode!=="hidden"?["A1","submit1","next","A2","submit2"]:["A1","submit1","A2","submit2"]);
 }
});

test("judgment icons: explicit meaning before left/right, reject ambiguous geometry",()=>{
 const vm=require("node:vm"),fs=require("node:fs");
 const ctx=vm.createContext({practiceChoice});
 vm.runInContext(fs.readFileSync(__dirname+"/../extension/content/practice-page.js","utf8"),ctx);
 const option=(left,innerText="")=>({input:{type:"radio"},label:{innerText,querySelector:()=>null,
   getBoundingClientRect:()=>({left,right:left+30,width:30,height:30,top:5})}});
 const icons=ctx.judgmentControls([option(90),option(10)]);
 for(const v of ["正确","对","✓","✔"])assert.equal(icons[1].key,practiceChoice("判断题","答案："+v,[])[0]);
 for(const v of ["错误。","错","×","✗"])assert.equal(icons[0].key,practiceChoice("判断题",v,[])[0]);
 assert.equal(ctx.judgmentControls([option(10,"×"),option(90,"✓")])[0].key,"错误");
 assert.equal(ctx.judgmentControls([option(10),option(10)]).length,0);
});

test("existing answer bypasses AI and selection, next question still runs",async()=>{
 const t=fixture();
 const read=t.adapter.read;
 t.adapter.read=(sheet,id)=>({...read(sheet,id),existing:id==="1"?["B"]:[]});
 t.adapter.solve=q=>{assert.equal(q.id,"2");return "A"};
 const submit=t.adapter.submit;
 t.adapter.submit=(q,k,next)=>{assert.deepEqual(k,[q.id==="1"?"B":"A"]);return submit(q,k,next)};
 assert.equal(await t.run(),2);
 assert.deepEqual(t.log,["first","submit1","A","submit2","second","submit1","A","submit2"]);
});

test("tab visibility alone must not end an active exercise session",()=>{
 const src=require("node:fs").readFileSync(__dirname+"/../extension/content/question-bridge.js","utf8");
 assert.doesNotMatch(src,/visibilitychange[^\n]*halt\(/);
 assert.match(src,/pagehide",stop/);
});
test("verification history is opt-in, deduplicated, bounded, local and erasable",()=>{
 const vm=require("node:vm"),fs=require("node:fs");
 const src=fs.readFileSync(__dirname+"/../extension/content/question-bridge.js","utf8").split("(() => {")[0];
 let history="",trigger,run,disconnected=0,shown=false;
 const doc={querySelectorAll:s=>shown&&s.startsWith("dialog")?[{innerText:"拼图验证 secret-content"}]:[]};
 const ctx=vm.createContext({questionVisible:()=>true,clearTimeout(){},setTimeout(fn){run=fn;return 1},
   MutationObserver:class{constructor(fn){trigger=fn}observe(){}disconnect(){disconnected++}}});
 vm.runInContext(src,ctx);
 const d=ctx.practiceDiagnostics(t=>history=t);
 d.log("manual");assert.equal(history,"");d.toggle(true,doc,doc);
 d.log("auto");shown=true;trigger();run();trigger();run();
 assert.equal(history.match(/疑似验证/g).length,1);
 assert.match(history,/插件点击提交/);assert.doesNotMatch(history,/secret-content/);
 shown=false;trigger();run();assert.match(history,/弹窗消失/);
 for(let i=0;i<50;i++)d.log("manual");
 assert.equal(history.split("\n").length,40);
 d.toggle(false);assert.equal(disconnected,1);d.erase();d.log("auto");assert.equal(history,"");
});

test("auto solve only requests once per question and cancels on switch off",()=>{
 const vm=require("node:vm"),fs=require("node:fs");
 let q={stem:"first"},sent=0,closed=0,receive;
 const panel={display(){},showAnswer(){}};
 const ctx=vm.createContext({questionState:{current:()=>q},chrome:{runtime:{connect:()=>({
   onMessage:{addListener:f=>receive=f},onDisconnect:{addListener(){}},
   postMessage(){sent++},disconnect(){closed++}
 })}}});
 vm.runInContext(fs.readFileSync(__dirname+"/../extension/content/answers.js","utf8"),ctx);
 const answers=ctx.createAnswers();
 const scan=()=>{answers.update(panel,q);answers.solve(panel,"deepseek",true)};
 answers.update(panel,q);assert.equal(sent,0);
 scan();scan();assert.equal(sent,1);
 receive({answer:"A"});scan();assert.equal(sent,1);
 q={stem:"second"};scan();assert.equal(sent,2);
 answers.solve(panel,"deepseek",false);
 assert.equal(closed,2);assert.equal(answers.busy(),false);
});
