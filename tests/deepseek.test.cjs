const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const read=p=>fs.readFileSync(__dirname+"/../"+p+".js","utf8");
const input=require("../backend/ai/input");
const q={source:"yuketang",questionType:"单选",stem:"前⟦图1⟧后",images:[{ref:1,role:"stem",data:"data:image/png;base64,iVBORw0KGgo="}],options:[{label:"A",content:"一"}]};
function client(status=200,key="test-key-offline"){
 const mod={},calls=[];
 vm.runInNewContext(read("backend/ai/deepseek"),{module:mod,__dirname,TextDecoderStream,
  require:p=>p==="./input"?input:p==="node:fs"?{existsSync:()=>false}:require(p),
  process:{env:{DEEPSEEK_API_KEY:key}},fetch:async(url,opts)=>{
    calls.push({url,opts});
    return new Response('data: {"choices":[{"delta":{"reasoning_content":"hidden"}}]}\r\n\ndata: {"choices":[{"delta":{"content":"A"}}]}\n\ndata: {"choices":[{"finish_reason":"stop","delta":{}}]}\n\n',{status});
  }});
 return {...mod.exports,calls};
}
test("DeepSeek multimodal order, endpoint, final content only",async()=>{
 const m=client(),parts=[],res=await m.solve(q,e=>parts.push(e.delta),new AbortController().signal);
 assert.equal(res.answer,"A");assert.deepEqual(parts,["A"]);
 const [{url,opts}]=m.calls;
 assert.equal(url,"https://api.deepseek.com/chat/completions");
 const body=JSON.parse(opts.body);
 assert.deepEqual(body.tools,[{type:"deepseek_web_search"}]);assert.equal(body.tool_choice,undefined);assert.equal(res.searched,false);
 assert.equal(body.thinking.type,"enabled");
 assert.equal(body.reasoning_effort,"high");
 assert.equal(body.max_tokens,8192);
 assert.equal(body.model,"deepseek-flash");assert.ok(!opts.body.includes("test-key-offline"));
 assert.match(body.messages[0].content,/依据.*30字/);
 const blocks=body.messages[1].content,i=blocks.findIndex(x=>x.type==="image_url");
 assert.equal(blocks[i-1].text,"前");assert.equal(blocks[i+1].text,"后");
 assert.equal(blocks[i].image_url.url,q.images[0].data);
 assert.throws(()=>m.payload({...q,images:[]}),/MISSING_IMAGE/);
});
test("no key or already cancelled never sends",async()=>{
 for(const key of ["","test-fake-key"]){
   const m=client(200,key),c=new AbortController();if(key)c.abort();
   await assert.rejects(m.solve(q,()=>{},c.signal),key?/abort/i:/DS_KEY/);assert.equal(m.calls.length,0);
 }
});
test("key, balance and quota failures do not retry or fall back",async()=>{
 for(const [status,error] of [[401,/DS_KEY/],[402,/DS_BALANCE/],[429,/DS_LIMIT/],[500,/DS_API/]]){
   const m=client(status);await assert.rejects(m.solve(q,()=>{},new AbortController().signal),error);
   assert.equal(m.calls.length,1);
 }
});
test("discard unfinished streamed answers",async()=>{
 const m=client();await assert.rejects(m.stream(new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n').body,()=>{}),/INCOMPLETE/);
});
test("server routes are separate and DeepSeek requires no GPT session",async()=>{
 const mod={},calls=[],auth={active:()=>null};
 const ds={keyStatus:()=>({configured:true}),solve:async()=>{calls.push("ds");return {answer:"A"}}};
 const gpt={solve:async()=>{calls.push("gpt");return {answer:"B"}}};
 vm.runInNewContext(read("backend/server")+'\norigin="chrome-extension://abcdefghijklmnopabcdefghijklmnop";',{module:mod,AbortSignal,AbortController,
   require:p=>({"node:http":{},"./auth/session":auth,"./ai/client":gpt,"./ai/deepseek":ds})[p]});
 async function run(url){
   let data;
   await mod.exports.handle({url,headers:{host:"127.0.0.1:18763",origin:"chrome-extension://abcdefghijklmnopabcdefghijklmnop","x-auto-play":"5","content-type":"application/json"},
     method:"POST",setEncoding(){},async *[Symbol.asyncIterator](){yield "{}"}},
     {setHeader(){},on(){},write(line){data=JSON.parse(line)},end(){}});
   return data;
 }
 assert.deepEqual(await run("/deepseek-status"),{configured:true});
 assert.equal((await run("/deepseek-solve")).answer,"A");
 assert.equal((await run("/solve")).error,"AUTH");
 auth.active=()=>({});assert.equal((await run("/solve")).answer,"B");assert.deepEqual(calls,["ds","gpt"]);
});
test("background rejects stale provider and sends only to selected route",async()=>{
 let connect,provider="gpt";const urls=[],errors=[];
 vm.runInNewContext(read("extension/background/ai"),{supported:()=>true,AbortController,TextDecoderStream,setInterval,clearInterval,
   fetch:async url=>{urls.push(url);return new Response("{}\n")},
   chrome:{storage:{local:{get:async()=>({enabled:true,answerProvider:provider})}},runtime:{
     onMessage:{addListener(){}},onConnect:{addListener(fn){connect=fn}}}}});
 async function run(requested){
   let receive;connect({name:"answer",sender:{frameId:0},onDisconnect:{addListener(){}},onMessage:{addListener(fn){receive=fn}},
     postMessage(e){if(e.error)errors.push(e.error)},disconnect(){}});
   await receive({provider:requested,question:q});
 }
 await run("gpt");provider="deepseek";await run("gpt");await run("deepseek");
 assert.deepEqual(errors,["PROVIDER_CHANGED"]);assert.deepEqual(urls.map(u=>new URL(u).pathname),["/solve","/deepseek-solve"]);
});
test("popup stores the selection and ignores previous provider status",async()=>{
 const nodes={},calls=[];let change,finish;
 const doc={getElementById:id=>nodes[id]??={}};
 const prefs={get:async defaults=>defaults,set:async data=>change({answerProvider:{newValue:data.answerProvider}},"local")};
 vm.runInNewContext(read("extension/popup/account"),{document:doc,setInterval(){},chrome:{
   runtime:{sendMessage:async ({ai})=>{calls.push(ai);if(ai==="status")return new Promise(r=>finish=r);return {configured:false}}},
   storage:{local:prefs,onChanged:{addListener(fn){change=fn}}}}});
 const tick=()=>new Promise(r=>setImmediate(r));await tick();
 assert.equal(nodes.answerProvider.value,"gpt");nodes.answerProvider.value="deepseek";
 await nodes.answerProvider.onchange();await tick();finish({connected:false});await tick();
 assert.equal(nodes.gptTools.hidden,true);assert.equal(nodes.dsTools.hidden,false);
 assert.match(nodes.dsStatus.textContent,/未配置/);assert.deepEqual(calls,["status","deepseek-status"]);
 nodes.answerProvider.value="gpt";await nodes.answerProvider.onchange();assert.equal(nodes.dsTools.hidden,true);
});
test("Windows key round trip with synthetic data only",{skip:process.platform!=="win32"},async()=>{
 const fake="offline-only-example";
 const ps=require("node:path").join(process.env.SystemRoot,"System32/WindowsPowerShell/v1.0/powershell.exe");
 const sealed=require("node:child_process").execFileSync(ps,["-NoProfile","-NonInteractive","-Command",
   "$env:PSModulePath=$PSHOME+'\\Modules'; ConvertTo-SecureString 'offline-only-example' -AsPlainText -Force | ConvertFrom-SecureString"],{windowsHide:true});
 const mod={};let ok=false;
 vm.runInNewContext(read("backend/ai/deepseek"),{module:mod,__dirname,TextDecoderStream,
  require:p=>p==="./input"?input:p==="node:fs"?{existsSync:()=>true,readFileSync:()=>sealed}:require(p),
  process:{env:{SystemRoot:process.env.SystemRoot}},fetch:async(url,opts)=>{
    ok=opts.headers.Authorization==="Bearer "+fake;return new Response("",{status:402});
  }});
 await assert.rejects(mod.exports.solve(q,()=>{},new AbortController().signal),/DS_BALANCE/);
 assert.equal(ok,true);
});
test("Popup save, restart, replace and clear using isolated in-memory files",{skip:process.platform!=="win32"},async()=>{
 const files=new Map();
 const fakeFs={existsSync:f=>files.has(f),readFileSync:f=>Buffer.from(files.get(f)),mkdirSync(){},
   writeFileSync:(f,data)=>files.set(f,data),renameSync:(a,b)=>{files.set(b,files.get(a));files.delete(a)},rmSync:f=>files.delete(f)};
 function fresh(){
   const mod={};vm.runInNewContext(read("backend/ai/deepseek"),{module:mod,__dirname,crypto,TextDecoderStream,
     require:p=>p==="./input"?input:p==="node:fs"?fakeFs:require(p),
     process:{env:{SystemRoot:process.env.SystemRoot}},fetch:async(_,opts)=>{
       assert.equal(opts.headers.Authorization,"Bearer fake-local-second");return new Response("",{status:402});
     }});
   return mod.exports;
 }
 assert.throws(()=>fresh().changeKey("save",""),/DS_KEY/);
 assert.equal(fresh().changeKey("save","fake-local-first").local,true);
 assert.equal(fresh().keyStatus().configured,true);
 assert.equal(fresh().changeKey("save","fake-local-second").local,true);
 assert.equal(files.size,1);assert.ok(![...files.values()][0].includes("fake-local"));
 await assert.rejects(fresh().solve(q,()=>{},new AbortController().signal),/DS_BALANCE/);
 assert.equal(fresh().changeKey("clear").configured,false);assert.equal(files.size,0);
});
test("popup sends key only to loopback and clears the password field",async()=>{
 const nodes={},doc={getElementById:id=>nodes[id]??={}};
 const calls=[];
 vm.runInNewContext(read("extension/popup/account"),{document:doc,AbortSignal,setInterval(){},confirm:()=>true,
   chrome:{storage:{local:{get:async()=>({answerProvider:"deepseek"})},onChanged:{addListener(){}}},
   runtime:{sendMessage:async()=>({configured:false,local:false})}},
   fetch:async(url,opts)=>{calls.push([url,JSON.parse(opts.body)]);return Response.json({local:calls.length===1,configured:calls.length===1})}});
 await new Promise(r=>setImmediate(r));
 nodes.dsKey.value="fake-local-first";nodes.dsKey.oninput();await nodes.dsSave.onclick();
 assert.equal(nodes.dsKey.value,"");assert.equal(nodes.dsClear.disabled,false);
 await nodes.dsClear.onclick();
 assert.deepEqual(calls,[["http://127.0.0.1:18763/deepseek-key",{action:"save",key:"fake-local-first"}],
 ["http://127.0.0.1:18763/deepseek-key",{action:"clear"}]]);
});
test("DeepSeek reports response model independently of request alias",async()=>{
 const m=client();
 const response=new Response('data: {"model":"ds-example","choices":[{"delta":{"content":"B"}}]}\n\ndata: {"choices":[{"finish_reason":"stop"}]}\n\n');
 const r=await m.stream(response.body,()=>{});
 assert.equal(r.reportedModel,"ds-example");
 assert.equal(r.model,"deepseek-flash");
});



test("DeepSeek confirms search from final calls and filters URLs",async()=>{
 for(const status of ["completed","failed"]){
  const call={type:"deepseek_web_search",action:{type:"search"},status,sources:[{url:"https://example.org"},{url:"javascript:bad"}]};
  const delta={content:"A",annotations:[{type:"url_citation",url_citation:{url:"https://example.org"}}],server_tool_calls:[{calls:[call]}]};
  const line=JSON.stringify({choices:[{finish_reason:"stop",delta}]});
  const r=await client().stream(new Response("data: "+line+"\n").body,()=>{});
  assert.equal(r.searched,status==="completed");assert.equal(r.links.length,status==="completed"?1:0);
 }
});

test("uncited search hits are not evidence",async()=>{
 const call={type:"deepseek_web_search",action:{type:"search"},status:"completed",sources:[{url:"https://example.org"}]};
 const delta={content:"答案：不确定\n依据：未找到可靠依据",server_tool_calls:[{calls:[call]}]};
 const line=JSON.stringify({choices:[{finish_reason:"stop",delta}]});
 const r=await client().stream(new Response("data: "+line+"\n").body,()=>{});
 assert.equal(r.searched,true);assert.equal(r.links.length,0);
});
