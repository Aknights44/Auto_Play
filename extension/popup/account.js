(() => {
 const el=id=>document.getElementById(id);
 const messages={PENDING:"等待浏览器授权",DENIED:"授权被拒绝",SCOPE_MISSING:"缺少计划权限",
 TIMEOUT:"授权超时",AUTH_FAILED:"需重新授权",LOCAL_ONLY:"已本地退出，请在 ChatGPT 设置确认撤销",BUSY:"请等待当前任务结束"};
 let saving=false, local=false, environment=false;
 const field=el("dsKey"),feedback=el("dsFeedback");
 function controls(){
   field.disabled=saving||environment;
   el("dsSave").disabled=saving||environment||!field.value?.trim();
   el("dsClear").disabled=saving||!local;
 }
 function status(s){
   local=!!s.local;environment=!!s.environment;
   el("dsStatus").textContent=environment?"当前使用服务环境变量，优先于本机密钥":s.configured?"已配置密钥 · 尚未在线校验":"未配置 DeepSeek 密钥";
   controls();
 }
 field.oninput=()=>{feedback.textContent="";controls();};
 async function change(action){
   if(provider!=="deepseek"||saving)return;
   const key=field.value.trim();
   if (action==="clear"&&!confirm("清除已保存在此电脑的 DeepSeek 密钥？不会撤销平台密钥。"))return;
   if (action==="save"&&!/^[!-~]{10,512}$/.test(key)){
     feedback.textContent="密钥格式不正确，请检查后重试";return;
   }
   saving=true;revision++;busy=false;controls();picker.disabled=true;
   feedback.textContent="正在更新…";
   try{
     const res=await fetch("http://127.0.0.1:18763/deepseek-key",{
       method:"POST",headers:{"Content-Type":"application/json","X-Auto-Play":"5"},
       body:JSON.stringify(action==="save"?{action,key}:{action}),redirect:"error",
       signal:AbortSignal.timeout(15000),credentials:"omit",cache:"no-store"
     });
     const s=await res.json();
     if (!res.ok||typeof s.local!=="boolean"){
       feedback.textContent=s.error==="BUSY"?"请等待答题结束":s.error==="DPAPI"?"Windows 加密失败":"请检查密钥并重启新版服务";
       return;
     }
     field.value="";status(s);
     feedback.textContent=action==="clear"?"已清除本机密钥":"已加密保存，未发起模型请求";
   }catch{feedback.textContent="本机服务未响应，请启动 backend/server.js";}
   finally{saving=false;picker.disabled=false;controls();}
 }
 el("dsSave").onclick=()=>change("save");
 el("dsClear").onclick=()=>change("clear");
 let busy=false,provider,revision=0;
 async function refresh(ai="status"){
   if(saving||busy||!provider)return;
   const id=revision;
   const ds=provider==="deepseek";
   if(ds && ai!=="status")return;
   busy=true;
   try{
     const s=await chrome.runtime.sendMessage({ai:ds?"deepseek-status":ai});
     if(id!==revision)return;
     if (!s||s.error)throw Error(messages[s?.error]||"本地服务不可用，请启动 backend/server.js");
     if (ds){
       status(s);
       return;
     }
     el("account").textContent=messages[s.state]||(s.connected?
       "ChatGPT 已连接 · "+(s.email||"已验证账号")+" · "+(s.model||"Luna 暂不可用")+" · 本次服务请求 "+s.stats.requests+" 次":"ChatGPT 未连接");
     el("login").textContent=s.connected?"重新授权":"使用 ChatGPT 登录";
     el("logout").hidden=!s.connected;
   }catch(e){if(id===revision)el(ds?"dsStatus":"account").textContent=e.message;}
   finally{if(id===revision)busy=false;}
 }
 for (const action of ["login","logout","switch"])el(action).onclick=()=>refresh(action);
 const picker=el("answerProvider");
 function select(value){
   field.value="";feedback.textContent="";local=environment=false;controls();
   revision++;busy=false;provider=value==="deepseek"?"deepseek":"gpt";
   picker.value=provider;picker.disabled=false;
   el("gptTools").hidden=provider!=="gpt";
   el("dsTools").hidden=provider!=="deepseek";
   refresh();
 }
 picker.onchange=async()=>{
   picker.disabled=true;
   try{
     await chrome.storage.local.set({answerProvider:picker.value});
   }catch{picker.value=provider;}
   finally{picker.disabled=false;}
 };
 chrome.storage.onChanged.addListener((diff,area)=>{
   if(area==="local"&&diff.answerProvider)select(diff.answerProvider.newValue);
 });
 chrome.storage.local.get({answerProvider:"gpt"}).then(s=>{if(!provider)select(s.answerProvider);});
 setInterval(()=>refresh(),5000);
})();
