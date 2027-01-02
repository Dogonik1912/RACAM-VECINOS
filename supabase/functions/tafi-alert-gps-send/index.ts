import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const URL=Deno.env.get("SUPABASE_URL")||"", SERVICE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const PRIVATE_RAW=Deno.env.get("TAFI_ALERT_GPS_PRIVATE_JWK")||"";
const KID="tafi-es256-20261231-01", ISS="tafi-del-valle", AUD="racam-argentina-alert-gps-ingest";
const ACCESS=URL+"/functions/v1/access", NATIONAL="https://rmttldhnccirmvxgbmzw.supabase.co/functions/v1/national-alert-bridge";
const ORIGINS=new Set(["https://localhost","https://racam-vecinos.vercel.app","https://racam-vecinos-elgallegodogonik5-4647.vercel.app"]);
const allowed=(o:string|null)=>!!o&&(ORIGINS.has(o)||/^https:\/\/racam-vecinos-[a-z0-9-]+-elgallegodogonik5-4647\.vercel\.app$/.test(o));
const cors=(o:string|null)=>({"access-control-allow-origin":o===null?"*":allowed(o)?o:"null","access-control-allow-headers":"authorization, content-type, apikey","access-control-allow-methods":"POST, OPTIONS","vary":"Origin"});
const reply=(status:number,body:unknown,o:string|null)=>new Response(JSON.stringify(body),{status,headers:{...cors(o),"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
function sanitizeWebpMetadata(input:Uint8Array):Uint8Array{
  const ascii=(start:number)=>String.fromCharCode(...input.subarray(start,start+4));
  if(input.length<20||ascii(0)!=="RIFF"||ascii(8)!=="WEBP")throw new Error("invalid_webp");
  const chunks:{type:string;data:Uint8Array}[]=[];
  let offset=12,hasImage=false;
  while(offset+8<=input.length){
    const type=ascii(offset),size=new DataView(input.buffer,input.byteOffset+offset+4,4).getUint32(0,true);
    const start=offset+8,end=start+size;
    if(end>input.length)throw new Error("invalid_webp");
    const data=input.slice(start,end);
    if(type==="VP8 "||type==="VP8L"||type==="VP8X")hasImage=true;
    if(type==="VP8X"){
      if(data.length<10)throw new Error("invalid_webp");
      data[0]&=~0x0c; // clear EXIF and XMP metadata-present flags
    }
    if(type!=="EXIF"&&type!=="XMP ")chunks.push({type,data});
    offset=end+(size&1);
  }
  if(offset!==input.length||!hasImage)throw new Error("invalid_webp");
  const length=12+chunks.reduce((n,c)=>n+8+c.data.length+(c.data.length&1),0);
  const output=new Uint8Array(length),view=new DataView(output.buffer);
  output.set([82,73,70,70],0);view.setUint32(4,length-8,true);output.set([87,69,66,80],8);
  let at=12;
  for(const chunk of chunks){
    for(let i=0;i<4;i++)output[at+i]=chunk.type.charCodeAt(i);
    view.setUint32(at+4,chunk.data.length,true);output.set(chunk.data,at+8);
    at+=8+chunk.data.length;
    if(chunk.data.length&1)output[at++]=0;
  }
  return output;
}
function b64u(b:Uint8Array){let x="";for(let i=0;i<b.length;i+=0x8000)x+=String.fromCharCode(...b.subarray(i,i+0x8000));return btoa(x).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
function decodeB64(s:string){const b=atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4));return Uint8Array.from(b,c=>c.charCodeAt(0));}
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin");
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors(origin)});
 if(req.method!=="POST")return reply(405,{code:"method_not_allowed"},origin);
 const auth=req.headers.get("authorization")||"";
 if(!auth.startsWith("Bearer ")||auth.length>8192)return reply(401,{code:"login_required"},origin);
 if(origin!==null&&!allowed(origin))return reply(403,{code:"origin_not_allowed"},origin);
 if(!URL||!SERVICE||!PRIVATE_RAW)return reply(503,{code:"sender_not_configured"},origin);
 try{
  const userRes=await fetch(URL+"/auth/v1/user",{headers:{apikey:SERVICE,Authorization:auth}});
  if(!userRes.ok)return reply(401,{code:"invalid_session"},origin);
  const user=await userRes.json(); if(typeof user?.id!=="string")return reply(401,{code:"invalid_session"},origin);
  const accessRes=await fetch(ACCESS,{method:"POST",headers:{apikey:SERVICE,Authorization:auth,"content-type":"application/json"},body:JSON.stringify({action:"check"})});
  if(!accessRes.ok)return reply(503,{code:"membership_check_unavailable"},origin);
  const membership=await accessRes.json();
  if(membership?.approved!==true||!["neighbor","admin"].includes(membership?.type))return reply(403,{code:"approved_neighbor_required"},origin);
  const form=await req.formData();
  const category_code=String(form.get("category_code")||"");
  const description=String(form.get("description")||"");
  const latitude=Number(form.get("latitude")), longitude=Number(form.get("longitude"));
  if(!/^[a-z0-9_-]{1,64}$/i.test(category_code)||description.trim().length<5||description.length>2000||
     !Number.isFinite(latitude)||latitude < -90||latitude>90||!Number.isFinite(longitude)||longitude < -180||longitude>180)
    return reply(400,{code:"invalid_report"},origin);
  const photos:File[]=[];
  for(let i=0;i<3;i++){const f=form.get("photo"+i);if(f instanceof File&&f.size>0)photos.push(f);}
  const attachments:any[]=[];
  const photoBytes:Uint8Array[]=[];
  for(const file of photos){
    // The browser re-encodes photos to WebP; strip any EXIF/XMP chunks again
    // server-side because client-side sanitation alone is not a trust boundary.
    if(file.type!=="image/webp"||file.size>2*1024*1024)return reply(400,{code:"invalid_attachment"},origin);
    const original=new Uint8Array(await file.arrayBuffer());
    const bytes=sanitizeWebpMetadata(original);
    const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
    attachments.push({sha256:b64u(digest),content_type:"image/webp",size:bytes.length});
    photoBytes.push(bytes);
  }
  let jwk:any;try{jwk=JSON.parse(PRIVATE_RAW);}catch{return reply(503,{code:"sender_not_configured"},origin);}
  if(jwk?.kty!=="EC"||jwk?.crv!=="P-256"||typeof jwk.d!=="string"||typeof jwk.x!=="string"||typeof jwk.y!=="string")return reply(503,{code:"sender_not_configured"},origin);
  const key=await crypto.subtle.importKey("jwk",jwk,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const payload={schema_version:"1.1.0",incident_id:crypto.randomUUID(),created_at:new Date().toISOString(),category_code,description,reporter_id:user.id,location:{latitude,longitude},territory_hint:{postal_code:"4137"},attachments};
  const raw=new TextEncoder().encode(JSON.stringify(payload)),digest=new Uint8Array(await crypto.subtle.digest("SHA-256",raw));
  const now=Math.floor(Date.now()/1000),jti=crypto.randomUUID().replaceAll("-","_");
  const header={alg:"ES256",kid:KID,typ:"JWT"};
  const claims={iss:ISS,aud:AUD,iat:now,exp:now+90,jti,purpose:"alert-gps-report",schema_version:"1.1.0",payload_sha256:b64u(digest)};
  const enc=(v:unknown)=>b64u(new TextEncoder().encode(JSON.stringify(v)));
  const input=enc(header)+"."+enc(claims),sig=new Uint8Array(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,new TextEncoder().encode(input)));
  const outbound=new FormData();outbound.append("payload",new TextDecoder().decode(raw));outbound.append("token",input+"."+b64u(sig));
  for(let i=0;i<photoBytes.length;i++){const type=attachments[i].content_type;const ext=type==="image/jpeg"?"jpg":type==="image/png"?"png":"webp";outbound.append("photo"+i,new Blob([photoBytes[i]],{type}),"photo."+ext);}
  const response=await fetch(NATIONAL,{method:"POST",headers:{authorization:"Bearer "+input+"."+b64u(sig)},body:outbound});
  const result=await response.json().catch(()=>({code:"invalid_national_response"}));
  return reply(response.status,result,origin);
 }catch(_){return reply(503,{code:"temporary_failure"},origin);}
});