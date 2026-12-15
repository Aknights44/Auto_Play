const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const read = p => fs.readFileSync(path.join(__dirname, "../extension", p), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const script = (file, ctx) => vm.runInContext(read(file), ctx, { filename: file });

test("MV3 scope and popup resources", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["storage"]);
  assert.deepEqual(manifest.host_permissions, ["https://*.yuketang.cn/*","http://127.0.0.1/*"]);
  assert.deepEqual(manifest.content_scripts[0].matches, [manifest.host_permissions[0]]);
  const html = read(manifest.action.default_popup);
  for (const [, file] of html.matchAll(/(?:src|href)="([^"]+)"/g)) if(!["https://chatgpt.com/settings/usage","https://platform.deepseek.com/api_keys"].includes(file)) read("popup/" + file);
});

function worker() {
  let receive;
  const runtime = { getURL: s => "chrome-extension://test/" + s,
    onMessage: { addListener(f) { receive ??= f; } } };
  const chrome = { runtime, storage: { onChanged:{addListener(){}}, local: { get: async () => ({ enabled: true }) } },
    tabs: { onUpdated:{addListener(){}}, get: async () => ({ url: "https://ycityjs.yuketang.cn/course" }),
      connect: () => ({
        onMessage: { addListener(f) { f({top:true,count:0}); f({top:false,count:2}); } },
        onDisconnect: { addListener() {} }, disconnect() {}
      }) } };
  const ctx = vm.createContext({ chrome, URL, setTimeout: f => f() });
  script(manifest.background.service_worker, ctx);
  return { ctx, receive, runtime };
}

test("domain boundaries", () => {
  const { ctx } = worker();
  for (const host of ["yuketang.cn", "ycityjs.yuketang.cn", "x.y.yuketang.cn"])
    assert.ok(ctx.supported("https://" + host + "/x?a=1"));
  for (const url of ["http://yuketang.cn","https://notyuketang.cn",
    "https://yuketang.cn.example.org","https://yuketang.cn@example.org", undefined])
    assert.equal(ctx.supported(url), false);
});

test("worker restricts sender and counts reporting frames", async () => {
  const { receive, runtime } = worker();
  const msg = { type:"status", tabId:1 };
  assert.equal(receive(msg, { url:"https://yuketang.cn" }, assert.fail), undefined);
  const result = await new Promise(resolve =>
    receive(msg, {url:runtime.getURL("popup/index.html")}, resolve));
  assert.equal(result.count, 2);
  assert.equal(result.frames, 2);
  assert.ok(result.top);
});

test("real content scripts with simulated DOM, events, switch and port", async () => {
  const logs = [], videos = [];
  const doc = Object.assign(new EventTarget(), {
    querySelectorAll: tag => tag === "video" ? videos : [],
    hasFocus: () => false, visibilityState:"hidden", hidden:true
  });
  const win = new EventTarget();
  win.top = win;
  let change, connect, mutation;
  class Video { readyState=4; getBoundingClientRect(){return {width:640,height:360};} currentTime=3; paused=true; ended=false; }
  const ctx = vm.createContext({ document:doc, window:win, Event, CustomEvent, crypto, HTMLVideoElement:Video,
    MutationObserver:class { constructor(f){ mutation=f; } observe(){} disconnect(){mutation=null;} },
    AbortController, WeakMap, performance, setTimeout, clearTimeout,
    console:{ info:(tag,data)=>logs.push(JSON.parse(data)) },
    chrome:{ storage:{ local:{get:async d=>d},onChanged:{addListener:f=>change=f} },
      runtime:{onMessage:{addListener(){}},onConnect:{addListener:f=>connect=f}} } });
  for (const file of manifest.content_scripts[0].js) script(file,ctx);
  const tick = () => new Promise(r=>setImmediate(r));
  await tick();
  videos.push(new Video());
  mutation();
  await new Promise(r=>setTimeout(r,240));
  assert.equal(logs.at(-1).videos.length,1);
  let snapshot;
  connect({name:"snapshot",postMessage:m=>snapshot=m});
  await tick();
  assert.equal(snapshot.count,1);
  win.dispatchEvent(new Event("blur"));
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(logs.at(-1).hidden,true);
  change({enabled:{newValue:false}},"local");
  assert.equal(mutation,null);
  const before=logs.length;
  win.dispatchEvent(new Event("focus"));
  assert.equal(logs.length,before);
  change({enabled:{newValue:true}},"local");
  assert.equal(logs.length,before+1);
});

test("media filtering and per-video timeupdate sampling", () => {
  const listeners={}, logs=[];
  class Video { currentTime=10; }
  const doc={ addEventListener:(name,f)=>listeners[name]=f, hasFocus:()=>true,
    querySelectorAll:()=>[] };
  const ctx=vm.createContext({document:doc,window:{addEventListener(){}}, AbortController,
    performance,HTMLVideoElement:Video,MutationObserver:class {observe(){}},
    console:{info:(tag,s)=>logs.push(JSON.parse(s))} });
  script("content/monitor.js",ctx);
  ctx.startMonitor();
  const target=new Video();
  for(const type of ["play","timeupdate","timeupdate","pause","ended"])
    listeners[type]({type,target});
  listeners.play({type:"play",target:{}});
  assert.deepEqual(logs.map(x=>x.event),["inventory","play","timeupdate","pause","ended"]);
});

test("popup shows version, count and persists switch",async()=>{
  const nodes={}, stored={enabled:true};
  for(const [,id] of read(manifest.action.default_popup).matchAll(/id="([^"]+)"/g))
    nodes[id]={addEventListener(name,f){this[name]=f;}};
  const ctx=vm.createContext({document:{getElementById:id=>nodes[id]},setInterval(){},
    chrome:{runtime:{getManifest:()=>manifest,sendMessage:async()=>({
      ...stored,site:true,top:stored.enabled,count:1,frames:1})},
      tabs:{query:async()=>[{id:1}]},storage:{local:{set:async d=>Object.assign(stored,d)}}}});
  script("popup/popup.js",ctx);
  await new Promise(r=>setImmediate(r));
  assert.equal(nodes.version.textContent,"v"+manifest.version);
  assert.match(nodes.video.textContent,/已检测到/);
  nodes.enabled.checked=false;
  nodes.enabled.change();
  await new Promise(r=>setImmediate(r));
  assert.equal(stored.enabled,false);
  assert.equal(nodes.status.textContent,"已关闭");
});
