import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
// Transitional allowlist: keep the current account working while the new email is verified.
const ADMIN_EMAILS = new Set([
  "lu1tsb.4rc978@gmail.com",
  "elgallegodogonik@gmail.com",
]);
const ORIGINS = new Set(["https://racam-vecinos.vercel.app","https://racam-vecinos-elgallegodogonik5-4647.vercel.app"]);
const headers = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ORIGINS.has(origin) ? origin : "null",
  "Access-Control-Allow-Headers": "authorization,content-type",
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
  if(!origin || !ORIGINS.has(origin)) return reply({error:"Origen no autorizado."},403,origin);
  const token=(req.headers.get("authorization")||"").replace(/^Bearer\\s+/i,"");
  if(!token) return reply({error:"Iniciá sesión para continuar."},401,origin);
  try {
    const auth=await fetch(URL+"/auth/v1/user",{headers:{apikey:PUBLISHABLE,Authorization:"Bearer "+token}});
    if(!auth.ok) return reply({error:"La sesión no es válida. Volvé a ingresar."},401,origin);
    const user=await auth.json();
    const email=String(user.email||"").toLowerCase();
    if(!ADMIN_EMAILS.has(email)) return reply({error:"Esta cuenta no está autorizada para administrar RACAM."},403,origin);
    if(req.method==="GET") {
      const [partners,neighbors]=await Promise.all([
        db("partner_registrations?select=*&order=created_at.desc"),
        db("neighbor_registrations?select=*&order=created_at.desc")
      ]);
      if(!partners.ok || !neighbors.ok) return reply({error:"No se pudieron consultar las solicitudes."},503,origin);
      return reply({partners:await partners.json(),neighbors:await neighbors.json()},200,origin);
    }
    if(req.method==="POST") {
      const body=await req.json();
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
