// Supabase Edge Function — cria a sessão de pagamento (Stripe Checkout Elements) de uma inscrição.
// Só aceita reservas ainda válidas e com os dados preenchidos (checkout_begin). O valor cobrado é o
// que ficou guardado na reserva; o IVA (taxa incluída no preço) aparece discriminado no checkout.
//
// Deploy:  supabase functions deploy create-checkout --no-verify-jwt
// Secrets: REG_STRIPE_SECRET_KEY, REG_STRIPE_PUBLISHABLE_KEY, REG_PRICE_SOLO, REG_PRICE_DUO, REG_PRICE_CREW4, REG_TAX_RATE
//          (para passar de teste a produção, basta trocar estes segredos e o REG_STRIPE_WEBHOOK_SECRET)

import Stripe from "https://esm.sh/stripe@16?target=denonext";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const stripe = new Stripe((Deno.env.get("STRIPE_SECRET_KEY") ?? Deno.env.get("REG_STRIPE_SECRET_KEY"))!, { apiVersion: "2026-11-18.endive" });
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const PUBLISHABLE_KEY = (Deno.env.get("STRIPE_PUBLISHABLE_KEY") ?? Deno.env.get("REG_STRIPE_PUBLISHABLE_KEY"));
const TAX_RATE = Deno.env.get("REG_TAX_RATE");
const PRICES: Record<string, string | undefined> = {
  solo: Deno.env.get("REG_PRICE_SOLO"),
  duo: Deno.env.get("REG_PRICE_DUO"),
  crew4: Deno.env.get("REG_PRICE_CREW4"),
};

// Para onde a Stripe devolve a pessoa quando o método de pagamento obriga a sair da página.
const SITE = "https://waitlist.thechairultra.com";
const ORIGINS = [/^https:\/\/waitlist\.thechairultra\.com$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/, /^https:\/\/thechairultra[a-z0-9-]*\.vercel\.app$/];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);

  const b = await req.json().catch(() => null);
  if (!b || typeof b.token !== "string" || !UUID.test(b.token)) return json({ ok: false, error: "invalid" }, 400);

  const { data: reg, error } = await supabase.rpc("checkout_begin", { p_token: b.token });
  if (error) {
    console.error("checkout_begin", error);
    return json({ ok: false, error: "server" }, 500);
  }
  if (!reg?.ok) return json(reg ?? { ok: false, error: "server" });

  const priceId = PRICES[reg.ticket_type];
  if (!priceId || !PUBLISHABLE_KEY) {
    console.error("missing Stripe configuration for", reg.ticket_type);
    return json({ ok: false, error: "config" }, 500);
  }

  try {
    // Só pode haver uma sessão paga por inscrição: fecha a anterior antes de abrir outra.
    if (reg.stripe_session_id) {
      const old = await stripe.checkout.sessions.retrieve(reg.stripe_session_id).catch(() => null);
      if (old?.status === "complete") return json({ ok: false, error: "processing" });
      if (old?.status === "open") await stripe.checkout.sessions.expire(old.id).catch(() => {});
    }

    // Usa o preço do Stripe se coincidir com o valor da reserva; se o preço foi mudado no dashboard,
    // cobra o valor da reserva no mesmo produto.
    const basePrice = await stripe.prices.retrieve(priceId);
    const prodId = typeof basePrice.product === "string" ? basePrice.product : basePrice.product.id;
    const active = await stripe.prices.list({ product: prodId, active: true, currency: "eur", type: "one_time", limit: 20 });
    const price = active.data.sort((a, b) => b.created - a.created)[0] ?? basePrice;
    const tax_rates = TAX_RATE ? [TAX_RATE] : undefined;
    // IVA tem de ser a taxa de 23 % *incluída* no preço; se estiver como "exclusiva" a Stripe somava 23 % ao preço.
    if (TAX_RATE) {
      const tr = await stripe.taxRates.retrieve(TAX_RATE);
      if (!tr.inclusive || !tr.active || Number(tr.percentage) !== 23) {
        console.error("REG_TAX_RATE tem de ser 23 % incluída e ativa", { inclusive: tr.inclusive, active: tr.active, pct: tr.percentage });
        return json({ ok: false, error: "config" }, 500);
      }
    }
    // O preço do Stripe manda: se a reserva tinha outro valor, alinha-a antes de cobrar.
    if (price.currency === "eur" && price.unit_amount != null && price.unit_amount !== reg.price_cents) {
      const { error: pe } = await supabase.from("registrations").update({ price_cents: price.unit_amount }).eq("id", reg.id);
      if (pe) console.error("sync reservation price", pe);
      reg.price_cents = price.unit_amount;
    }
    const item: Stripe.Checkout.SessionCreateParams.LineItem = { price: price.id, quantity: 1, tax_rates };

    // Early bird: cupão em % sobre o total, só se ainda for válido no Stripe.
    let coupon: string | undefined;
    let expected = price.unit_amount;
    const cid = Deno.env.get("REG_COUPON");
    if (cid && price.unit_amount != null) {
      const c = await stripe.coupons.retrieve(cid).catch(() => null);
      if (c?.valid && c.percent_off) {
        coupon = c.id;
        expected = price.unit_amount - Math.round(price.unit_amount * c.percent_off / 100);
      }
    }

    // O preço do Stripe já é o final (preço c/ IVA + 3% de taxa de administração): não se soma nada.

    const origin = req.headers.get("origin") ?? "";
    const base = ORIGINS.some((r) => r.test(origin)) ? origin : SITE;

    const session = await stripe.checkout.sessions.create({
      ui_mode: "elements",
      mode: "payment",
      line_items: [item],
      ...(coupon ? { discounts: [{ coupon }] } : {}),
      automatic_tax: { enabled: false }, // o IVA vem só da taxa fixa REG_TAX_RATE (incluída no preço)
      customer_email: reg.email,
      client_reference_id: reg.id,
      metadata: { registration_id: reg.id, ticket_type: reg.ticket_type, site: base },
      payment_intent_data: { metadata: { registration_id: reg.id, ticket_type: reg.ticket_type } },
      locale: reg.lang === "pt" ? "pt" : "en",
      return_url: `${base}/register.html?paid={CHECKOUT_SESSION_ID}`,
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60, // mínimo que a Stripe aceita; o lugar é gerido pela nossa reserva
    });

    // Segurança: o total cobrado tem de ser exatamente o preço (IVA e taxa já incluídos). Se não for, não deixa pagar.
    if (expected != null && Math.abs((session.amount_total ?? 0) - expected) > 1) {
      console.error("total diferente do esperado", { total: session.amount_total, expected, price: price.unit_amount });
      await stripe.checkout.sessions.expire(session.id).catch(() => {});
      return json({ ok: false, error: "config" }, 500);
    }

    const { error: upErr } = await supabase.from("registrations").update({ stripe_session_id: session.id }).eq("id", reg.id);
    if (upErr) console.error("store session id", upErr);

    return json({ ok: true, client_secret: session.client_secret, publishable_key: PUBLISHABLE_KEY });
  } catch (e) {
    console.error("stripe", e);
    return json({ ok: false, error: "stripe", detail: String((e as Error).message ?? e) }, 502);
  }
});
