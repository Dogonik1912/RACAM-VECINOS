import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Public client keys for the national Supabase project. These are publishable
// credentials (never service-role keys); keeping the active keys explicit
// avoids rejecting the browser when runtime env aliases are not injected.
const PUBLIC_KEYS = new Set([
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJtdHRsZGhuY2Npcm12eGdibXp3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg1NTg5MzAsImV4cCI6MjExNDEzNDkzMH0.YL6wsU6p--g5vP2UJt8HV289Mk3nIDPMUu7WK6EFJbc",
  "sb_publishable_4kRwDSt7Xuku8aH9U36TBQ_Tk1FtVRT",
  Deno.env.get("SUPABASE_PUBLISHABLE_KEY"),
  Deno.env.get("SUPABASE_ANON_KEY")
].filter((value): value is string => Boolean(value)));

const ALLOWED_ORIGINS = new Set([
  "https://racam-argentina.vercel.app",
  "https://racam-argentina-elgallegodogonik5-4647.vercel.app",
  "https://racam-argentina-git-main-elgallegodogonik5-4647.vercel.app",
  "https://racam-argentina-9mbtcg2o2-elgallegodogonik5-4647.vercel.app",
  // Capacitor Android default origin (exact origin; no wildcard).
  "https://localhost"
]);

function allowedOrigin(origin: string | null) {
  return !!origin && (ALLOWED_ORIGINS.has(origin) || /^https:\/\/racam-argentina-[a-z0-9-]+-elgallegodogonik5-4647\.vercel\.app$/.test(origin));
}

function headers(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": allowedOrigin(origin) ? origin! : "null",
    "Access-Control-Allow-Headers": "apikey, content-type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Vary": "Origin"
  };
}

function reply(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...headers(origin),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");

  if (request.method === "OPTIONS") {
    if (!allowedOrigin(origin)) {
      return new Response(null, { status: 403, headers: headers(origin) });
    }
    return new Response("ok", { headers: headers(origin) });
  }

  if (request.method !== "GET") {
    return reply({ error: "Método no permitido." }, 405, origin);
  }

  if (!allowedOrigin(origin)) {
    return reply({ error: "Origen no autorizado." }, 403, origin);
  }

  const suppliedKey = request.headers.get("apikey") || "";
  if (!PUBLIC_KEYS.has(suppliedKey)) {
    return reply({ error: "Clave pública no válida." }, 401, origin);
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return reply({ error: "El servicio nacional no está configurado." }, 503, origin);
  }

  try {
    const response = await fetch(
      SUPABASE_URL + "/rest/v1/rpc/racam_national_directory_payload",
      {
        method: "POST",
        headers: {
          "apikey": SERVICE_ROLE_KEY,
          "Authorization": "Bearer " + SERVICE_ROLE_KEY,
          "Content-Type": "application/json"
        },
        body: "{}"
      }
    );

    if (!response.ok) {
      return reply({ error: "No se pudo consultar el directorio nacional." }, 503, origin);
    }

    const payload = await response.json();
    if (
      !payload ||
      !Array.isArray(payload.localities) ||
      !Array.isArray(payload.communities) ||
      !Array.isArray(payload.postal_codes)
    ) {
      return reply({ error: "El directorio nacional devolvió datos incompletos." }, 502, origin);
    }

    return reply(payload, 200, origin);
  } catch {
    return reply({ error: "No se pudo conectar con el directorio nacional." }, 503, origin);
  }
});