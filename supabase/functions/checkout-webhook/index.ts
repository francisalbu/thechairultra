// Supabase Edge Function — recebe os webhooks da Stripe das inscrições thechair.24.
// A assinatura é verificada: pedidos forjados são rejeitados.
// Pagamento confirmado -> confirm_payment (base de dados) -> e-mail de confirmação.
// Se o pagamento chegar e já não houver vaga (ou for um segundo pagamento da mesma inscrição), é reembolsado.
//
// Deploy:  supabase functions deploy checkout-webhook --no-verify-jwt
// Secrets: REG_STRIPE_SECRET_KEY, REG_STRIPE_WEBHOOK_SECRET, RESEND_API_KEY (opcionais: MAIL_FROM, MAIL_BCC)
// Eventos: checkout.session.completed, checkout.session.async_payment_succeeded, charge.refunded

import Stripe from "https://esm.sh/stripe@16?target=denonext";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const stripe = new Stripe(Deno.env.get("REG_STRIPE_SECRET_KEY")!, { apiVersion: "2024-06-20" });
const WEBHOOK_SECRET = Deno.env.get("REG_STRIPE_WEBHOOK_SECRET")!;
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const RESEND_KEY = Deno.env.get("RESEND_API_KEY");
const MAIL_FROM = Deno.env.get("MAIL_FROM") ?? "The Chair Ultra <hello@thechairultra.com>";
const MAIL_BCC = Deno.env.get("MAIL_BCC"); // opcional: cópia de cada confirmação
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAMES: Record<string, string> = { solo: ".solo", duo: ".duos", crew4: ".crews" };

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const money = (cents: number) => (cents / 100).toFixed(cents % 100 ? 2 : 0).replace(".", ",") + " €";

// ---------- E-mails ----------
const COPY = {
  en: {
    okSubject: "You're in — thechair.24",
    okTitle: (n: string) => `You're in${n ? ", " + n : ""}.`,
    okText: "Your registration for thechair.24 is confirmed. See you on the start line on April 10th 2027, in Lisbon.",
    entry: "Entry", athletes: "Athletes", paid: "Paid", receipt: "View your receipt",
    okFoot: "We'll email you the race details closer to the date. Questions? Just reply to this email.",
    refSubject: "thechair.24 — payment refunded",
    refTitle: "We couldn't confirm your registration",
    refText: (t: string) => `The last place in ${t} was taken before your payment went through, so we couldn't confirm your registration. You've been refunded in full; it can take a few days to show on your statement.`,
    refFoot: "Questions? Just reply to this email.",
    men: "Men", women: "Women", mixed: "Mixed",
  },
  pt: {
    okSubject: "Estás dentro — thechair.24",
    okTitle: (n: string) => `Estás dentro${n ? ", " + n : ""}.`,
    okText: "A tua inscrição no thechair.24 está confirmada. Vemo-nos na partida a 10 de abril de 2027, em Lisboa.",
    entry: "Inscrição", athletes: "Atletas", paid: "Pago", receipt: "Ver o recibo",
    okFoot: "Enviamos-te os detalhes da prova mais perto da data. Dúvidas? Responde a este email.",
    refSubject: "thechair.24 — pagamento reembolsado",
    refTitle: "Não conseguimos confirmar a tua inscrição",
    refText: (t: string) => `A última vaga em ${t} foi ocupada antes de o teu pagamento ser concluído, por isso não conseguimos confirmar a tua inscrição. Foste reembolsado na totalidade; pode demorar alguns dias a aparecer no extrato.`,
    refFoot: "Dúvidas? Responde a este email.",
    men: "Masculino", women: "Feminino", mixed: "Misto",
  },
} as const;

function shell(title: string, body: string, foot: string) {
  return `<div style="background:#000;padding:40px 16px">
  <div style="font-family:Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;background:#0a0a0a;color:#f1f0ea;padding:48px 36px;border:1px solid #262626">
    <p style="margin:0 0 36px;font-size:18px;font-weight:700;letter-spacing:-.02em;color:#f1f0ea">thechair<span style="color:#ebff00">.24</span></p>
    <h1 style="margin:0 0 20px;font-size:30px;line-height:1.1;font-weight:700;letter-spacing:-.01em;color:#f1f0ea">${title}</h1>
    ${body}
    <p style="margin:32px 0 0;font-size:12px;line-height:1.7;color:#8a8984">${foot}</p>
  </div></div>`;
}

async function sendEmail(regId: string, kind: "confirmed" | "refunded") {
  if (!RESEND_KEY) { console.warn("RESEND_API_KEY em falta — e-mail não enviado"); return; }
  const { data: r } = await supabase.from("registrations")
    .select("buyer_first_name, buyer_email, lang, ticket_type, men, women, price_cents, amount_paid_cents, receipt_url, confirmation_sent_at")
    .eq("id", regId).maybeSingle();
  if (!r?.buyer_email) { console.warn("registration without email", regId); return; }
  if (kind === "confirmed" && r.confirmation_sent_at) return;

  const c = COPY[r.lang === "pt" ? "pt" : "en"];
  const type = NAMES[r.ticket_type] ?? r.ticket_type;
  let subject: string, html: string, text: string;

  if (kind === "confirmed") {
    const { data: aths } = await supabase.from("registration_athletes").select("first_name, last_name, position").eq("registration_id", regId).order("position");
    const names = (aths ?? []).map((a) => `${a.first_name} ${a.last_name}`);
    const division = r.women === 0 ? c.men : r.men === 0 ? c.women : c.mixed;
    const amount = money(r.amount_paid_cents ?? r.price_cents);
    const receipt = typeof r.receipt_url === "string" && r.receipt_url.startsWith("https://") ? r.receipt_url : null;
    const row = "padding:13px 0;border-top:1px solid #262626;font-size:14px;";
    const label = "color:#8a8984;letter-spacing:.12em;text-transform:uppercase;font-size:11px;vertical-align:top;";
    subject = c.okSubject;
    html = shell(esc(c.okTitle(r.buyer_first_name ?? "")), `
    <p style="margin:0 0 28px;font-size:16px;line-height:1.7;color:#c9c8c3">${c.okText}</p>
    <table style="width:100%;border-collapse:collapse;border-bottom:1px solid #262626">
      <tr><td style="${row}${label}">${c.entry}</td><td style="${row}text-align:right;color:#f1f0ea">${esc(type)} · ${division}</td></tr>
      <tr><td style="${row}${label}">${c.athletes}</td><td style="${row}text-align:right;color:#f1f0ea">${names.map(esc).join("<br />")}</td></tr>
      <tr><td style="${row}${label}">${c.paid}</td><td style="${row}text-align:right;color:#f1f0ea">${amount}</td></tr>
    </table>
    ${receipt ? `<p style="margin:24px 0 0;font-size:14px"><a href="${esc(receipt)}" style="color:#ebff00;text-decoration:none">${c.receipt} →</a></p>` : ""}`, c.okFoot);
    text = `${c.okTitle(r.buyer_first_name ?? "")}\n\n${c.okText}\n\n${c.entry}: ${type} · ${division}\n${c.athletes}: ${names.join(", ")}\n${c.paid}: ${amount}\n${receipt ? c.receipt + ": " + receipt + "\n" : ""}\n${c.okFoot}`;
  } else {
    subject = c.refSubject;
    html = shell(c.refTitle, `<p style="margin:0;font-size:16px;line-height:1.7;color:#c9c8c3">${esc(c.refText(type))}</p>`, c.refFoot);
    text = `${c.refTitle}\n\n${c.refText(type)}\n\n${c.refFoot}`;
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: MAIL_FROM, to: [r.buyer_email], ...(MAIL_BCC ? { bcc: [MAIL_BCC] } : {}), reply_to: "hello@thechairultra.com", subject, html, text }),
  });
  if (!res.ok) { console.error("Resend error", res.status, await res.text()); return; }
  if (kind === "confirmed") await supabase.from("registrations").update({ confirmation_sent_at: new Date().toISOString() }).eq("id", regId);
}

// ---------- Pagamento concluído ----------
async function onPaid(s: Stripe.Checkout.Session, livemode: boolean) {
  if (s.payment_status !== "paid") return;
  const regId = s.metadata?.registration_id ?? s.client_reference_id ?? "";
  if (!UUID.test(regId)) { console.warn("session without registration", s.id); return; }

  const piId = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id ?? null;
  let method: string | null = null, receipt: string | null = null;
  if (piId) {
    try {
      const pi = await stripe.paymentIntents.retrieve(piId, { expand: ["latest_charge"] });
      const ch = pi.latest_charge as Stripe.Charge | null;
      method = ch?.payment_method_details?.type ?? null;
      receipt = ch?.receipt_url ?? null;
    } catch (e) { console.warn("payment intent retrieve failed", e); }
  }

  const { data, error } = await supabase.rpc("confirm_payment", {
    p_registration: regId, p_session: s.id, p_payment_intent: piId, p_amount: s.amount_total ?? 0,
    p_method: method, p_receipt: receipt, p_livemode: livemode,
  });
  if (error) throw error;
  if (!data?.ok) { console.warn("confirm_payment", data, s.id); return; }

  if (data.result === "paid") {
    await sendEmail(regId, "confirmed");
  } else if (data.result === "no_place" || data.result === "duplicate") {
    if (!piId) throw new Error(`${data.result}: no payment intent to refund (session ${s.id})`);
    await stripe.refunds.create({ payment_intent: piId, ...(data.result === "duplicate" ? { reason: "duplicate" as const } : {}) }, { idempotencyKey: "refund-" + piId });
    if (data.result === "no_place") {
      const { error: upErr } = await supabase.from("registrations").update({
        status: "refunded", refunded_at: new Date().toISOString(), stripe_session_id: s.id, stripe_payment_intent: piId,
        amount_paid_cents: s.amount_total ?? 0, payment_method: method, livemode,
      }).eq("id", regId);
      if (upErr) throw upErr;
      await sendEmail(regId, "refunded");
    }
  }
}

// ---------- Reembolso total feito na Stripe: liberta o lugar ----------
async function onRefunded(c: Stripe.Charge) {
  const pi = typeof c.payment_intent === "string" ? c.payment_intent : c.payment_intent?.id;
  if (!pi || c.amount_refunded < c.amount) return;
  const { error } = await supabase.from("registrations")
    .update({ status: "refunded", refunded_at: new Date().toISOString() })
    .eq("stripe_payment_intent", pi).eq("status", "paid");
  if (error) throw error;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const sig = req.headers.get("stripe-signature");
  if (!sig) return new Response("Missing signature", { status: 400 });

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(await req.text(), sig, WEBHOOK_SECRET);
  } catch (err) {
    console.error("Invalid signature", err);
    return new Response("Invalid signature", { status: 400 });
  }

  // Log + idempotência (a Stripe pode reenviar o mesmo evento)
  const { data: seen } = await supabase.from("stripe_events").select("processed").eq("id", event.id).maybeSingle();
  if (seen?.processed) return json({ received: true, duplicate: true });
  await supabase.from("stripe_events").upsert({ id: event.id, type: event.type, payload: event as unknown as Record<string, unknown> });

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await onPaid(event.data.object as Stripe.Checkout.Session, event.livemode);
        break;
      case "charge.refunded":
        await onRefunded(event.data.object as Stripe.Charge);
        break;
    }
    await supabase.from("stripe_events").update({ processed: true, error: null }).eq("id", event.id);
    return json({ received: true });
  } catch (err) {
    console.error(err);
    await supabase.from("stripe_events").update({ error: String(err) }).eq("id", event.id);
    return new Response("Handler error", { status: 500 });
  }
});
