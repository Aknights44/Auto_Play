const { test } = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const main = readFileSync(path.join(__dirname,"../extension/content/pause-diagnostics.js"),"utf8");

function setup() {
  const callbacks = {}, timers = [];
  const video = { isConnected:true, readyState:4, paused:false, calls:0 };
  class Media { pause() { this.calls++; this.paused=true; } }
  Object.setPrototypeOf(video,Media.prototype);
  let channel;
  const document = {
    addEventListener(name, fn){callbacks[name]=fn;},
    dispatchEvent(e){ if(e.type==="auto-play:channel") channel=e.detail; },
    querySelectorAll(name) {return name==="video" ? [video] : []; }
  };
  const window = {}; window.top=window;
  const ctx=vm.createContext({window,document,video,crypto,CustomEvent,HTMLMediaElement:Media,
    setTimeout:fn=>timers.push(fn),location:{hostname:"ycityjs.yuketang.cn",
      pathname:"/ai-workspace/lms-graph/1/video/2"},console:{info(){}}});
  vm.runInContext(main,ctx);
  const toggle=detail=>callbacks[channel+":continue"]({detail});
  toggle(true);
  return {video,ctx,toggle,run({trusted=true,same=true,filename="67551.b211c691.js"}={}){
    const event={isTrusted:trusted};
    window.event=event;
    callbacks.visibilitychange(event);
    if(!same) window.event=null;
    const src="(class a { static checkAndPauseVideo(){video.pause()} }).checkAndPauseVideo()";
    vm.runInContext(src,ctx,{filename:"https://example.invalid/"+filename,
      columnOffset:11892-src.indexOf("pause()")});
    timers.forEach(fn=>fn());
    assert.equal(Object.hasOwn(video,"pause"),false);
  }};
}

test("known synchronous visibility call only, then manual pause still works",()=>{
  const f=setup(); f.run(); assert.equal(f.video.calls,0);
  f.video.pause();assert.equal(f.video.calls,1);
});
test("other callers, untrusted events and calls outside dispatch pass through",()=>{
  for(const opt of [{filename:"other.js"},{trusted:false},{same:false}]){
    const f=setup(); f.run(opt);assert.equal(f.video.calls,1);
  }
});
test("disabled, other route, modal and ambiguous players keep original pause",()=>{
  for(const change of [f=>f.toggle(false),f=>f.ctx.location.pathname="/exam",
    f=>f.ctx.document.querySelectorAll=()=>[{getClientRects:()=>[1]}],
    f=>f.ctx.document.querySelectorAll=s=>s==="video"?[f.video,f.video]:[]]){
    const f=setup();change(f);f.run();assert.equal(f.video.calls,1);
  }
});
