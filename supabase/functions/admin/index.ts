import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
// Transitional allowlist: keep the current account working while the new email is verified.
const ORIGINS = new Set(["https://localhost","https://racam-vecinos.vercel.app","https://racam-vecinos-elgallegodogonik5-4647.vercel.app"]);
const allowedOrigin = (origin: string | null) => !!origin && (ORIGINS.has(origin) || /^https:\/\/racam-vecinos-[a-z0-9-]+-elgallegodogonik5-4647\.vercel\.app$/.test(origin));
const headers = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin === null ? "*" : allowedOrigin(origin) ? origin! : "null",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Vary":"Origin"
});
const reply = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), {status,headers:{...headers(origin),"Content-Type":"application/json","Cache-Control":"no-store"}});
async function db(path: string, init: RequestInit = {}) {
  return fetch(URL + "/rest/v1/" + path, { ...init, headers:{
    apikey:SERVICE, Authorization:"Bearer "+SERVICE, "Content-Type":"application/json",
    ...(init.headers || {})
  }});
}
Deno.serve(async (req: Request) => {
  const origin=req.headers.get("origin");
  if(req.method==="OPTIONS") return new Response("ok",{headers:headers(origin)});
  const token=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!allowedOrigin(origin) && !(origin===null && token)) return reply({error:"Origen no autorizado."},403,origin);
  if(!token) return reply({error:"Iniciá sesión para continuar."},401,origin);
  try {
    const auth=await fetch(URL+"/auth/v1/user",{headers:{apikey:PUBLISHABLE,Authorization:"Bearer "+token}});
    if(!auth.ok) return reply({error:"La sesión no es válida. Volvé a ingresar."},401,origin);
    const user=await auth.json();
    const email=String(user.email||"").trim().toLowerCase();
    const membership=await db("racam_community_admins?select=role&community_id=eq.5a9366ba-104c-408b-b8fb-267682599a92&user_id=eq."+encodeURIComponent(user.id)+"&active=eq.true&limit=1");
    if(!membership.ok) return reply({error:"No se pudo verificar el permiso local."},503,origin);
    const memberships=await membership.json();
    if(!memberships.some((m:any)=>["local_admin","local_moderator"].includes(m.role))) return reply({error:"Esta cuenta no tiene permisos de administración para Tafí del Valle."},403,origin);
    if(req.method==="GET") {
      const [partners,neighbors,adminRows]=await Promise.all([
        db("partner_registrations?select=*&order=created_at.desc"),
        db("neighbor_registrations?select=*&order=created_at.desc"),
        db("racam_community_admins?select=id,user_id,role,active,appointed_at&community_id=eq.5a9366ba-104c-408b-b8fb-267682599a92&active=eq.true&order=appointed_at.asc")
      ]);
      if(!partners.ok || !neighbors.ok || !adminRows.ok) return reply({error:"No se pudieron consultar los datos administrativos."},503,origin);
      const usersResponse=await fetch(URL+"/auth/v1/admin/users?page=1&per_page=1000",{headers:{apikey:SERVICE,Authorization:"Bearer "+SERVICE}});
      if(!usersResponse.ok) return reply({error:"No se pudo consultar la lista de administradores."},503,origin);
      const users=(await usersResponse.json()).users||[];
      const admins=(await adminRows.json()).map(a=>({id:a.id,email:users.find(u=>u.id===a.user_id)?.email||"Cuenta sin correo",role:a.role,appointed_at:a.appointed_at}));
      return reply({partners:await partners.json(),neighbors:await neighbors.json(),admins},200,origin);
    }
    if(req.method==="POST") {
      const body=await req.json();
      if(body.action==="admin.check") return reply({authorized:true,role:memberships[0].role,email},200,origin);
      if(body.action==="admin.assign"){
        if(memberships[0].role!=="local_admin") return reply({error:"Sólo un administrador local puede designar subadministradores."},403,origin);
        const targetEmail=String(body.email||"").trim().toLowerCase();
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) return reply({error:"Ingresá un correo válido."},400,origin);
        const usersResponse=await fetch(URL+"/auth/v1/admin/users?page=1&per_page=1000",{headers:{apikey:SERVICE,Authorization:"Bearer "+SERVICE}});
        if(!usersResponse.ok) return reply({error:"No se pudo verificar la cuenta."},503,origin);
        let target=(await usersResponse.json()).users?.find((u:any)=>String(u.email||"").toLowerCase()===targetEmail);
        if(!target){
          const invite=await fetch(URL+"/auth/v1/invite",{method:"POST",headers:{apikey:SERVICE,Authorization:"Bearer "+SERVICE,"Content-Type":"application/json"},body:JSON.stringify({email:targetEmail})});
          const invited=await invite.json();
          if(!invite.ok) return reply({error:invited.msg||invited.message||"No se pudo invitar ese correo."},400,origin);
          target=invited.user||invited;
        }
        if(!target?.id) return reply({error:"No se pudo identificar la cuenta invitada."},502,origin);
        if(target.id===user.id) return reply({error:"No podés designarte a vos mismo como subadministrador."},400,origin);
        const existing=await db("racam_community_admins?select=id,role&community_id=eq.5a9366ba-104c-408b-b8fb-267682599a92&user_id=eq."+encodeURIComponent(target.id)+"&limit=1");
        if(!existing.ok) return reply({error:"No se pudo verificar el permiso existente."},503,origin);
        const existingRows=await existing.json();
        if(existingRows.some((x:any)=>x.role==="local_admin")) return reply({error:"Esa cuenta ya es administradora local y no puede convertirse en subadministradora."},409,origin);
        const saved=await db("racam_community_admins?on_conflict=community_id,user_id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=representation"},body:JSON.stringify({community_id:"5a9366ba-104c-408b-b8fb-267682599a92",user_id:target.id,role:"local_moderator",active:true,appointed_by:user.id})});
        if(!saved.ok) return reply({error:"No se pudo guardar el subadministrador."},500,origin);
        const row=(await saved.json())[0];
        await db("racam_directory_audit",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({actor_user_id:user.id,action:"community_admin_assigned",entity_type:"community_admin",entity_id:row?.id||null,new_data:{email:targetEmail,role:"local_moderator"}})});
        return reply({ok:true,email:targetEmail},200,origin);
      }
      if(body.action==="admin.revoke"){
        if(memberships[0].role!=="local_admin") return reply({error:"Sólo un administrador local puede revocar subadministradores."},403,origin);
        const id=String(body.id||"");
        if(!/^[0-9a-f-]{36}$/i.test(id)) return reply({error:"Identificador no válido."},400,origin);
        const target=await db("racam_community_admins?id=eq."+encodeURIComponent(id)+"&community_id=eq.5a9366ba-104c-408b-b8fb-267682599a92&role=eq.local_moderator",{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({active:false})});
        if(!target.ok || !(await target.json()).length) return reply({error:"No se pudo revocar el permiso."},500,origin);
        await db("racam_directory_audit",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({actor_user_id:user.id,action:"community_admin_revoked",entity_type:"community_admin",entity_id:id,new_data:{active:false}})});
        return reply({ok:true},200,origin);
      }
      const type=body.type, id=String(body.id||""), status=String(body.status||"");
      const table=type==="partner"?"partner_registrations":type==="neighbor"?"neighbor_registrations":null;
      if(!table || !/^[0-9a-f-]{36}$/i.test(id) || !["pending","reviewing","approved","rejected"].includes(status))
        return reply({error:"La actualización no es válida."},400,origin);
      const current=await db(table+"?id=eq."+encodeURIComponent(id)+"&select=status");
      if(!current.ok) return reply({error:"No se pudo verificar la solicitud."},503,origin);
      const rows=await current.json();
      if(!Array.isArray(rows)||rows.length!==1) return reply({error:"Solicitud no encontrada."},404,origin);
      const oldStatus=rows[0].status;
      const updated=await db(table+"?id=eq."+encodeURIComponent(id),{
        method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({status})
      });
      if(!updated.ok) return reply({error:"No se pudo actualizar la solicitud."},500,origin);
      const saved=await updated.json();
      const audit=await db("admin_audit_log",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({
        actor_email:email,action:"status_changed",registration_type:type,registration_id:id,old_status:oldStatus,new_status:status
      })});
      if(!audit.ok) return reply({error:"El estado cambió, pero no se pudo guardar la auditoría. Revisá el registro."},500,origin);
      return reply({record:saved[0]},200,origin);
    }
    return reply({error:"Método no permitido."},405,origin);
  } catch {
    return reply({error:"No se pudo procesar la solicitud.",status:500,origin});
  }
});
