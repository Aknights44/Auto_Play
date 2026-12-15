const vault=require("./vault"), oauth=require("./oauth");
const data=vault.load();
const active=()=>data.accounts.find(a=>a.client===data.current&&a.tokens);
let refreshing;
async function token(){
 const a=active();
 if (!a)throw Error("AUTH");
 if(a.expires>Date.now()+60000)return a.tokens.access_token;
 if (!refreshing) refreshing=(async()=>{
   const t=await oauth.request("/api/accounts/oauth/token",{grant_type:"refresh_token",client_id:a.client,
    refresh_token:a.tokens.refresh_token,resource:oauth.resource});
   if(!t.scope)t.scope=a.tokens.scope;
   oauth.checkGrant(t);
   if(a!==active()||!t.refresh_token)throw Error("AUTH");
   a.tokens=t;a.expires=Date.now()+1000*t.expires_in;
   vault.save(data);return t.access_token;
 })().catch(()=>{throw Error("AUTH")}).finally(()=>refreshing=null);
 return refreshing;
}
async function logout(){
 await refreshing?.catch(()=>{});
 const a=active();if(!a)return true;
 delete data.current;
 let ok=false;
 try{
   const url=new URL((await oauth.request("/.well-known/openid-configuration")).revocation_endpoint);
   if (url.origin!== "https://auth.openai.com")throw Error();
   for (let i=0;i<2&&!ok;i++){
    if(i)await new Promise(r=>setTimeout(r,900));
    ok=await fetch(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(7000),
     body:new URLSearchParams({token:a.tokens.refresh_token,token_type_hint:"refresh_token",client_id:a.client})})
     .then(r=>r.status===200,()=>false);
   }
 }catch{}
 delete a.tokens;delete a.email;vault.save(data);return ok;
}
module.exports={data,active,token,logout};
