import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
const ORIGINS = new Set(["https://localhost","https://racam-vecinos.vercel.app","https://racam-vecinos-elgallegodogonik5-4647.vercel.app","https://racam-argentina.vercel.app","https://racam-argentina-elgallegodogonik5-4647.vercel.app","https://racam-argentina-plkwhrnjh-elgallegodogonik5-4647.vercel.app"]);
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
async function sessionUser(req:Request){
 const token=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token)throw new Response(JSON.stringify({error:"Iniciá sesión para continuar."}),{status:401});
 const r=await fetch(URL+"/auth/v1/user",{headers:{apikey:PUBLIC_KEY,Authorization:"Bearer "+token}});
 if(!r.ok)throw new Response(JSON.stringify({error:"La sesión no es válida."}),{status:401});
 const u=await r.json();
 return {id:u.id,email:u.email||null};
}
async function actor(req:Request){
 const u=await sessionUser(req);
 const q=await db("racam_national_admins?select=role&user_id=eq."+encodeURIComponent(u.id)+"&active=eq.true&limit=1");
 if(!q.ok)throw new Error("No se pudo verificar el rol nacional.");
 const rows=await q.json();
 if(!rows.length)throw new Response(JSON.stringify({error:"Tu cuenta no tiene permisos de administración nacional."}),{status:403});
 return {id:u.id,role:rows[0].role,email:u.email};
}
async function userEmailById(id:string){
 const r=await fetch(URL+"/auth/v1/admin/users/"+encodeURIComponent(id),{headers:{apikey:SERVICE,Authorization:"Bearer "+SERVICE}});
 if(!r.ok)return null;
 const u=await r.json();return u.email||null;
}
async function findUserByEmail(email:string){
 for(let page=1;page<=20;page++){
  const r=await fetch(URL+"/auth/v1/admin/users?page="+page+"&per_page=1000",{headers:{apikey:SERVICE,Authorization:"Bearer "+SERVICE}});
  if(!r.ok)throw new Error("No se pudo consultar la cuenta destinataria.");
  const data=await r.json(),users=Array.isArray(data.users)?data.users:[];
  const found=users.find((u:Record<string,unknown>)=>String(u.email||"").toLowerCase()===email);
  if(found)return {id:found.id,email:found.email};
  if(users.length<1000)break;
 }
 return null;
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
   let user=null,admin=null;
   const token=req.headers.get("authorization");
   if(token){
    try{
     user=await sessionUser(req);
     const roleQ=await db("racam_national_admins?select=role&user_id=eq."+encodeURIComponent(user.id)+"&active=eq.true&limit=1");
     if(!roleQ.ok)throw new Error("No se pudo verificar el rol nacional.");
     const roles=await roleQ.json();if(roles.length)admin={id:user.id,role:roles[0].role};
    }catch(e){if(e instanceof Response&&e.status===401){user=null;}else throw e;}
   }
   const [l,c,p]=await Promise.all([
    dbAll("racam_localities?select=id,locality_name,department_name,province_name&order=province_name.asc,locality_name.asc"),
    dbAll("racam_communities?select=id,locality_id,display_name,slug,status,is_existing_community,public_description,cover_image_url,brand_settings,public_fields&order=display_name.asc"+(admin?"":"&status=eq.active")),
    dbAll("racam_postal_codes?select=id,locality_id,code,code_type,label,status"+(admin?",source,notes,replaced_by":"")+"&order=code.asc"+(admin?"":"&status=eq.active"))
   ]);
   if(!l.ok||!c.ok||!p.ok)return reply({error:"No se pudo cargar el directorio."},503,origin);
   let admin_transfers:unknown[]=[];
   let my_transfers:unknown[]=[];
   if(admin){
    const t=await dbAll("racam_admin_transfers?select=id,scope_type,community_id,from_user_id,to_user_id,requested_by,status,reason,created_at,completed_at&scope_type=eq.community&order=created_at.desc");
    if(!t.ok)return reply({error:"No se pudieron consultar las transferencias."},503,origin);
    const transferRows=await t.json();
    admin_transfers=await Promise.all(transferRows.map(async (tr:Record<string,unknown>)=>({...tr,to_email:await userEmailById(String(tr.to_user_id||""))})));
   }else if(user){
    const t=await dbAll("racam_admin_transfers?select=id,scope_type,community_id,status,reason,created_at&scope_type=eq.community&to_user_id=eq."+encodeURIComponent(user.id)+"&status=eq.pending&order=created_at.desc");
    if(!t.ok)return reply({error:"No se pudieron consultar tus solicitudes."},503,origin);
    my_transfers=await t.json();
   }
   return reply({localities:await l.json(),communities:await c.json(),postal_codes:await p.json(),is_national_admin:!!admin,admin_transfers,my_transfers},200,origin);
  }
  const body=req.method==="POST"?await req.json():null;
  if(req.method==="POST"&&(body?.action==="accept_transfer"||body?.action==="reject_transfer")){
   const user=await sessionUser(req),id=safe(body.transfer_id,36);
   if(!uuid(id))return reply({error:"Solicitud de transferencia no válida."},400,origin);
   const done=await db("rpc/racam_complete_community_admin_transfer",{method:"POST",body:JSON.stringify({p_transfer_id:id,p_actor_id:user.id,p_accept:body.action==="accept_transfer"})});
   if(!done.ok)return reply({error:"No se pudo resolver la solicitud. Verificá que siga pendiente y corresponda a tu cuenta."},400,origin);
   return reply({transfer:await done.json()},200,origin);
  }
  const who=await actor(req);
  if(req.method==="POST"){
   const b=body;
   if(b.action==="request_community_transfer"){
    const community_id=safe(b.community_id,36),email=safe(b.to_email,254).toLowerCase(),reason=safe(b.reason,1000);
    if(!uuid(community_id)||!email.includes("@"))return reply({error:"Elegí una comunidad e ingresá el correo de una cuenta válida."},400,origin);
    const target=await findUserByEmail(email);
    if(!target)return reply({error:"No encontramos esa cuenta. El destinatario debe registrarse primero en RACAM."},404,origin);
    if(target.id===who.id)return reply({error:"No podés transferir la administración a tu propia cuenta."},400,origin);
    const created=await db("rpc/racam_request_community_admin_transfer",{method:"POST",body:JSON.stringify({p_community_id:community_id,p_to_user_id:target.id,p_requested_by:who.id,p_reason:reason})});
    if(!created.ok)return reply({error:"No se pudo crear la solicitud de transferencia. Revisá si ya existe una pendiente."},400,origin);
    return reply({transfer:await created.json(),recipient_email:target.email},201,origin);
   }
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