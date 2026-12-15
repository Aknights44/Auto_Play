const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = name => fs.readFileSync(path.join(__dirname, "../extension", name), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const tick = () => new Promise(resolve => setImmediate(resolve));

async function fixture({ iframe = false, mainFirst = false, mute = true } = {}) {
  let mutate, receive, change, connect;
  const videos = [], logs = [];
  const doc = Object.assign(new EventTarget(), {
    hidden:false, visibilityState:"visible", hasFocus:()=>true,
    querySelectorAll: tag => tag === "video" ? videos : [],
    pictureInPictureEnabled:true, pictureInPictureElement:null,
    async exitPictureInPicture(){this.pictureInPictureElement=null;}
  });
  const win = new EventTarget();
  win.top = iframe ? {} : win;
  class Media extends EventTarget {
    calls = 0;
    pause() { this.calls++; this.paused = true; return 42; }
  }
  class Video extends Media {
    isConnected = true; nodeType = 1; readyState = 4; videoWidth = 800;
    currentTime = 10; paused = false; muted = false; volume = 1;
    getBoundingClientRect(){return { width:this.videoWidth, height:450 };}
    async requestPictureInPicture(){doc.pictureInPictureElement=this;}
  }
  const runtime = { getURL:name=>"chrome-extension://test/"+name,
    onConnect:{addListener:f=>connect=f}, onMessage:{addListener:f=>receive=f} };
  const shared = {window:win, document:doc, HTMLVideoElement:Video, HTMLMediaElement:Media,
    Event, CustomEvent, crypto, performance, AbortController, clearTimeout,
    setTimeout:(f,ms)=>setTimeout(f,ms).unref(),
    console:{info:(_,s)=>logs.push(JSON.parse(s)),warn:assert.fail}};
  const main=vm.createContext({...shared});
  const isolated=vm.createContext({...shared,
    MutationObserver:class{ constructor(f){mutate=f;} observe(){} disconnect(){} },
    chrome:{runtime,storage:{local:{get:async d=>({...d,defaultMute:mute})},
      onChanged:{addListener:f=>change=f}}}});
  const scripts = manifest.content_scripts.slice();
  if(mainFirst) scripts.reverse();
  for(const group of scripts) for(const name of group.js)
    vm.runInContext(read(name), group.world==="MAIN"?main:isolated, {filename:name});
  await tick();
  const snapshot=()=>new Promise(resolve=>connect({name:"snapshot",postMessage:resolve}));
  const key=(await snapshot()).key;
  const send=msg=>new Promise(resolve=>receive({key,...msg},{url:runtime.getURL("popup/index.html")},resolve));
  const add=(readyState=4)=>{const v=new Video();v.readyState=readyState; videos.push(v);mutate([{addedNodes:[v]}]);return v;};
  return {add,doc,win,logs,snapshot,change,send,Media,videos,main};
}

test("dynamic replacement, mute once and user choice after reload",async()=>{
  const f=await fixture();
  const v=f.add();
  assert.equal(v.muted,true);
  v.muted=false; v.volume=.35;
  f.change({enabled:{newValue:false}},"local");
  f.change({enabled:{newValue:true}},"local");
  assert.equal((await f.snapshot()).player.muted,false);
  assert.equal(v.volume,.35);
  v.isConnected=false;
  assert.equal(f.add().muted,true);
  assert.equal((await f.snapshot()).count,1);
  assert.match(await f.send({type:"pip",id:1,exit:false}),/更换/);
});
test("iframe, obsolete mute preference ignored, multiple videos and buffering",async()=>{
  const f=await fixture({iframe:true,mute:false});
  const a=f.add(); a.paused=true;
  assert.equal(a.muted,true);
  f.change({defaultMute:{newValue:false}},"local");
  const b=f.add(); b.readyState=2;
  const report=await f.snapshot();
  assert.equal(report.top,false);
  assert.equal(report.player.id,2);
  assert.equal(report.player.playback,"缓冲中");
  assert.equal(b.muted,true);
  assert.equal(a.muted,true);
});
for(const mode of ["tab","window","minimize"]) test("simulated "+mode+" preserves caller and pause",async()=>{
  const f=await fixture({mainFirst:mode==="window"});
  const v=f.add(), original=f.Media.prototype.pause;
  assert.equal(await f.send({type:"trace",on:true}),"");
  f.win.dispatchEvent(new Event("blur"));
  if(mode!=="window"){
    f.doc.hidden=true;f.doc.visibilityState="hidden";
    f.doc.dispatchEvent(new Event("visibilitychange"));
  }
  f.main.video=v;
  assert.equal(vm.runInContext("function pauseHandler(){return video.pause()} pauseHandler()",f.main,
    {filename:"https://example.invalid/js/demo.js?token=PRIVATE"}),42);
  assert.equal(v.calls,1);
  const call=f.logs.at(-1);
  assert.equal(call.event,"pause-call");
  assert.equal(call.hidden,mode!=="window");
  assert.match(call.stack[0],/pauseHandler demo.js:1:/);
  assert.doesNotMatch(JSON.stringify(call),/PRIVATE|example.invalid/);
  if(mode==="tab") f.win.dispatchEvent(new Event("pagehide"));
  else if(mode==="window") f.change({enabled:{newValue:false}},"local");
  else await f.send({type:"trace",on:false});
  assert.equal(f.Media.prototype.pause,original);
});
test("PiP enter, selected video, exit and native denial",async()=>{
  const f=await fixture(), v=f.add();
  const pip=exit=>f.send({type:"pip",exit,id:1});
  assert.equal(await pip(false),"");
  f.add();
  assert.equal((await f.snapshot()).player.pip,true);
  assert.equal(await pip(true),"");
  assert.equal((await f.snapshot()).player.pip,false);
  v.requestPictureInPicture=async()=>{throw {name:"NotAllowedError"};};
  assert.match(await pip(false),/点击/);
  v.disablePictureInPicture=true;
  assert.match(await pip(false),/禁用/);
});
test("network failure and absent video data",async()=>{
  const f=await fixture(),v=f.add();
  v.readyState=0;
  assert.match((await f.snapshot()).player.reason,/等待/);
  v.error={code:2};
  assert.equal((await f.snapshot()).player.playback,"媒体错误 2");
});

test("no repeated writes on same-node reload or after volume control",async()=>{
  const f=await fixture();
  const v=f.add(0);
  assert.equal(v.muted,true);
  assert.equal(await f.send({type:"mute",id:1,muted:false}),"");
  v.readyState=4; v.volume=.42;
  v.dispatchEvent(new Event("volumechange"));
  v.dispatchEvent(new Event("play"));
  v.dispatchEvent(new Event("canplay"));
  assert.equal((await f.snapshot()).player.muted,false);
  assert.equal(v.volume,.42);
});

test("popup targets selected frame directly and displays native errors",async()=>{
  const nodes={}, messages=[];
  for(const [,id] of read(manifest.action.default_popup).matchAll(/id="([^"]+)"/g))
    nodes[id]={addEventListener(name,f){this[name]=f;}};
  const report={enabled:true,defaultMute:true,site:true,top:true,frames:2,count:2,
    selected:{key:"child",top:false,calls:[],player:{id:3,muted:true,playback:"已暂停",pip:false,reason:""}}};
  const ctx=vm.createContext({document:{getElementById:id=>nodes[id]},setInterval(){},
    chrome:{runtime:{getManifest:()=>manifest,sendMessage:async()=>report},
      tabs:{query:async()=>[{id:1}],sendMessage:async(id,msg)=>{
        messages.push(msg);return "页面权限策略禁止画中画";
      }},storage:{local:{set:async()=>{}}}}});
  vm.runInContext(read("popup/popup.js"),ctx);
  await tick();
  assert.match(nodes.video.textContent,/iframe/);
  assert.equal(nodes.volume.textContent,"静音");
  await nodes.pip.click();
  assert.equal(messages[0].key,"child");
  assert.equal(messages[0].id,3);
  assert.match(nodes.notice.textContent,/策略/);
});

test("automatic reset vs trusted input and explicit release",()=>{
  const actions=[];
  class Video { muted=false; isConnected=true; volume=.8; }
  const ctx=vm.createContext({HTMLVideoElement:Video,performance,chrome:{runtime:{
    sendMessage:async m=>actions.push(m.mute)}}});
  vm.runInContext(read("content/video-manager.js"),ctx);
  const manager=ctx.createVideoManager(), v=new Video();
  manager.init(v);
  v.muted=false;
  manager.volumeChanged(v);
  manager.volumeChanged(v);
  assert.deepEqual(actions,[true]);
  manager.release();
  const user=new Video();
  manager.init(user);
  manager.input();
  user.muted=false;
  manager.volumeChanged(user);
  assert.deepEqual(actions,[true,false]);
});
test("tab audio respects other owners and domain changes",async()=>{
  const tab={url:"https://ycityjs.yuketang.cn/",mutedInfo:{muted:true,extensionId:"other"}};
  const writes=[],hook={addListener(){}};
  const ctx=vm.createContext({URL,chrome:{
    tabs:{get:async()=>tab,onUpdated:hook,update:async(id,state)=>{
      writes.push(state.muted); tab.mutedInfo={...state,extensionId:"ours"};
    }}, storage:{local:{get:async d=>d},onChanged:hook},runtime:{id:"ours",onMessage:hook}
  }});
  vm.runInContext(read("background/worker.js"),ctx);
  await ctx.audio(5,true);
  await ctx.audio(5,false);
  assert.deepEqual(writes,[]);
  tab.mutedInfo.muted=false;
  await ctx.audio(5,true);
  await ctx.audio(5,false);
  tab.url="https://example.org";
  await ctx.audio(5,true);
  assert.deepEqual(writes,[true,false]);
});
test("popup has three main settings and collapsed AI and playback tools",()=>{
 const html=read(manifest.action.default_popup);
 assert.deepEqual([...html.split("<details")[0].matchAll(/<(?:input|select).*?id="([^"]+)"/g)].map(m=>m[1]),["enabled","panelOpen","preferredRate"]);
 assert.doesNotMatch(html,/<details open|id="(?:defaultMute|autoNext|keepPlaying|autoStart|doubleSpeed)"/);
 for(const id of ["answerProvider","dsKey","pip","actualRate","rateStatus","trace"])assert.ok(html.includes('id="'+id+'"'));
});
