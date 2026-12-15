const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const source=p=>fs.readFileSync(__dirname+"/../"+p+".js","utf8");
function mock(slug,reported){
 const calls=[],mod={};
 vm.runInNewContext(source("backend/ai/client"),{module:mod,TextDecoderStream,
 require:p=>p.endsWith("session")?{token:async()=>"fake",active:()=>({client:1})}:p.endsWith("oauth")?{resource:"mock"}:()=>[],
 fetch:async(path,opts)=>{
 calls.push(opts.body);
 if(path.endsWith("/models"))return Response.json({models:[{slug,visibility:"list",input_modalities:["text","image"]}]});
 return new Response((reported?"data: "+JSON.stringify({type:"response.created",response:{model:reported}})+"\n":"")+'data: {"type":"response.output_text.delta","delta":"A"}\n\ndata: {"type":"response.completed","response":{"status":"completed"}}\n\n');
 }});
 return {calls,run:()=>mod.exports.solve({},()=>{},new AbortController().signal)};
}
test("Luna only, no tools, no storage, streamed text",async()=>{
 const m=mock("gpt-6-luna");assert.equal((await m.run()).answer,"A");
 const b=JSON.parse(m.calls[1]);assert.equal(b.model,"gpt-6-luna");assert.equal(b.tools,undefined);assert.equal(b.store,false);
});
test("no fallback when unavailable",async()=>{
 const m=mock("other");await assert.rejects(m.run(),/MODEL/);assert.equal(m.calls.length,1);
});
test("manual only, cancelled answers ignored on change",()=>{
 let receive,n=0,last;
 const panel={display(){},showAnswer(t){last=t}};
 const a=vm.runInNewContext(source("extension/content/answers")+"\ncreateAnswers()",{
 questionState:{current:()=>({stem:"1"})},chrome:{runtime:{connect:()=>({onMessage:{addListener(fn){receive=fn}},
 onDisconnect:{addListener(){}},disconnect(){},postMessage(){n++}})}}});
 a.update(panel,{stem:"1"});assert.equal(n,0);a.click(panel);assert.equal(n,1);
 a.update(panel,{stem:"2"});receive({answer:"A"});assert.equal(last,"等待请求");assert.equal(n,1);
});
test("GPT reported model stays separate from requested one",async()=>{
 assert.equal((await mock("gpt-6-luna","gpt-report-123").run()).reportedModel,"gpt-report-123");
 assert.equal((await mock("gpt-6-luna").run()).reportedModel,null);
});
test("answer status uses reported model or explicit unknown",()=>{
 for(const reportedModel of ["deepseek-real",undefined]){
   let receive,status,request;
   const a=vm.runInNewContext(source("extension/content/answers")+"\ncreateAnswers()",{
    questionState:{current:()=>({stem:"test"})},chrome:{runtime:{connect:()=>({onMessage:{addListener(fn){receive=fn}},
    onDisconnect:{addListener(){}},disconnect(){},postMessage(m){request=m}})}}});
   a.click({showAnswer(...args){status=args[3]}},"deepseek");
   assert.equal(request.provider,"deepseek");
   receive({answer:"A",model:"deepseek-flash",reportedModel});
   assert.equal(status,"已完成 · 返回模型："+(reportedModel||"未确认"));
 }
});
