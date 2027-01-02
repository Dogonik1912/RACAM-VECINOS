import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
const ORIGINS = new Set(["https://localhost","https://racam-vecinos.vercel.app","https://racam-vecinos-elgallegodogonik5-4647.vercel.app"]);
const allowedOrigin = (origin:string|null) => !!origin && (ORIGINS.has(origin) || /^https:\/\/racam-vecinos-[a-z0-9-]+-elgallegodogonik5-4647\.vercel\.app$/.test(origin));
const cors = (origin:string|null) => ({
  "Access-Control-Allow-Origin": origin === null ? "*" : allowedOrigin(origin) ? origin! : "null",
  "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-racam-mode",
  "Access-Control-Allow-Methods":"GET,POST,PATCH,DELETE,OPTIONS",
  "Vary":"Origin"
});
const reply=(body:unknown,status:number,origin:string|null)=>new Response(JSON.stringify(body),{
  status,headers:{...cors(origin),"Content-Type":"application/json","Cache-Control":"no-store"}
});
async function db(path:string,init:RequestInit={}) {
  return fetch(URL+"/rest/v1/"+path,{...init,headers:{
    apikey:SERVICE,Authorization:"Bearer "+SERVICE,"Content-Type":"application/json",
    ...(init.headers||{})
  }});
}
async function identity(req:Request) {
  const token=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token) throw new Response(JSON.stringify({error:"Iniciá sesión para continuar."}),{status:401});
  const r=await fetch(URL+"/auth/v1/user",{headers:{apikey:PUBLISHABLE,Authorization:"Bearer "+token}});
  if(!r.ok) throw new Response(JSON.stringify({error:"La sesión no es válida. Volvé a ingresar."}),{status:401});
  const u=await r.json();
  const email=String(u.email||"").trim().toLowerCase();
  if(!email) throw new Response(JSON.stringify({error:"No se pudo validar tu correo."}),{status:401});
  const membership=await db("racam_community_admins?select=role&community_id=eq.5a9366ba-104c-408b-b8fb-267682599a92&user_id=eq."+encodeURIComponent(u.id)+"&active=eq.true&limit=1");
  if(!membership.ok) throw new Error("No se pudo verificar el permiso local.");
  const roles=await membership.json();
  const hasAdminRole=roles.some((x:any)=>["local_admin","local_moderator"].includes(x.role));
  const memberMode=hasAdminRole && req.headers.get("x-racam-mode")==="member";
  const admin=hasAdminRole && !memberMode;
  let memberName=admin ? "Administración RACAM" : "";
  if(!admin) {
    for(const [table,col] of [["neighbor_registrations","full_name"],["partner_registrations","organization_name"]] as const) {
      const r=await db(table+"?select="+col+"&email=eq."+encodeURIComponent(email)+"&status=eq.approved&limit=1");
      if(!r.ok) throw new Error("No se pudo validar el registro.");
      const rows=await r.json();
      if(Array.isArray(rows)&&rows.length){memberName=String(rows[0][col]);break;}
    }
    if(!memberName) throw new Response(JSON.stringify({error:"Sólo los usuarios con registro aprobado pueden acceder a los avisos."}),{status:403});
  }
  return {email,admin,memberName};
}
function safe(v:unknown,max:number){return typeof v==="string"?v.trim().slice(0,max):"";}
Deno.serve(async(req:Request)=>{
  const origin=req.headers.get("origin");
  if(req.method==="OPTIONS") return new Response("ok",{headers:cors(origin)});
  const token=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!allowedOrigin(origin) && !(origin===null && token)) return reply({error:"Origen no autorizado."},403,origin);
  try {
    const who=await identity(req);
    if(req.method==="GET") {
      const filter=who.admin ? "select=*&order=created_at.desc&limit=200"
        : "select=id,author_name,category,title,body,status,moderation_note,created_at,published_at&or=(status.eq.published,author_email.eq."+encodeURIComponent(who.email)+")&order=created_at.desc&limit=100";
      const r=await db("neighbor_notices?"+filter);
      if(!r.ok) return reply({error:"No se pudieron cargar los avisos."},503,origin);
      return reply({notices:await r.json(),admin:who.admin},200,origin);
    }
    if(req.method==="POST") {
      const b=await req.json();
      const category=safe(b.category,30), title=safe(b.title,120), body=safe(b.body,2000);
      if(!["personal","community","services","lost_found","other"].includes(category)||title.length<5||body.length<10)
        return reply({error:"Completá el título, la categoría y un mensaje de al menos 10 caracteres."},400,origin);
      const since=new Date(Date.now()-86400000).toISOString();
      const recent=await db("neighbor_notices?select=id&author_email=eq."+encodeURIComponent(who.email)+"&created_at=gte."+encodeURIComponent(since)+"&limit=5");
      if(!recent.ok) return reply({error:"No se pudo verificar el límite de publicaciones."},503,origin);
      if((await recent.json()).length>=5) return reply({error:"Alcanzaste el límite de 5 avisos en 24 horas."},429,origin);
      const saved=await db("neighbor_notices",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify({
        author_email:who.email,author_name:who.memberName,category,title,body,status:"pending"
      })});
      if(!saved.ok) return reply({error:"No se pudo guardar el aviso. Intentá nuevamente."},500,origin);
      return reply({notice:(await saved.json())[0],message:"Aviso recibido. Quedó pendiente de revisión del administrador."},201,origin);
    }
    if(req.method==="PATCH") {
      const b=await req.json(), id=safe(b.id,36);
      if(!/^[0-9a-f-]{36}$/i.test(id)) return reply({error:"Aviso no válido."},400,origin);
      if(who.admin) {
        const status=safe(b.status,20), note=safe(b.moderation_note,300);
        if(!["published","rejected"].includes(status)) return reply({error:"Estado de moderación no válido."},400,origin);
        const current=await db("neighbor_notices?id=eq."+id+"&select=status");
        if(!current.ok) return reply({error:"No se pudo verificar el aviso."},503,origin);
        const rows=await current.json();
        if(!rows.length) return reply({error:"Aviso no encontrado."},404,origin);
        const patch:Record<string,unknown>={status,moderation_note:note||null,updated_at:new Date().toISOString()};
        if(status==="published") patch.published_at=new Date().toISOString();
        const saved=await db("neighbor_notices?id=eq."+id,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify(patch)});
        if(!saved.ok) return reply({error:"No se pudo moderar el aviso."},500,origin);
        return reply({notice:(await saved.json())[0]},200,origin);
      }
      const title=safe(b.title,120), body=safe(b.body,2000), category=safe(b.category,30);
      if(title.length<5||body.length<10||!["personal","community","services","lost_found","other"].includes(category))
        return reply({error:"Revisá el título, categoría y mensaje."},400,origin);
      const saved=await db("neighbor_notices?id=eq."+id+"&author_email=eq."+encodeURIComponent(who.email)+"&status=eq.pending",{
        method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({title,body,category,updated_at:new Date().toISOString()})
      });
      if(!saved.ok) return reply({error:"No se pudo actualizar el aviso."},500,origin);
      const rows=await saved.json();
      if(!rows.length) return reply({error:"Sólo podés editar tus propios avisos pendientes de revisión."},403,origin);
      return reply({notice:rows[0]},200,origin);
    }
    if(req.method==="DELETE") {
      const b=await req.json(), id=safe(b.id,36);
      if(!/^[0-9a-f-]{36}$/i.test(id)) return reply({error:"Aviso no válido."},400,origin);
      const path=who.admin?"neighbor_notices?id=eq."+id
        :"neighbor_notices?id=eq."+id+"&author_email=eq."+encodeURIComponent(who.email)+"&status=eq.pending";
      const removed=await db(path,{method:"DELETE",headers:{Prefer:"return=representation"}});
      if(!removed.ok) return reply({error:"No se pudo eliminar el aviso."},500,origin);
      if(!(await removed.json()).length) return reply({error:"No se encontró el aviso o no tenés permiso para eliminarlo."},403,origin);
      return reply({ok:true},200,origin);
    }
    return reply({error:"Método no permitido."},405,origin);
  } catch(e) {
    if(e instanceof Response) return reply(await e.json(),e.status,origin);
    return reply({error:"No se pudo procesar la solicitud."},500,origin);
  }
});