const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const read = file => fs.readFileSync(path.join(__dirname, "../extension", file), "utf8");
function fixture(kinds = ["视频","视频","作业","讨论","视频","考试"]) {
  const settings = { enabled:true, autoNext:true, keepPlaying:true };
  const timers = new Map(), clicks = [];
  const location = { pathname:"/ai-workspace/lms-graph/1/video/1" };
  class Video {
    isConnected=true; playbackRate=1; currentTime=0; duration=10; paused=true; readyState=4; calls=0; muted=false;
    async play() {
      this.calls++;
      if (this.reject) throw {name:"NotAllowedError"};
      this.paused=false;
    }
  }
  const state = { index:0, v:new Video(), location, settings, clicks, onLine:true };
  const label = textContent => ({textContent});
  const rows = kinds.map((kind,i) => {
    const link = {textContent:"V"+i, click:()=>clicks.push(i), checkVisibility:()=>true};
    return { classList:{contains:()=>i===state.index}, closest:()=>null,
      querySelector:s=>s===".leaf-item-title"?link:s===".leaf-item-tag"?label(kind):state.lock===i };
  });
  const list = {querySelectorAll:()=>rows, querySelector:s=>s.includes(":not")?state.fold:true};
  const menu = {querySelector:()=>null,querySelectorAll:()=>[list]};
  const root = {querySelectorAll:()=>[menu],querySelector:s=>s.includes("primary")?label("课程"):
    {querySelector:q=>label(q.includes("title")?"V"+state.index:"视频")}};
  const document = {querySelector:()=>state.modal, querySelectorAll:s=>
    s.includes("xt_video")?(state.ambiguous?[state.v,{}]:[state.v]):s.includes("mode-chapter")?[root]:[]};
  const ctx = vm.createContext({location,navigator:state,document,HTMLVideoElement:Video,settings,
    MutationObserver:class{constructor(f){state.check=f}observe(){}disconnect(){}},
    setTimeout:(fn,ms)=>{timers.set(ms,fn);return ms}, clearTimeout:k=>timers.delete(k),
    console:{info(){}}, performance});
  for (const file of ["playback-rate","video-manager","course-navigator","auto-play-next"])
    vm.runInContext(read("content/"+file+".js"),ctx);
  const manager=ctx.createVideoManager(),api=ctx.createAutoNext(manager,settings);
  const event = type=>{manager.rate.media(state.v,type);api.media({type,target:state.v,isTrusted:true});};
  const run = (ms=350)=>{const f=timers.get(ms);timers.delete(ms);f?.()};
  function play(){
    Object.assign(state.v,{currentTime:7,paused:false,ended:false});
    event("playing");state.v.currentTime=9;event("timeupdate");
  }
  function end(){
    Object.assign(state.v,{currentTime:10,ended:true,paused:true});
    event("pause");event("ended");
  }
  function move(i,props={}){
    state.index=i;
    location.pathname="/ai-workspace/lms-graph/1/video/"+(i+1);
    state.v=Object.assign(new Video(),props);
    state.check?.();
  }
  return Object.assign(state,{manager,api,event,run,play,end,move,advance(){play();end();run()}});
}
const tick = ()=>new Promise(resolve=>setImmediate(resolve));
test("1/2/3/4/5/11/12/14 两次交接、跨章非视频、末尾停止、去重、替换和静音",async()=>{
  const s=fixture();
  s.play();s.end();s.event("ended");s.run();
  assert.deepEqual(s.clicks,[1]);
  s.move(1,{readyState:1});assert.equal(s.v.calls,0);
  s.v.readyState=4;s.event("canplay");s.event("canplay");await tick();
  assert.equal(s.v.calls,1);assert.ok(s.v.muted);assert.equal(s.v.playbackRate,2);
  s.advance();s.move(4);await tick();s.event("playing");assert.equal(s.v.calls,1);assert.equal(s.v.playbackRate,2);
  s.advance();assert.deepEqual(s.clicks,[1,4]);
  assert.match(s.api.snapshot().status,/最后/);
});
test("6/7 关闭取消待切换，重开后处理新播放",()=>{
  const s=fixture();s.play();s.end();s.settings.autoNext=false;s.api.reset();s.run();
  s.advance();assert.deepEqual(s.clicks,[]);
  s.settings.autoNext=true;s.move(1);s.advance();assert.deepEqual(s.clicks,[4]);
});
test("8 暂停、直接跳到末尾、恢复片尾、多个课程播放器均不跳",()=>{
  for(const op of ["pause","seeking","seeked","restore","multiple"]){
    const s=fixture();if(op==="multiple")s.ambiguous=true;
    if(op!=="restore")s.play();
    if(op==="pause")s.v.paused=true;
    s.event(op);s.end();s.run();assert.deepEqual(s.clicks,[]);
  }
});
test("9 手动换课和切换到错误视频取消任务",()=>{
  const s=fixture();s.play();s.end();s.move(4);s.run();
  assert.equal(s.api.snapshot().current,"V4");assert.deepEqual(s.clicks,[]);
  for(const other of [true,false]){
    const t=fixture();t.advance();
    if(other){t.location.pathname="/ai-workspace/lms-graph/2/video/2";t.check()}
    t.move(4);assert.equal(t.v.calls,0);
  }
});
test("10 离线、加载超时、媒体错误不重试",()=>{
  const s=fixture();s.onLine=false;s.advance();assert.deepEqual(s.clicks,[]);
  for(const error of [true,false]){
    const t=fixture();t.advance();t.move(1,{readyState:0,error});t.run(45000);
    t.v.readyState=4;t.event("canplay");assert.equal(t.v.calls,0);assert.deepEqual(t.clicks,[1]);
  }
});
test("完成视频回到开头后调用一次，浏览器拒绝后提示",async()=>{
  const s=fixture();s.advance();s.move(1,{ended:true,currentTime:10,reject:true});
  assert.equal(s.v.calls,0);s.v.ended=false;s.v.currentTime=0;s.event("seeked");await tick();
  s.event("canplay");assert.equal(s.v.calls,1);assert.match(s.api.snapshot().status,/手动/);
});
test("单视频、锁、弹窗、折叠、未知条目安全停止",()=>{
  for(const s of [fixture(["视频"]),fixture(["视频","未知","视频"]),...["lock","modal","fold"].map(k=>Object.assign(fixture(),{[k]:1}))]){
    s.advance();assert.deepEqual(s.clicks,[]);
  }
});
test("13 连播沿用现有切屏设置和脚本，开关相互独立",async()=>{
  const manifest=JSON.parse(read("manifest.json"));
  assert.equal(manifest.version,"0.5.7");
  assert.ok(manifest.content_scripts.some(s=>s.world==="MAIN" && s.js.includes("content/pause-diagnostics.js")));
  for(const keepPlaying of [false,true]){
    const s=fixture();s.settings.keepPlaying=keepPlaying;
    s.advance();s.move(1);await tick();
    assert.equal(s.v.paused,false);assert.equal(s.settings.keepPlaying,keepPlaying);
  }
});
test("待切换时主动取消、重新加载和处理中途出现弹窗",()=>{
  for(const action of ["cancel","reset","modal"]){
    const s=fixture();s.play();s.end();
    if(action==="modal")s.modal=true;else s.api[action]();
    s.run();assert.deepEqual(s.clicks,[]);
  }
});
test("目标未加载期间关闭，不因延迟事件启动",()=>{
  const s=fixture();s.advance();s.move(1,{readyState:0});
  s.settings.autoNext=false;s.api.reset();s.v.readyState=4;s.event("canplay");
  assert.equal(s.v.calls,0);
});
test("open once after mute and speed, independent of next",async()=>{
 const s=fixture();s.settings.autoStart=true;s.settings.autoNext=false;
 s.event("canplay");s.api.onOpen();assert.equal(s.v.calls,0);
 s.run(650);await tick();assert.equal(s.v.calls,1);assert.equal(s.v.playbackRate,2);assert.ok(s.v.muted);
 s.v.paused=true;s.event("pause");s.event("canplay");s.api.onOpen();s.run(650);
 assert.equal(s.v.calls,1);assert.match(s.api.snapshot().status,/启动后暂停/);
 s.move(1);s.event("canplay");s.run(650);assert.equal(s.v.calls,1);
});
test("manual pause, popup, offline, setting and navigation invalidate startup",()=>{
 for(const reason of ["manual","modal","offline","disabled","replaced","ambiguous"]){
   const s=fixture();s.settings.autoStart=true;s.event("canplay");const old=s.v;
   if(reason==="manual")s.api.userAction();
   if(reason==="modal")s.modal=true;
   if(reason==="offline")s.onLine=false;
   if(reason==="disabled")s.settings.autoStart=false;
   if(reason==="replaced")s.move(1);
   if(reason==="ambiguous")s.ambiguous=true;
   s.run(650);assert.equal(old.calls,0);assert.equal(s.v.calls,0);
 }
});
test("no duplicate or retry when browser refuses automatic start or handoff",async()=>{
 for(const next of [false,true]){
   const s=fixture();s.settings.autoStart=true;
   if(next){s.advance();s.move(1,{reject:true});}else{s.v.reject=true;}
   s.event("canplay");s.run(650);await tick();s.api.onOpen();s.run(650);
   assert.equal(s.v.calls,1);assert.match(s.api.snapshot().status,/浏览器限制/);
 }
});
test("startup restores site-reset mute only before play, never after manual input",()=>{
 for(const manual of [true,false]){
  const s=fixture();s.settings.autoStart=true;s.manager.init(s.v);s.v.muted=false;
  if(manual)s.manager.input();
  s.event("canplay");s.run(650);assert.equal(s.v.muted,!manual);
 }
});
test("course mute control runs once before start, no extra click during playback",()=>{
 const s=fixture();s.settings.autoStart=true;s.manager.init(s.v);
 let clicks=0;s.v.volume=1;s.v.muted=false;
 s.v.closest=()=>({querySelector:sel=>sel.includes("xt-volumebutton")?{click(){clicks++;s.v.muted=true}}:null});
 s.event("canplay");s.run(650);s.event("playing");s.api.onOpen();
 assert.equal(clicks,1);assert.equal(s.v.calls,1);assert.ok(s.v.muted);
});
test("已完成视频首次恢复片尾或回零只启动一次，用户操作优先",()=>{
 for(const mode of ["tail","zero","manual","normal"]){
  const s=fixture();s.settings.autoStart=true;
  s.v.currentTime=10;s.event("loadedmetadata");s.event("canplay");
  if(mode==="manual")s.api.userAction();
  if(mode==="normal"){s.play();s.v.paused=true;s.event("pause");}
  else if(mode==="zero"){
   s.event("play");s.v.currentTime=0;s.event("playing");s.event("pause");s.event("ended");s.event("seeked");s.event("canplay");
  }else{s.v.ended=true;s.event("ended");}
  s.run(650);s.run();assert.deepEqual(s.clicks,[]);
  assert.equal(s.v.calls,["manual","normal"].includes(mode)?0:1);
  s.event("pause");s.run(650);assert.ok(s.v.calls<=1);
 }
});
test("交接到历史片尾时不会立即跳过",()=>{
 const s=fixture();s.settings.autoStart=true;s.advance();s.move(1,{currentTime:10,ended:true});
 s.event("loadedmetadata");s.event("ended");s.run(650);
 assert.equal(s.v.calls,1);assert.deepEqual(s.clicks,[1]);
});
