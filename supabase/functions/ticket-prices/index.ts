// Supabase Edge Function — devolve os preços dos bilhetes lidos do Stripe (fonte de verdade)
// e sincroniza public.ticket_types.price_cents, para que as reservas usem o mesmo valor.
//
// Deploy:  supabase functions deploy ticket-prices --no-verify-jwt
// Secrets: REG_STRIPE_SECRET_KEY, REG_PRICE_SOLO, REG_PRICE_DUO, REG_PRICE_CREW4

import Stripe from "https://esm.sh/stripe@16?target=denonext";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const stripe = new Stripe((Deno.env.get("STRIPE_SECRET_KEY") ?? Deno.env.get("REG_STRIPE_SECRET_KEY"))!, { apiVersion: "2026-11-18.endive" });
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const PRICES: Record<string, string | undefined> = {
  solo: Deno.env.get("REG_PRICE_SOLO"),
  duo: Deno.env.get("REG_PRICE_DUO"),
  crew4: Deno.env.get("REG_PRICE_CREW4"),
};

// O segredo aponta para um Price; usa o Price ativo mais recente (em EUR, pagamento único) do mesmo produto.
async function latestPrice(id: string) {
  const base = await stripe.prices.retrieve(id);
  const product = typeof base.product === "string" ? base.product : base.product.id;
  const list = await stripe.prices.list({ product, active: true, currency: "eur", type: "one_time", limit: 20 });
  return list.data.sort((a, b) => b.created - a.created)[0] ?? base;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "public, max-age=30" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const prices: Record<string, number> = {};
    for (const [code, id] of Object.entries(PRICES)) {
      if (!id) continue;
      const p = await latestPrice(id);
      if (!p || p.currency !== "eur" || p.unit_amount == null) continue;
      prices[code] = p.unit_amount;
      const { error } = await supabase.from("ticket_types").update({ price_cents: p.unit_amount }).eq("code", code);
      if (error) console.error("sync price", code, error);
    }
    let discount: { percent: number; name: string } | null = null;
    const cid = Deno.env.get("REG_COUPON");
    if (cid) {
      try {
        const c = await stripe.coupons.retrieve(cid);
        if (c.valid && c.percent_off) discount = { percent: c.percent_off, name: c.name ?? "Early bird" };
      } catch (e) { console.error("coupon", e); }
    }
    return json({ ok: true, prices, discount });
  } catch (e) {
    console.error("ticket-prices", e);
    return json({ ok: false, error: "stripe" }, 502);
  }
});
