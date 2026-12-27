// Supabase Edge Function — e-mail de lançamento para a waitlist, com o link pessoal (token) de cada pessoa.
// NÃO envia nada sozinha. Exige o cabeçalho x-hook-secret (LAUNCH_SECRET) e um modo explícito:
//   POST {"mode":"dry"}                       → só conta (pt/en pendentes), não envia
//   POST {"mode":"test","to":"a@b.com","lang":"pt"} → envia 1 e-mail de teste (token fictício, não marca nada)
//   POST {"mode":"send","limit":100}          → envia até `limit` convites com sent_at nulo e marca sent_at
// Deploy:  supabase functions deploy waitlist-launch --no-verify-jwt

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const RESEND_KEY = Deno.env.get("RESEND_API_KEY");
const HOOK_SECRET = Deno.env.get("LAUNCH_SECRET");
const MAIL_FROM = Deno.env.get("MAIL_FROM") ?? "The Chair Ultra <hello@thechairultra.com>";
const REPLY_TO = Deno.env.get("MAIL_REPLY_TO") ?? "hello@thechairultra.com";
const REG = "https://waitlist.thechairultra.com/register.html";
const SITE = "https://thechairultra.com";

type Lang = "en" | "pt";
const COPY = {
  en: {
    subject: "thechair.24 | Your tickets are live",
    cta: "SIGN UP FOR THECHAIR.24",
    p: [
      "The moment we’ve all been waiting for is here.",
      "<b>Tickets for thechair.24 are now live!</b>",
      "As a member of our waitlist, you get exclusive access 24 hours before general admission, along with a special Christmas gift: <b>5% off your registration until tomorrow, December 27, at 10:00 AM (Lisbon time).</b>",
    ],
    after: "See you on the start line.",
    footer: `You're receiving this email because you joined the thechair.24 waitlist. This link is personal, please don't share it.<br />Questions? Just reply to this email. · The Chair Ultra · Lisbon, Portugal`,
  },
  pt: {
    subject: "thechair.24 | Os teus bilhetes já estão disponíveis",
    cta: "INSCREVE-TE NO THECHAIR.24",
    p: [
      "O momento por que todos esperávamos chegou.",
      "<b>As inscrições para o thechair.24 já estão abertas!</b>",
      "Enquanto membro da nossa waitlist, tens acesso exclusivo 24 horas antes da abertura ao público geral, juntamente com uma oferta especial de Natal: <b>5% de desconto na tua inscrição até amanhã, dia 27 de dezembro, às 10h00 (hora de Lisboa).</b>",
    ],
    after: "Vemo-nos na linha de partida.",
    footer: `Recebeste este e-mail porque te juntaste à waitlist do thechair.24. Este link é pessoal, não o partilhes.<br />Dúvidas? Responde a este e-mail. · The Chair Ultra · Lisboa, Portugal`,
  },
} as const;

const IMG = "https://exxqaluncgpzbopeikdh.supabase.co/storage/v1/object/public/email";
const REM = {
  en: { subject: "Last hours to get 5% off", alt: "There’s still time to secure your spot at thechair.24! As a member of our waitlist, you have exclusive access to registration and 5% off your ticket. This discount is only available until tomorrow, December 27, at 10:00 AM (Lisbon time), when registration opens to the general public. Make the most of this opportunity before it’s gone! SIGN UP FOR THECHAIR.24. See you on the start line. Redefine your distance." },
  pt: { subject: "Últimas horas para aproveitar 5% de desconto", alt: "Ainda vais a tempo de garantir o teu lugar no thechair.24! Enquanto membro da nossa waitlist, tens acesso exclusivo às inscrições e a 5% de desconto. Este desconto só está disponível até amanhã, dia 27 de dezembro, às 10h00 (hora de Lisboa), quando as inscrições abrem ao público geral. Aproveita esta oportunidade antes que termine! INSCREVE-TE NO THECHAIR.24. Vemo-nos na linha de partida. Redefine your distance." },
} as const;
function html(lang: Lang, link: string, rem = false): string {
  const c = COPY[lang];
  const alt = rem ? REM[lang].alt : c.p.map((x) => x.replace(/<[^>]+>/g, "")).join(" ") + " " + c.cta + ". " + c.after;
  const img = rem ? "reminder" : "launch";
  const subj = rem ? REM[lang].subject : c.subject;
  // corpo = imagem (o Gmail no telemóvel inverte cores de texto, nunca de imagens)
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="color-scheme" content="only dark" /><meta name="supported-color-schemes" content="dark" /><title>${subj}</title>
<style>html,body{margin:0!important;padding:0!important;background:#000!important}</style></head>
<body bgcolor="#000000" style="margin:0;padding:0;background:#000000;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#000000"><tr><td align="center" bgcolor="#000000" style="background:#000000;">
<a href="${link}" style="display:block;max-width:600px;text-decoration:none;"><img src="${IMG}/${img}-${lang}-v1.png" alt="${alt}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;background:#000000;color:#f1f0ea;font-family:Helvetica,Arial,sans-serif;font-size:16px;" /></a>
</td></tr></table></body></html>`;
}
function htmlOld(lang: Lang, link: string): string {
  const c = COPY[lang];
  const ps = c.p.map((x) => `<p style="margin:0 0 20px;font-size:17px;line-height:1.6;color:#f1f0ea;">${x}</p>`).join("");
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="color-scheme" content="only dark" /><title>${c.subject}</title></head>
<body bgcolor="#000000" style="margin:0;padding:0;background:#000000;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#000000"><tr><td align="center" style="padding:40px 20px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;font-family:Helvetica,Arial,sans-serif;">
<tr><td style="padding-bottom:28px;font-size:30px;font-weight:800;letter-spacing:-.03em;color:#f1f0ea;">thechair<span style="color:#ebff00;font-style:italic;font-weight:400;">.24</span></td></tr>
<tr><td>${ps}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:30px 0;"><tr><td bgcolor="#ebff00" style="border-radius:999px;"><a href="${link}" style="display:inline-block;padding:16px 34px;font-size:14px;font-weight:700;letter-spacing:.08em;color:#000000;text-decoration:none;">${c.cta}</a></td></tr></table>
<p style="margin:0 0 6px;font-size:17px;line-height:1.6;color:#f1f0ea;">${c.after}</p>
<p style="margin:0 0 36px;font-size:17px;line-height:1.6;color:#ebff00;font-style:italic;">Redefine your distance.</p>
<p style="margin:0;font-size:12px;line-height:1.6;color:#8a8984;">${c.footer}</p>
</td></tr></table></td></tr></table></body></html>`;
}

const text = (lang: Lang, link: string, rem = false) => {
  const c = COPY[lang];
  if (rem) return `${REM[lang].alt.replace(c.cta + ".", c.cta + ": " + link + "\n")}`;
  return `${c.p.map((x) => x.replace(/<[^>]+>/g, "")).join("\n\n")}\n\n${c.cta}: ${link}\n\n${c.after}\n\nRedefine your distance.`;
};

const mail = (to: string, lang: Lang, token: string, rem = false) => {
  const link = `${REG}?w=${token}`;
  return { from: MAIL_FROM, to: [to], reply_to: REPLY_TO, subject: rem ? REM[lang].subject : COPY[lang].subject, html: html(lang, link, rem), text: text(lang, link, rem) };
};
const out = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

// Lembrete: só unused/in_progress, sem pagamento (por token ou email), reminder_sent_at nulo
async function reminderAudience(limit?: number) {
  const { data: paid } = await supabase.from("registrations").select("invite_token,buyer_email").not("paid_at", "is", null);
  const pt = new Set((paid ?? []).map((r) => r.invite_token).filter(Boolean));
  const pe = new Set((paid ?? []).map((r) => String(r.buyer_email ?? "").trim().toLowerCase()));
  const { data } = await supabase.from("waitlist_invites").select("token,email,lang,status").in("status", ["unused", "in_progress"]).is("reminder_sent_at", null).order("created_at");
  const rows = (data ?? []).filter((x) => !pt.has(x.token) && !pe.has(String(x.email).trim().toLowerCase()));
  return limit ? rows.slice(0, limit) : rows;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return out({ error: "method" }, 405);
  if (!HOOK_SECRET || req.headers.get("x-hook-secret") !== HOOK_SECRET) return out({ error: "unauthorized" }, 401);
  if (!RESEND_KEY) return out({ error: "RESEND_API_KEY missing" }, 500);
  const b = await req.json().catch(() => ({}));

  if (b.campaign === "reminder") {
    if (b.mode === "dry") {
      const a = await reminderAudience();
      const n = (l: string, st: string) => a.filter((x) => x.lang === l && x.status === st).length;
      return out({ campaign: "reminder", total: a.length, pt: a.filter((x) => x.lang === "pt").length, en: a.filter((x) => x.lang === "en").length, pt_unused: n("pt", "unused"), pt_in_progress: n("pt", "in_progress"), en_unused: n("en", "unused"), en_in_progress: n("en", "in_progress") });
    }
    if (b.mode === "test") {
      if (typeof b.to !== "string" || !b.to.includes("@")) return out({ error: "to" }, 400);
      const lang: Lang = b.lang === "pt" ? "pt" : "en";
      const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(mail(b.to, lang, "00000000-0000-0000-0000-000000000000", true)) });
      return out({ campaign: "reminder", mode: "test", status: r.status, body: await r.json().catch(() => null) });
    }
    if (b.mode === "send") {
      const limit = Math.min(Math.max(Number(b.limit) || 50, 1), 100);
      const rows = await reminderAudience(limit);
      if (!rows.length) return out({ campaign: "reminder", sent: 0, left: 0 });
      const r = await fetch("https://api.resend.com/emails/batch", { method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(rows.map((x) => mail(x.email, x.lang === "pt" ? "pt" : "en", x.token, true))) });
      if (!r.ok) return out({ campaign: "reminder", status: r.status, body: await r.json().catch(() => null) }, 502);
      await supabase.from("waitlist_invites").update({ reminder_sent_at: new Date().toISOString() }).in("token", rows.map((x) => x.token));
      return out({ campaign: "reminder", sent: rows.length, left: (await reminderAudience()).length });
    }
  }

  if (b.mode === "dry") {
    const { data } = await supabase.from("waitlist_invites").select("lang, sent_at");
    const pend = (data ?? []).filter((x) => !x.sent_at);
    return out({ mode: "dry", total: data?.length ?? 0, pending_pt: pend.filter((x) => x.lang === "pt").length, pending_en: pend.filter((x) => x.lang === "en").length, sent: (data ?? []).length - pend.length });
  }

  if (b.mode === "test") {
    if (typeof b.to !== "string" || !b.to.includes("@")) return out({ error: "to" }, 400);
    const lang: Lang = b.lang === "pt" ? "pt" : "en";
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(mail(b.to, lang, "00000000-0000-0000-0000-000000000000")) });
    return out({ mode: "test", status: r.status, body: await r.json().catch(() => null) });
  }

  if (b.mode === "send") {
    const limit = Math.min(Math.max(Number(b.limit) || 50, 1), 100);
    const { data: rows, error } = await supabase.from("waitlist_invites").select("token,email,lang").is("sent_at", null).order("created_at").limit(limit);
    if (error) return out({ error: error.message }, 500);
    if (!rows?.length) return out({ mode: "send", sent: 0, left: 0 });
    const r = await fetch("https://api.resend.com/emails/batch", { method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(rows.map((x) => mail(x.email, x.lang === "pt" ? "pt" : "en", x.token))) });
    if (!r.ok) return out({ mode: "send", status: r.status, body: await r.json().catch(() => null) }, 502);
    await supabase.from("waitlist_invites").update({ sent_at: new Date().toISOString() }).in("token", rows.map((x) => x.token));
    const { count } = await supabase.from("waitlist_invites").select("token", { count: "exact", head: true }).is("sent_at", null);
    return out({ mode: "send", sent: rows.length, left: count });
  }
  return out({ error: "mode (dry|test|send)" }, 400);
});
