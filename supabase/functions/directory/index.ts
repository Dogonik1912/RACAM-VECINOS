import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
const ORIGINS = new Set(["https://racam-vecinos.vercel.app","https://racam-vecinos-elgallegodogonik5-4647.vercel.app"]);
const cors=(o:string|null)=>({"Access-Control-Allow-Origin":o&&ORIGINS.has(o)?o:"null","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"GET,POST,PATCH,DELETE,OPTIONS","Vary":"Origin"});
const reply=(b:unknown,s:number,o:string|null)=>new Response(JSON.stringify(b),{status:s,headers:{...cors(o),"Content-Type":"application/json","Cache-Control":"no-store"}});
async function db(path:string,init:RequestInit={}){return fetch(URL+"/rest/v1/"+path,{...init,headers:{apikey:SERVICE,Authorization:"Bearer "+SERVICE,"Content-Type":"application/json",...(init.headers||{})}});}
async function dbAll(path:string){
 const all:unknown[]=[];let start=0;
 for(let page=0;page<100;page++){
  const r=await db(path,{headers:{Range:`${start}-${start+999}`,"Range-Unit":"items"}});
  if(!r.ok)return r;
  const rows=await r.json();if(!Array.isArray(rows))return new Response("[]",{status:502});
  all.push(...rows);if(rows.length<1000)break;start+=rows.length;
 }
 return new Response(JSON.stringify(all),{status:200,headers:{"Content-Type":"application/json"}});
}
async function actor(req:Request){
 const token=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token)throw new Response(JSON.stringify({error:"Iniciá sesión para administrar el directorio."}),{status:401});
 const r=await fetch(URL+"/auth/v1/user",{headers:{apikey:PUBLIC_KEY,Authorization:"Bearer "+token}});
 if(!r.ok)throw new Response(JSON.stringify({error:"La sesión no es válida."}),{status:401});
 const u=await r.json();
 const q=await db("racam_national_admins?select=role&user_id=eq."+encodeURIComponent(u.id)+"&active=eq.true&limit=1");
 if(!q.ok)throw new Error("No se pudo verificar el rol nacional.");
 const rows=await q.json();
 if(!rows.length)throw new Response(JSON.stringify({error:"Tu cuenta no tiene permisos de administración nacional."}),{status:403});
 return {id:u.id,role:rows[0].role};
}
const safe=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n):"";
const uuid=(v:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
async function audit(actorId:string,action:string,id:string,oldData:unknown,newData:unknown,entityType="postal_code"){
 const r=await db("racam_directory_audit",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({actor_user_id:actorId,action,entity_type:entityType,entity_id:id||null,old_data:oldData??null,new_data:newData??null})});
 if(!r.ok)throw new Error("No se pudo guardar la auditoría; operación detenida.");
}
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin");
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors(origin)});
 if(!origin||!ORIGINS.has(origin))return reply({error:"Origen no autorizado."},403,origin);
 try{
  if(req.method==="GET"){
   let admin=null;
   const token=req.headers.get("authorization");
   if(token){try{admin=await actor(req)}catch(e){if(e instanceof Response&&e.status!==403&&e.status!==401)throw e;}}
   const [l,c,p]=await Promise.all([
    dbAll("racam_localities?select=id,locality_name,department_name,province_name&order=province_name.asc,locality_name.asc"),
    dbAll("racam_communities?select=id,locality_id,display_name,slug,status,is_existing_community,public_description,cover_image_url,brand_settings,public_fields&order=display_name.asc"+(admin?"":"&status=eq.active")),
    dbAll("racam_postal_codes?select=id,locality_id,code,code_type,label,status,source,notes,replaced_by&order=code.asc"+(admin?"":"&status=eq.active"))
   ]);
   if(!l.ok||!c.ok||!p.ok)return reply({error:"No se pudo cargar el directorio."},503,origin);
   return reply({localities:await l.json(),communities:await c.json(),postal_codes:await p.json(),is_national_admin:!!admin},200,origin);
  }
  const who=await actor(req);
  if(req.method==="POST"){
   const b=await req.json();
   if(b.action==="create_locality"){
    const locality_name=safe(b.locality_name,120),province_name=safe(b.province_name,100),department_name=safe(b.department_name,100);
    if(!locality_name||!province_name)return reply({error:"Completá el nombre de la localidad y la provincia."},400,origin);
    const saved=await db("racam_localities",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify({locality_name,province_name,department_name:department_name||null,source:"national_admin"})});
    if(!saved.ok)return reply({error:"No se pudo crear la localidad."},400,origin);
    const row=(await saved.json())[0];await audit(who.id,"locality_created",row.id,null,row,"locality");
    return reply({locality:row},201,origin);
   }
   const id=safe(b.id,36),locality_id=safe(b.locality_id,36),code=safe(b.code,24).toUpperCase(),label=safe(b.label,120),code_type=safe(b.code_type,12)||"CPA";
   if((id&&!uuid(id))||!uuid(locality_id)||!code||!label||!["CPA","legacy","other"].includes(code_type))return reply({error:"Completá código, localidad, nombre y tipo válidos."},400,origin);
   const loc=await db("racam_localities?id=eq."+locality_id+"&select=id,locality_name");
   if(!loc.ok||!(await loc.json()).length)return reply({error:"La localidad seleccionada no existe."},400,origin);
   let old=null;
   if(id){const oldR=await db("racam_postal_codes?id=eq."+id+"&select=*");if(!oldR.ok)return reply({error:"No se pudo verificar el código."},503,origin);old=(await oldR.json())[0]||null;}
   const payload={...(id?{id}:{}),locality_id,code,label,code_type,status:"active",source:safe(b.source,80)||"manual",notes:safe(b.notes,500)||null,replaced_by:null,updated_at:new Date().toISOString()};
   const saved=await db("racam_postal_codes"+(id?"?on_conflict=id":""),{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=representation"},body:JSON.stringify(payload)});
   if(!saved.ok)return reply({error:"No se pudo guardar el código postal. Verificá que no esté duplicado."},400,origin);
   const row=(await saved.json())[0];await audit(who.id,old?"postal_code_overwritten":"postal_code_created",row.id,old,row);
   return reply({postal_code:row},200,origin);
  }
  if(req.method==="PATCH"){
   const b=await req.json(),id=safe(b.id,36);
   if(!uuid(id))return reply({error:"Código postal no válido."},400,origin);
   const current=await db("racam_postal_codes?id=eq."+id+"&select=*");
   if(!current.ok)return reply({error:"No se pudo consultar el código."},503,origin);
   const old=(await current.json())[0];if(!old)return reply({error:"Código postal no encontrado."},404,origin);
   const patch:Record<string,unknown>={updated_at:new Date().toISOString()};
   if(b.code!==undefined)patch.code=safe(b.code,24).toUpperCase();
   if(b.label!==undefined)patch.label=safe(b.label,120);
   if(b.locality_id!==undefined){const lid=safe(b.locality_id,36);if(!uuid(lid))return reply({error:"Localidad no válida."},400,origin);patch.locality_id=lid;}
   if(b.code_type!==undefined){const t=safe(b.code_type,12);if(!["CPA","legacy","other"].includes(t))return reply({error:"Tipo de código no válido."},400,origin);patch.code_type=t;}
   if(b.notes!==undefined)patch.notes=safe(b.notes,500)||null;
   if(b.source!==undefined)patch.source=safe(b.source,80)||"manual";
   const saved=await db("racam_postal_codes?id=eq."+id,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify(patch)});
   if(!saved.ok)return reply({error:"No se pudo modificar el código."},400,origin);
   const row=(await saved.json())[0];await audit(who.id,"postal_code_modified",id,old,row);
   return reply({postal_code:row},200,origin);
  }
  if(req.method==="DELETE"){
   const b=await req.json(),id=safe(b.id,36);if(!uuid(id))return reply({error:"Código postal no válido."},400,origin);
   const current=await db("racam_postal_codes?id=eq."+id+"&select=*");if(!current.ok)return reply({error:"No se pudo consultar el código."},503,origin);
   const old=(await current.json())[0];if(!old)return reply({error:"Código postal no encontrado."},404,origin);
   const saved=await db("racam_postal_codes?id=eq."+id,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({status:"inactive",updated_at:new Date().toISOString()})});
   if(!saved.ok)return reply({error:"No se pudo desactivar el código."},500,origin);
   const row=(await saved.json())[0];await audit(who.id,"postal_code_deactivated",id,old,row);
   return reply({ok:true,postal_code:row,message:"Código desactivado; el historial se conserva."},200,origin);
  }
  return reply({error:"Método no permitido."},405,origin);
 }catch(e){if(e instanceof Response)return reply(await e.json(),e.status,origin);return reply({error:"No se pudo completar la operación."},500,origin);}
});