const http=require("node:http");
const auth=require("./auth/session"),register=require("./auth/callback"),ai=require("./ai/client");
const deepseek=require("./ai/deepseek");
let origin;
const stats={requests:0,completed:0,failed:0};
const jobs=new Set();
let state="",busy=false;
function allowed(req){
 return !!origin&&req.headers.host==="127.0.0.1:18763"&&req.headers.origin===origin&&
   req.headers["x-auto-play"]==="5"&&req.method==="POST"&&req.headers["content-type"]==="application/json";
}
async function handle(req,res){
 if(!allowed(req)){res.writeHead(403);return res.end();}
 res.setHeader("Content-Type","application/x-ndjson");
 res.setHeader("Cache-Control","no-store");
 const abort=new AbortController();
 res.on("close",()=>abort.abort());
 const send=obj=>{if(!res.destroyed)res.write(JSON.stringify(obj)+"\n");};
 const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(120000)]);
 let running=false;
 try{
  let raw="";
  req.setEncoding("utf8");
  for await(const chunk of req){raw+=chunk;if(raw.length>12582912)throw Error("SIZE");}
  const a=auth.active();
  if (req.url==="/deepseek-status"){
    send(deepseek.keyStatus());
  }else if(req.url==="/deepseek-key"){
    if (raw.length>1024)throw Error("SIZE");
    if (jobs.size||busy)throw Error("BUSY");
    const {action,key}=JSON.parse(raw);
    send(deepseek.changeKey(action,key));
  }else if(req.url==="/status"){
    const model=a?await ai.model(signal).catch(()=>""):"";
    send({connected:!!a,email:a?.email,model,state,stats});
  }else if(req.url==="/solve"||req.url==="/deepseek-solve"){
    const ds=req.url==="/deepseek-solve";
    if (busy)throw Error("BUSY");
    if (!ds&&!a)throw Error("AUTH");
    if(jobs.size>=3)throw Error("BUSY");
    jobs.add(abort);running=true;stats.requests++;
    const result=await (ds?deepseek:ai).solve(JSON.parse(raw),send,signal);
    stats.completed++;send(result);
  }else if(req.url==="/login"||req.url==="/switch"){
    if(busy||jobs.size)throw Error("BUSY");
    busy=true;state="PENDING";
    try{
      const url=await register(auth.data,req.url==="/switch"?null:a||auth.data.accounts.at(-1),
        value=>{busy=false;state=value;});
      send({url});
    }catch(e){busy=false;state="AUTH_FAILED";throw e;}
  }else if(req.url==="/logout"){
    if (busy)throw Error("BUSY");
    busy=true;
    try{
      for(const job of jobs)job.abort();
      state=await auth.logout()?"SIGNED_OUT":"LOCAL_ONLY";
      send({state});
    }finally{busy=false;}
  }else throw Error("INVALID");
 }catch(e){
  if(running)stats.failed++;
  const code=/^[A-Z_0-9]{2,32}$/.test(e.message)?e.message:"NETWORK";
  if(code==="AUTH")state="AUTH_FAILED";
  send({error:code});
 }finally{jobs.delete(abort);res.end();}
}
async function start(reset){
 origin=await require("./binding").bind(reset);
 const server=http.createServer(handle);
 server.on("error",err=>{console.error(err.code==="EADDRINUSE"?"端口 18763 已占用，请先关闭旧服务":err.code);process.exitCode=1;});
 server.listen(18763,"127.0.0.1",()=>console.log("Auto_Play 127.0.0.1:18763",origin));
}
if (require.main===module)start(process.argv.includes("--bind")).catch(err=>{console.error(err.message);process.exitCode=1;});
module.exports={allowed,handle};

