const http=require("node:http");
const vault=require("./vault");
const oauth=require("./oauth");
function registration(data,account,onResult) {
  let attempt,done=false;
  const server=http.createServer(async(req,res)=>{
    res.setHeader("Content-Type","text/plain; charset=utf-8");
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Referrer-Policy","no-referrer");
    if (!attempt||req.headers.host!==new URL(attempt.redirect_uri).host||req.method!=="GET"){
      res.writeHead(403);return res.end("Forbidden");
    }
    const u=new URL(req.url,"http://127.0.0.1");
    if (done||u.pathname!=="/auth/callback"||u.searchParams.get("state")!==attempt.state){
      res.writeHead(400);return res.end("无效回调");
    }
    done=true;clearTimeout(timer);
    try {
      const a=await oauth.exchange(attempt,u.searchParams);
      data.accounts=data.accounts.filter(x=>x.client!==a.client);
      data.accounts.push(a);data.current=a.client;
      vault.save(data);
      res.end("Auto_Play 已验证 ChatGPT 计划权限。可以关闭此页。");
      onResult("AUTHORIZED");
    } catch(e) {
      const status=/^(DENIED|STATE|SCOPE_MISSING|CLIENT|CLAIMS|ACCOUNT|SIGNATURE|OAUTH_ERROR|DPAPI|HTTP_\d+)$/.test(e.message)?e.message:"AUTH_FAILED";
      res.end("Auto_Play 授权未完成 "+status);
      onResult(status);
    } finally {server.close();}
  });
  const timer=setTimeout(()=>{done=true;server.close();onResult("TIMEOUT");},600000);
  return new Promise((resolve,reject)=>{
    server.once("error",e=>{clearTimeout(timer);reject(e);});
    server.listen(0,"127.0.0.1",()=>{
      attempt=oauth.begin(data.host,"http://127.0.0.1:"+server.address().port+"/auth/callback",account);
      resolve(attempt.url);
    });
  });
}
module.exports=registration;
if (require.main===module){
  const data=vault.load();
  registration(data,data.accounts.find(a=>a.client===data.current),async status=>{
    console.log(status);
    if (status!=="AUTHORIZED")return;
    try {
      const r=await fetch(oauth.resource+"/models",{headers:{Authorization:"Bearer "+data.accounts.at(-1).tokens.access_token},redirect:"error",signal:AbortSignal.timeout(20000)});
      console.log("CATALOG",r.status);
      if(r.ok) console.log((await r.json()).models.filter(m=>m.visibility==="list").map(m=>[m.slug,m.input_modalities]));
    } catch {console.log("CATALOG_FAILED");}
  }).then(url=>{
    require("node:child_process").spawn("C:/Program Files/Google/Chrome/Application/chrome.exe",[url],{windowsHide:true,stdio:"ignore"}).unref();
    console.log("BROWSER_OPENED");
  });
}
