const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const oauth=require("../backend/auth/oauth");
const callback="http://127.0.0.1:45000/auth/callback";
test("fresh state nonce PKCE and stable host",()=>{
  const a=oauth.begin("urn:uuid:12345678-1234-4234-8234-123456789abc",callback),b=oauth.begin("urn:uuid:12345678-1234-4234-8234-123456789abc",callback,{client:"id"});
  const query=new URL(a.url).searchParams;
  assert.match(query.get("ext_agent_host_id"),/^urn:uuid:/);
  assert.notEqual(a.state,b.state);assert.notEqual(a.nonce,b.nonce);
  assert.equal(query.get("code_challenge"),crypto.createHash("sha256").update(a.verifier).digest("base64url"));
  assert.equal(query.get("agent_name_hint"),"Auto_Play");
  assert.equal(new URL(b.url).searchParams.has("agent_name_hint"),false);
});
test("bad state, denial, client mismatch stop before exchange",async()=>{
  const a=oauth.begin("urn:uuid:12345678-1234-4234-8234-123456789abc",callback,{client:"id"});
  await assert.rejects(oauth.exchange(a,new URLSearchParams()),/STATE/);
  await assert.rejects(oauth.exchange(a,new URLSearchParams({state:a.state,error:"access_denied"})),/DENIED/);
  await assert.rejects(oauth.exchange(a,new URLSearchParams({state:a.state,client_id:"wrong",code:"x"})),/CLIENT/);
  assert.throws(()=>oauth.checkGrant({scope:"openid",access_token:"test"}),/SCOPE/);
});
test("signed ID token checks audience nonce expiration issuer and signature",()=>{
  const {publicKey,privateKey}=crypto.generateKeyPairSync("rsa",{modulusLength:2048});
  const keys=[{...publicKey.export({format:"jwk"}),kid:"key"}];
  const enc=v=>Buffer.from(JSON.stringify(v)).toString("base64url");
  function token(changes){
    const body=enc({alg:"RS256",kid:"key"})+"."+enc({iss:"https://auth.openai.com",sub:"test",nonce:"n",exp:Date.now()/1000+90,aud:"id",...changes});
    return body+"."+crypto.sign("RSA-SHA256",Buffer.from(body),privateKey).toString("base64url");
  }
  const validate=t=>oauth.validate(t,"id","n",keys);
  assert.equal(validate(token()).sub,"test");
  for(const invalid of [{nonce:"bad"},{exp:0},{iss:"bad"},{aud:"bad"}])assert.throws(()=>validate(token(invalid)));
  assert.throws(()=>validate(token()+"bad"));
});
