// Supabase Edge Function — prazo de 72 h para completar equipas (duos/crews).
// Corre de 15 em 15 minutos (pg_cron + pg_net). Para cada equipa paga e incompleta:
//  - a cada 24 h desde o pagamento, envia um lembrete a quem ainda não completou (e ao capitão);
//  - passado o prazo (team_deadline), reembolsa o pagamento na Stripe, liberta o lugar e avisa a equipa.
// Só aceita pedidos com o cabeçalho x-cron-secret certo.
//
// Deploy:  supabase functions deploy team-deadline --no-verify-jwt
// Secrets: CRON_SECRET, REG_STRIPE_SECRET_KEY, RESEND_API_KEY (opcionais: MAIL_FROM, MAIL_BCC)

import Stripe from "https://esm.sh/stripe@16?target=denonext";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const stripe = new Stripe(Deno.env.get("REG_STRIPE_SECRET_KEY")!, { apiVersion: "2024-06-20" });
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CRON_SECRET = Deno.env.get("CRON_SECRET");
const RESEND_KEY = Deno.env.get("RESEND_API_KEY");
const MAIL_FROM = Deno.env.get("MAIL_FROM") ?? "The Chair Ultra <hello@thechairultra.com>";
const SITE = "https://waitlist.thechairultra.com";
const NAMES: Record<string, string> = { solo: ".solo", duo: ".duos", crew4: ".crews" };
const HOUR = 3600e3;

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const fmt = (d: Date, lang: string) => d.toLocaleString(lang === "pt" ? "pt-PT" : "en-GB", { day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" });

const COPY = {
  en: {
    remSubject: (h: number) => `${h} hours left to complete your team — thechair.24`,
    remTitle: "Your team isn't complete yet.",
    remMate: (cap: string, left: string) => `${cap || "Your team captain"} registered you in a team for thechair.24, but your details are still missing. Complete your registration before ${left}, otherwise the team loses its place.`,
    remCap: (names: string, left: string) => `Still missing: ${names}. Your team has until ${left} to complete the registration, otherwise the place is released and your payment is refunded.`,
    btn: "Complete my registration",
    foot: "This link is personal: don't share it. Questions? Just reply to this email.",
    expSubject: "Your team lost its place — thechair.24",
    expTitle: "The deadline has passed.",
    expText: "Your team didn't complete the registration within 72 hours, so the place was released and the payment has been refunded in full. It can take a few days to show on your statement. You're welcome to register again if there are places left.",
    expFoot: "Questions? Just reply to this email.",
    doneSubject: "Congratulations, your team is registered — thechair.24",
    doneTitle: "Congratulations!",
    doneText: (team: string) => `Your team${team ? ` ${team}` : ""} is registered for thechair.24. Everyone has filled in their details and accepted the waiver. See you at the start line.`,
  },
  pt: {
    remSubject: (h: number) => `Faltam ${h} horas para completar a equipa — thechair.24`,
    remTitle: "A tua equipa ainda não está completa.",
    remMate: (cap: string, left: string) => `${cap || "O capitão da tua equipa"} inscreveu-te numa equipa do thechair.24, mas ainda faltam os teus dados. Completa a inscrição até ${left}, senão a equipa perde o lugar.`,
    remCap: (names: string, left: string) => `Ainda falta: ${names}. A equipa tem até ${left} para completar a inscrição, senão o lugar é libertado e o pagamento é reembolsado.`,
    btn: "Completar a minha inscrição",
    foot: "Este link é pessoal: não o partilhes. Dúvidas? Responde a este email.",
    expSubject: "A tua equipa perdeu o lugar — thechair.24",
    expTitle: "O prazo terminou.",
    expText: "A equipa não completou a inscrição nas 72 horas, por isso o lugar foi libertado e o pagamento foi reembolsado na totalidade. Pode demorar alguns dias a aparecer no extrato. Podes inscrever-te outra vez, se ainda houver vagas.",
    expFoot: "Dúvidas? Responde a este email.",
    doneSubject: "Parabéns, a tua equipa está inscrita — thechair.24",
    doneTitle: "Parabéns!",
    doneText: (team: string) => `A tua equipa${team ? ` ${team}` : ""} foi inscrita no thechair.24. Todos preencheram os dados e aceitaram o termo de responsabilidade. Vemo-nos na partida.`,
  },
} as const;

function shell(title: string, body: string, foot: string) {
  return `<div style="background:#000;padding:40px 16px"><div style="font-family:Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;background:#0a0a0a;color:#f1f0ea;padding:48px 36px;border:1px solid #262626">
    <p style="margin:0 0 36px;font-size:18px;font-weight:700;letter-spacing:-.02em">thechair<span style="color:#ebff00">.24</span></p>
    <h1 style="margin:0 0 20px;font-size:28px;line-height:1.1;font-weight:700">${title}</h1>${body}
    <p style="margin:32px 0 0;font-size:12px;line-height:1.7;color:#8a8984">${foot}</p></div></div>`;
}

async function mail(to: string, subject: string, html: string, text: string) {
  if (!RESEND_KEY) { console.warn("RESEND_API_KEY em falta"); return false; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: MAIL_FROM, to: [to], reply_to: "hello@thechairultra.com", subject, html, text }),
  });
  if (!r.ok) console.error("Resend", r.status, await r.text());
  return r.ok;
}

type Ath = { id: string; email: string; first_name: string | null; last_name: string | null; signed_at: string | null; invite_token: string | null; position: number };

async function remind(reg: any, aths: Ath[], pending: Ath[]) {
  const c = COPY[reg.lang === "pt" ? "pt" : "en"];
  const left = new Date(reg.team_deadline);
  const hours = Math.max(1, Math.round((left.getTime() - Date.now()) / HOUR));
  const dl = fmt(left, reg.lang);
  const cap = aths.find((a) => a.position === 1);
  const capName = [cap?.first_name, cap?.last_name].filter(Boolean).join(" ");
  let ok = true;
  for (const a of pending) {
    if (!a.invite_token) continue;
    const link = `${SITE}/register.html?invite=${a.invite_token}`;
    const t = c.remMate(capName, dl);
    ok = (await mail(a.email, c.remSubject(hours),
      shell(c.remTitle, `<p style="margin:0 0 28px;font-size:16px;line-height:1.7;color:#c9c8c3">${esc(t)}</p><p style="margin:0"><a href="${esc(link)}" style="display:inline-block;background:#ebff00;color:#000;font-weight:700;font-size:14px;text-decoration:none;padding:16px 26px;border-radius:999px">${c.btn} →</a></p>`, c.foot),
      `${c.remTitle}\n\n${t}\n\n${link}`)) && ok;
  }
  if (reg.buyer_email) {
    const t = c.remCap(pending.map((a) => a.email).join(", "), dl);
    await mail(reg.buyer_email, c.remSubject(hours), shell(c.remTitle, `<p style="margin:0;font-size:16px;line-height:1.7;color:#c9c8c3">${esc(t)}</p>`, c.foot), `${c.remTitle}\n\n${t}`);
  }
  return ok;
}

async function expire(reg: any, aths: Ath[]) {
  // 1) reembolso na Stripe (idempotente); se falhar, tenta outra vez no próximo ciclo
  if (reg.stripe_payment_intent) {
    await stripe.refunds.create({ payment_intent: reg.stripe_payment_intent }, { idempotencyKey: "team-deadline-" + reg.stripe_payment_intent });
  } else {
    console.error("team-deadline: sem payment intent para reembolsar", reg.id);
    return;
  }
  // 2) liberta o lugar
  const { error } = await supabase.from("registrations")
    .update({ status: "refunded", refunded_at: new Date().toISOString(), team_expired_at: new Date().toISOString() })
    .eq("id", reg.id).eq("status", "paid");
  if (error) throw error;
  // 3) avisa a equipa toda
  const c = COPY[reg.lang === "pt" ? "pt" : "en"];
  const to = new Set<string>([reg.buyer_email, ...aths.map((a) => a.email)].filter(Boolean));
  for (const addr of to) await mail(addr, c.expSubject, shell(c.expTitle, `<p style="margin:0;font-size:16px;line-height:1.7;color:#c9c8c3">${esc(c.expText)}</p>`, c.expFoot), `${c.expTitle}\n\n${c.expText}`);
}

Deno.serve(async (req) => {
  if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) return new Response("Unauthorized", { status: 401 });

  const { data: regs, error } = await supabase.from("registrations")
    .select("id, buyer_first_name, buyer_email, lang, ticket_type, paid_at, team_deadline, team_reminders_sent, team_name, team_complete_sent_at, stripe_payment_intent, registration_athletes(id, email, first_name, last_name, signed_at, invite_token, position)")
    .eq("status", "paid").not("team_deadline", "is", null);
  if (error) { console.error(error); return new Response("db error", { status: 500 }); }

  const out = { checked: 0, reminded: 0, expired: 0, errors: 0 };
  for (const reg of regs ?? []) {
    const aths = ((reg as any).registration_athletes ?? []) as Ath[];
    const pending = aths.filter((a) => !a.signed_at);
    if (!pending.length) { // equipa completa: parabéns ao capitão (uma só vez)
      if (!(reg as any).team_complete_sent_at && reg.buyer_email) {
        const c = COPY[reg.lang === "pt" ? "pt" : "en"], tx = c.doneText(esc((reg as any).team_name ?? ""));
        const ok = await mail(reg.buyer_email, c.doneSubject, shell(c.doneTitle, `<p style="margin:0;font-size:16px;line-height:1.7;color:#c9c8c3">${tx}</p>`, c.expFoot), `${c.doneTitle}\n\n${tx.replace(/<[^>]+>/g, "")}`);
        if (ok) await supabase.from("registrations").update({ team_complete_sent_at: new Date().toISOString() }).eq("id", reg.id);
      }
      continue;
    }
    out.checked++;
    try {
      const now = Date.now();
      if (new Date(reg.team_deadline).getTime() <= now) {
        await expire(reg, aths); out.expired++;
      } else {
        const due = Math.floor((now - new Date(reg.paid_at).getTime()) / (24 * HOUR));
        if (due > reg.team_reminders_sent) {
          const sent = await remind(reg, aths, pending);
          if (sent) {
            await supabase.from("registrations").update({ team_reminders_sent: due }).eq("id", reg.id);
            out.reminded++;
          }
        }
      }
    } catch (e) { console.error("team-deadline", reg.id, e); out.errors++; }
  }
  return new Response(JSON.stringify({ ok: true, ...out }), { headers: { "Content-Type": "application/json" } });
});
