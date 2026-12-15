const {randomBytes,createHash,createPublicKey,verify}=require("node:crypto");
const issuer="https://auth.openai.com",resource="https://api.openai.com/v1";
const scope="openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const random=()=>randomBytes(32).toString("base64url");
function begin(host,redirect_uri,account) {
  const nonce=random(),state=random(),verifier=random();
  const params=new URLSearchParams({client_id:account?.client||"dynamic_agent_client",
    ext_agent_host_id:host,redirect_uri,resource,scope,state,nonce,response_type:"code",
    code_challenge_method:"S256",code_challenge:createHash("sha256").update(verifier).digest("base64url")});
  if (!account)params.set("agent_name_hint","Auto_Play");
  return {nonce,state,verifier,redirect_uri,account,url:issuer+"/api/accounts/authorize?"+params};
}
async function request(endpoint,form) {
  const res=await fetch(issuer+endpoint,{redirect:"error",signal:AbortSignal.timeout(20000),
    ...(form?{method:"POST",body:new URLSearchParams(form)}:{})});
  if (!res.ok) throw Error("HTTP_"+res.status);
  return res.json();
}
function validate(token,client,nonce,keys) {
  const [h,p,s,...rest]=token.split(".");
  const decode=x=>JSON.parse(Buffer.from(x,"base64url"));
  const header=decode(h),key=keys.find(k=>k.kid===header.kid && k.kty==="RSA");
  if(rest.length||!key||header.alg!=="RS256"||!verify("RSA-SHA256",Buffer.from(h+"."+p),
    createPublicKey({key,format:"jwk"}),Buffer.from(s,"base64url"))) throw Error("SIGNATURE");
  const c=decode(p);
  if (c.iss!==issuer||![].concat(c.aud).includes(client)||(c.azp&&c.azp!==client)||
     !(c.exp>Date.now()/1000)||!c.sub||c.nonce!==nonce)throw Error("CLAIMS");
  return c;
}
function checkGrant(t) {
  const scopes=new Set((t.scope||"").split(" "));
  if (!scopes.has("chatgpt.tokens.use.direct")||!scopes.has("resource.invoke")||!t.access_token)
    throw Error("SCOPE_MISSING");
}
async function exchange(a,query) {
  if(query.get("state")!==a.state) throw Error("STATE");
  if(query.has("error"))throw Error(query.get("error")==="access_denied"?"DENIED":"OAUTH_ERROR");
  const client=query.get("client_id")||a.account?.client,code=query.get("code");
  if (!client||!code||client==="dynamic_agent_client"||(a.account&&client!==a.account.client))throw Error("CLIENT");
  const keys=await request("/.well-known/jwks.json");
  const t=await request("/api/accounts/oauth/token",{grant_type:"authorization_code",client_id:client,
    code,code_verifier:a.verifier,redirect_uri:a.redirect_uri,resource});
  const claims=validate(t.id_token,client,a.nonce,keys.keys);
  if (a.account&&claims.sub!==a.account.sub)throw Error("ACCOUNT");
  checkGrant(t);
  return {client,sub:claims.sub,email:claims.email_verified?claims.email:"",tokens:t,expires:Date.now()+1000*t.expires_in};
}
module.exports={begin,exchange,validate,checkGrant,resource,request};
