(() => {
 const base="http://127.0.0.1:18763";
 async function request(path,data,signal,send){
   const res=await fetch(base+path,{method:"POST",headers:{"Content-Type":"application/json","X-Auto-Play":"5"},
     body:JSON.stringify(data),signal,redirect:"error",credentials:"omit"});
   if (!res.ok)throw Error();
   let buf="";
   for await(const chunk of res.body.pipeThrough(new TextDecoderStream())){
     buf+=chunk;
     const lines=buf.split("\n");buf=lines.pop();
     for (const line of lines)if(line)send(JSON.parse(line));
   }
 }
 chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
   if(sender.url!==chrome.runtime.getURL("popup/index.html")||!["deepseek-status","status","login","switch","logout"].includes(msg.ai))return;
   request("/"+msg.ai,{},AbortSignal.timeout(45000),result=>{
     if(result.url){
       if (new URL(result.url).origin!=="https://auth.openai.com")return reply({error:"AUTH"});
       chrome.tabs.create({url:result.url});
       reply({state:"PENDING"});
     }else reply(result);
   }).catch(()=>reply({error:"OFFLINE"}));
   return true;
 });
 chrome.runtime.onConnect.addListener(port=>{
   if (port.name!=="answer"||port.sender?.frameId!==0||!supported(port.sender.url))return;
   const abort=new AbortController();
   port.onDisconnect.addListener(()=>abort.abort());
   const send=data=>{if(!abort.signal.aborted)port.postMessage(data);};
   let started=false;
   port.onMessage.addListener(async q=>{
     if (started)return;
     started=true;
     const pulse=setInterval(()=>send({pulse:true}),15000);
     try{
       const prefs=await chrome.storage.local.get({enabled:true,answerProvider:"gpt"});
       if (!prefs.enabled)return send({error:"DISABLED"});
       if(!["gpt","deepseek"].includes(prefs.answerProvider)||q.provider!==prefs.answerProvider)
         return send({error:"PROVIDER_CHANGED"});
       if(abort.signal.aborted)return;
       await request(q.provider==="deepseek"?"/deepseek-solve":"/solve",q.question,abort.signal,send);
     }catch{send({error:"OFFLINE"});}
     finally{clearInterval(pulse);port.disconnect();}
   });
 });
})();
