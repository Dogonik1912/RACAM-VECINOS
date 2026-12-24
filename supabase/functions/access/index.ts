import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ORIGINS = new Set(["https://racam-vecinos.vercel.app","https://racam-vecinos-elgallegodogonik5-4647.vercel.app"]);
const allowed=(origin:string|null)=>!!origin&&(ORIGINS.has(origin)||/^https:\/\/racam-vecinos-[a-z0-9-]+-elgallegodogonik5-4647\.vercel\.app$/.test(origin));
const headers=(origin:string|null)=>({"Access-Control-Allow-Origin":allowed(origin)?origin!:"null","Access-Control-Allow-Headers":"authorization, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"});
const reply=(body:unknown,status:number,origin:string|null)=>new Response(JSON.stringify(body),{status,headers:{...headers(origin),"Content-Type":"application/json","Cache-Control":"no-store"}});
async function approved(email:string){
 const q=encodeURIComponent(email);
 for(const [table,select] of [["neighbor_registrations","full_name"],["partner_registrations","organization_name"]] as const){
  const r=await fetch(URL+"/rest/v1/"+table+"?select="+select+"&email=eq."+q+"&status=eq.approved&limit=1",{headers:{apikey:SERVICE,Authorization:"Bearer "+SERVICE}});
  if(!r.ok) throw new Error("database");
  const rows=await r.json();
  if(Array.isArray(rows)&&rows.length)return {type:table==="neighbor_registrations"?"neighbor":"partner",name:rows[0][select]};
 }
 return null;
}
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin");
 if(req.method==="OPTIONS")return new Response("ok",{headers:headers(origin)});
 if(req.method!=="POST"||!allowed(origin))return reply({error:"Solicitud no autorizada."},403,origin);
 try{
  const body=await req.json();
  if(body.action==="lookup"){
   const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
   if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))return reply({error:"Ingresá un correo válido."},400,origin);
   for(const [table] of [["neighbor_registrations"],["partner_registrations"]]){
    const q=encodeURIComponent(email);
    const r=await fetch(URL+"/rest/v1/"+table+"?select=id,status&email=eq."+q+"&limit=1",{headers:{apikey:SERVICE,Authorization:"Bearer "+SERVICE}});
    if(!r.ok)return reply({error:"No se pudo consultar el registro."},503,origin);
    const rows=await r.json();
    if(Array.isArray(rows)&&rows.length)return reply({registered:true,status:rows[0].status||"pending"},200,origin);
   }
   return reply({registered:false},200,origin);
  }
  if(body.action==="request"){
   const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return reply({error:"Ingresá un correo válido."},400,origin);
   const record=await approved(email);
   if(!record)return reply({error:"No encontramos una solicitud aprobada con ese correo. Verificá que sea el mismo correo del registro y consultá su estado con administración."},403,origin);
   const password=Array.from(crypto.getRandomValues(new Uint8Array(48))).map(x=>x.toString(16).padStart(2,"0")).join("");
   const created=await fetch(URL+"/auth/v1/admin/users",{method:"POST",headers:{apikey:SERVICE,Authorization:"Bearer "+SERVICE,"Content-Type":"application/json"},body:JSON.stringify({email,password,email_confirm:true})});
   if(!created.ok&&created.status!==422){
    const err=await created.text();
    if(!err.toLowerCase().includes("already")&&!err.toLowerCase().includes("registered"))return reply({error:"No se pudo preparar el acceso. Intentá más tarde."},503,origin);
   }
   return reply({ok:true},200,origin);
  }
  if(body.action==="check"){
   const auth=req.headers.get("authorization")||"";
   if(!auth.startsWith("Bearer "))return reply({error:"Iniciá sesión para continuar."},401,origin);
   const userRes=await fetch(URL+"/auth/v1/user",{headers:{apikey:SERVICE,Authorization:auth}});
   if(!userRes.ok)return reply({error:"La sesión no es válida. Volvé a ingresar."},401,origin);
   const user=await userRes.json();
   const email=String(user.email||"").trim().toLowerCase();
   const record=await approved(email);
   if(!record)return reply({error:"Tu cuenta no tiene un registro aprobado vigente."},403,origin);
   return reply({approved:true,type:record.type,name:record.name},200,origin);
  }
  return reply({error:"Acción no válida."},400,origin);
 }catch(_e){return reply({error:"No se pudo procesar la solicitud."},503,origin)}
});