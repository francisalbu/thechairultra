// Supabase Edge Function — reserva um lugar (bloqueio de 15 min) em nome do site.
// É a única porta de entrada para reserve_ticket: verifica o anti-bot (Cloudflare Turnstile),
// identifica o IP de quem pede e só depois chama a base de dados com a service role.
// Os limites por IP estão na tabela public.registration_limits.
//
// Deploy:  supabase functions deploy reserve-ticket --no-verify-jwt
// Secrets: supabase secrets set TURNSTILE_SECRET_KEY=...   (sem este segredo o anti-bot fica desligado)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, // service role: só existe no servidor
  { auth: { persistSession: false } },
);
const TURNSTILE_SECRET = Deno.env.get("TURNSTILE_SECRET_KEY");
// REQUIRE_INVITE=1 → só reserva quem trouxer um convite (?w=token) válido da waitlist. Desligado por defeito.
const REQUIRE_INVITE = Deno.env.get("REQUIRE_INVITE") === "1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// IP de quem faz o pedido, tal como chega à função.
function clientIp(req: Request): string | null {
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0];
  return ip?.trim().slice(0, 64) || null;
}

async function captchaOk(token: unknown, ip: string | null): Promise<boolean> {
  if (!TURNSTILE_SECRET) return true;
  if (typeof token !== "string" || !token || token.length > 2048) return false;
  const body = new URLSearchParams({ secret: TURNSTILE_SECRET, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
    return (await r.json())?.success === true;
  } catch (e) {
    console.error("turnstile", e);
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);

  const b = await req.json().catch(() => null);
  if (!b || typeof b.type !== "string" || b.type.length > 20 || !Number.isInteger(b.men) || !Number.isInteger(b.women)) {
    return json({ ok: false, error: "invalid" }, 400);
  }

  const ip = clientIp(req);
  if (!(await captchaOk(b.captcha, ip))) return json({ ok: false, error: "captcha" });

  const invite = typeof b.invite === "string" && UUID.test(b.invite) ? b.invite : null;
  if (REQUIRE_INVITE) {
    if (!invite) return json({ ok: false, error: "invite" });
    const { data: inv } = await supabase.from("waitlist_invites").select("status").eq("token", invite).maybeSingle();
    if (!inv) return json({ ok: false, error: "invite" });
    if (inv.status === "used") return json({ ok: false, error: "invite_used" });
  }

  const { data, error } = await supabase.rpc("reserve_ticket", {
    p_type: b.type, p_men: b.men, p_women: b.women, p_lang: b.lang === "pt" ? "pt" : "en", p_ip: ip,
  });
  if (error) {
    console.error("reserve_ticket", error);
    return json({ ok: false, error: "server" }, 500);
  }
  if (invite && data?.ok && data.token) {
    await supabase.from("registrations").update({ invite_token: invite }).eq("token", data.token);
    await supabase.from("waitlist_invites").update({ status: "in_progress" }).eq("token", invite).eq("status", "unused");
  }
  return json(data);
});
