const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
function fixture(){
  let now=0;
  const video=()=>({isConnected:true,playbackRate:1,currentTime:0,readyState:4,paused:true});
  const s={v:video(),location:{pathname:"/ai-workspace/lms-graph/1/video/1"}};
  const ctx=vm.createContext({location:s.location,performance:{now:()=>now},window:{},
    MouseEvent:class{constructor(type,opts){Object.assign(this,opts,{type})}},
    document:{querySelectorAll:()=>s.multi?[s.v,video()]:[s.v]}});
  for(const name of ["course-navigator","playback-rate","video-manager"])
    vm.runInContext(fs.readFileSync(__dirname+"/../extension/content/"+name+".js","utf8"),ctx);
  const api=ctx.createVideoManager().rate;
  const event=e=>api.media(s.v,e);
  const step=(rate,count=3)=>{s.v.paused=false;event("timeupdate");
    for(let i=0;i<count;i++){now+=2000;s.v.currentTime+=rate*2;event("timeupdate");}};
  return Object.assign(s,{video,api,event,step,status:()=>api.status(s.v)});
}
test("metadata, pause, resume, SPA replacement, disabled",()=>{
 const s=fixture();s.event("loadedmetadata");assert.equal(s.v.playbackRate,2);assert.ok(s.v.paused);
 s.step(2);assert.match(s.status(),/已生效/);s.v.paused=true;s.event("pause");assert.ok(s.v.paused);assert.doesNotMatch(s.status(),/已生效/);
 s.step(2);assert.match(s.status(),/已生效/);
 s.location.pathname+="/";s.v=s.video();s.event("playing");assert.equal(s.v.playbackRate,2);
 s.api.configure(0);s.v=s.video();s.event("playing");assert.equal(s.v.playbackRate,1);
});
test("actual speed must agree across three samples, seeking and buffering invalidate results",()=>{
 const s=fixture();s.step(1);assert.match(s.status(),/失败/);
 s.event("seeking");s.step(2,2);assert.doesNotMatch(s.status(),/已生效/);
 s.step(2,1);assert.match(s.status(),/已生效/);s.event("waiting");assert.doesNotMatch(s.status(),/已生效/);
});
test("menu movement before click, no repeated clicks, manual override",()=>{
 const s=fixture(),events=[];
 const item={textContent:"2.00X",matches:()=>false,dispatchEvent:e=>events.push(e.type),
   click(){events.push("click");s.v.playbackRate=2}};
 s.v.closest=()=>({querySelector:()=>({querySelectorAll:()=>[item]})});
 s.event("loadedmetadata");s.event("playing");s.step(2);
 assert.deepEqual(events,["mouseover","mousemove","click","mouseout"]);
 s.api.manual();s.v.playbackRate=1.25;s.event("ratechange");s.event("playing");assert.equal(s.v.playbackRate,1.25);
 assert.match(s.status(),/手动/);
});
test("bounded recovery and same-node reload",()=>{
 const s=fixture();s.event("playing");s.v.playbackRate=1;s.event("ratechange");assert.equal(s.v.playbackRate,2);
 s.v.playbackRate=1;s.event("ratechange");s.step(1);assert.equal(s.v.playbackRate,1);assert.match(s.status(),/失败/);
 s.event("emptied");s.event("loadedmetadata");assert.equal(s.v.playbackRate,2);
});
test("new preferred rate, ambiguous player and replacement",()=>{
 const s=fixture();s.multi=true;s.event("playing");assert.equal(s.v.playbackRate,1);
 s.multi=false;for(const n of [1.5,1,2]){s.api.configure(n);s.step(n);assert.match(s.status(),/已生效/);}
});
test("missing option and media error cannot claim success",()=>{
 const s=fixture();
 s.v.closest=()=>({querySelector:()=>({querySelectorAll:()=>[]})});
 s.event("loadedmetadata");s.step(1);assert.match(s.status(),/不支持/);
 s.v.error={code:2};assert.match(s.status(),/异常/);
});
test("popup persists numeric preference and never infers success from a property alone",async()=>{
 const nodes={},saved={enabled:true,doubleSpeed:true,preferredRate:2};
 const read=p=>fs.readFileSync(__dirname+"/../extension/"+p,"utf8");
 for(const [,id] of read("popup/index.html").matchAll(/id="([^"]+)"/g))
   nodes[id]={addEventListener(name,fn){this[name]=fn;}};
 const player={rate:1,playback:"正在播放",speedStatus:"正在检测"};
 const ctx=vm.createContext({document:{getElementById:id=>nodes[id]},setInterval(){},
   chrome:{runtime:{getManifest:()=>JSON.parse(read("manifest.json")),sendMessage:async()=>({
       ...saved,site:true,top:true,count:1,frames:1,selected:{top:true,calls:[],player}})},
     tabs:{query:async()=>[{id:1}]},storage:{local:{set:async d=>Object.assign(saved,d)}}}});
 vm.runInContext(read("popup/popup.js"),ctx);
 const tick=()=>new Promise(r=>setImmediate(r));await tick();
 assert.equal(nodes.preferredRate.value,"2");assert.equal(nodes.actualRate.textContent,"1.00×");
 assert.equal(nodes.rateStatus.textContent,"正在检测");
 nodes.preferredRate.value="1.5";nodes.preferredRate.change();await tick();
 assert.equal(saved.preferredRate,1.5);assert.equal(saved.doubleSpeed,true);
 player.rate=1.5;await ctx.refresh();assert.equal(nodes.rateStatus.textContent,"正在检测");
 player.speedStatus="1.5× 已生效 · 实测 1.50×";await ctx.refresh();
 assert.equal(nodes.rateStatus.textContent,player.speedStatus);
});
test("unstable timeupdate intervals are not enough evidence",()=>{
 const s=fixture();s.step(2,1);s.step(1,1);s.step(2,1);
 assert.match(s.status(),/检测/);s.step(2,2);assert.match(s.status(),/已生效/);
});
