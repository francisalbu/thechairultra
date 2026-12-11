// Fluxo de inscrição thechair.24: escolher bilhete → dados + personalização (documento + assinatura) → pagamento (ainda por ligar).
// Toda a lógica de stock e validação vive no Supabase (supabase/migrations/20261211000000_registrations.sql).
// Pré-visualização sem base de dados: http://localhost:8000/register.html?preview

const SUPABASE_URL = "https://exxqaluncgpzbopeikdh.supabase.co";
const SUPABASE_KEY = "sb_publishable_vxKOlEHNuY4ergTKLGWHwg_ZbgTzltC";
const TOKEN_KEY = "tc_reg_token";
// Anti-bot (Cloudflare Turnstile). Vazio = desligado. A chave secreta correspondente fica no Supabase (TURNSTILE_SECRET_KEY).
const TURNSTILE_SITE_KEY = "";
const NAMES = { solo: "solo", duo: "duos", crew4: "crews" };
// Documento que cada atleta tem de ler até ao fim e assinar. Muda a versão sempre que o PDF mudar.
const WAIVER = { url: new URL("waiver.pdf", import.meta.url).href, version: "draft" };
const PDFJS = new URL("vendor/pdfjs/", import.meta.url).href;

const S = {
  en: {
    when: "April 10th 2027 · Lisbon", s1: "Select tickets", s2: "Details", s3: "Payment", remaining: "Remaining time",
    pick: "Select a category", one: "1 runner", team: "Team of {n}", perTeam: "per team", soldout: "Sold out",
    division: "Category", men: "Men", women: "Women", mixed: "Mixed", howMany: "Women in the team: {w} · Men: {m}",
    cont: "Continue", loading: "Loading…",
    yours: "Your details", nameL: "Name", first: "First name", last: "Last name", emailL: "Your email address", email: "Email address",
    phoneL: "Your phone number", phone: "Phone number", prefix: "Country code", addrL: "Your address", street: "Street and house number", postal: "Postal code", city: "City", country: "Country",
    extra: "Additional information", extraSub: "The organizer needs more information from you.",
    privacy: "Privacy Policy confirmation", privacyD: "I hereby confirm the <a href=\"/privacy-policy\" target=\"_blank\" rel=\"noopener\">Privacy Policy</a> of The Chair Ultra.",
    terms: "Terms & Conditions confirmation", termsD: "I hereby confirm the Terms & Conditions of the event.",
    liab: "Liability of the ticket buyer", liabD: "I, as the ticket buyer, hereby confirm that I accept full liability for fulfilling the terms of the contract on behalf of all individuals included in my booking.",
    perso: "Who's running?", persoSub: "Add the details of each athlete on the start line. Every athlete has to sign the event waiver.",
    athlete: "Athlete {n}", runner: "Athlete", notPerso: "Details and signature missing", persoNow: "Add athlete", editP: "Edit",
    stp1: "Athlete details", pImp: "Use the details of the athlete who will actually run. Entries with wrong or incomplete information may not be accepted on race day.",
    gender: "Gender", male: "Male", female: "Female",
    tTerms: "Acknowledgment of ticket terms", tTermsD: "I confirm that I understand the terms of the ticket I have purchased, as set out in the Terms & Conditions of the event.",
    aEmail: "Athlete email address", aEmailH: "Please enter the email address of the athlete. For teams, each athlete needs an individual email address!",
    review: "Read it to the end to unlock the signature.", openDoc: "Read document", docRead: "Document read", again: "Open again", signHere: "Sign here", clear: "Clear",
    submit: "Save athlete", cancel: "Cancel", close: "Close",
    waiver: "Event waiver", scrollEnd: "Scroll to the end of the document to continue.", endReached: "You've reached the end of the document.", toSign: "Continue to sign", docFail: "The document couldn't be loaded. Close this window and try again.",
    overview: "Purchase overview", total: "Total",
    toPay: "Proceed to payment", change: "Change tickets",
    payT: "Payment", ticket: "Ticket", buyer: "Buyer", athletes: "Athletes",
    payNote: "<b>Preview mode.</b> Nothing is saved and the payment form doesn't load here.",
    edit: "Edit details",
    payLoad: "Loading secure payment…", retry: "Try again", e_pay: "We couldn't load the payment. Please try again.",
    confT: "Confirming your payment…", confP: "This usually takes a few seconds. Please don't close this page.",
    doneT: "You're in.", doneP: "Your registration is confirmed. We've sent the confirmation to {email}.", doneP2: "Your registration is confirmed. We've sent you a confirmation email.",
    slowT: "Payment received", slowP: "We're still confirming your registration. You'll get an email as soon as it's done.",
    refT: "Sold out while you were paying", refP: "The last place was taken before your payment went through. You've been refunded in full.",
    expT: "Time's up", expP: "Your reservation expired and the place was released. You can start again.", restart: "Start again",
    closedT: "Registrations aren't open yet", closedP: "Follow @thechairultra to know when they open.",
    e_required: "Please fill in the highlighted fields.", e_consent: "Please confirm the three statements to continue.", e_perso: "Add every athlete to continue.",
    e_duplicate_email: "Each athlete needs a different email address.", e_gender_mismatch: "The athletes' genders don't match the category you picked.",
    e_sold_out: "This category just sold out.", e_closed: "Registrations aren't open yet.", e_generic: "Something went wrong. Please try again.",
    e_rate_limited: "Too many attempts. Wait a few minutes and try again.", e_too_many_holds: "You already have reservations in progress. Finish one, or wait for them to expire.", e_captcha: "We couldn't confirm you're not a robot. Please try again.",
    p_required: "Please fill in the highlighted fields.", p_terms: "Please confirm the ticket terms.", p_sign: "Please read the document to the end and sign.",
  },
  pt: {
    when: "10 de abril de 2027 · Lisboa", s1: "Bilhetes", s2: "Dados", s3: "Pagamento", remaining: "Tempo restante",
    pick: "Escolhe a categoria", one: "1 atleta", team: "Equipa de {n}", perTeam: "por equipa", soldout: "Esgotado",
    division: "Escalão", men: "Masculino", women: "Feminino", mixed: "Misto", howMany: "Mulheres na equipa: {w} · Homens: {m}",
    cont: "Continuar", loading: "A carregar…",
    yours: "Os teus dados", nameL: "Nome", first: "Nome", last: "Apelido", emailL: "O teu email", email: "Email",
    phoneL: "O teu telemóvel", phone: "Número de telemóvel", prefix: "Indicativo", addrL: "A tua morada", street: "Rua e número", postal: "Código postal", city: "Localidade", country: "País",
    extra: "Informação adicional", extraSub: "A organização precisa de mais informação.",
    privacy: "Confirmação da Política de Privacidade", privacyD: "Confirmo a <a href=\"/privacy-policy\" target=\"_blank\" rel=\"noopener\">Política de Privacidade</a> do The Chair Ultra.",
    terms: "Confirmação dos Termos e Condições", termsD: "Confirmo os Termos e Condições do evento.",
    liab: "Responsabilidade de quem compra", liabD: "Como comprador, confirmo que assumo total responsabilidade pelo cumprimento dos termos do contrato em nome de todas as pessoas incluídas na minha inscrição.",
    perso: "Quem vai correr?", persoSub: "Adiciona os dados de cada atleta que vai estar na partida. Todos têm de assinar o termo de responsabilidade.",
    athlete: "Atleta {n}", runner: "Atleta", notPerso: "Faltam os dados e a assinatura", persoNow: "Adicionar atleta", editP: "Editar",
    stp1: "Dados do atleta", pImp: "Usa os dados do atleta que vai mesmo correr. Inscrições com informação errada ou incompleta podem não ser aceites no dia da prova.",
    gender: "Género", male: "Masculino", female: "Feminino",
    tTerms: "Aceitação das condições do bilhete", tTermsD: "Confirmo que compreendo as condições do bilhete que comprei, tal como estão nos Termos e Condições do evento.",
    aEmail: "Email do atleta", aEmailH: "Indica o email do atleta. Nas equipas, cada atleta precisa de um email próprio!",
    review: "Lê até ao fim para desbloquear a assinatura.", openDoc: "Ler documento", docRead: "Documento lido", again: "Abrir outra vez", signHere: "Assina aqui", clear: "Limpar",
    submit: "Guardar atleta", cancel: "Cancelar", close: "Fechar",
    waiver: "Termo de responsabilidade", scrollEnd: "Percorre o documento até ao fim para continuar.", endReached: "Chegaste ao fim do documento.", toSign: "Continuar para assinar", docFail: "Não foi possível carregar o documento. Fecha esta janela e tenta outra vez.",
    overview: "Resumo da compra", total: "Total",
    toPay: "Avançar para pagamento", change: "Mudar bilhetes",
    payT: "Pagamento", ticket: "Bilhete", buyer: "Comprador", athletes: "Atletas",
    payNote: "<b>Modo de pré-visualização.</b> Nada é guardado e o formulário de pagamento não é carregado aqui.",
    edit: "Editar dados",
    payLoad: "A carregar o pagamento seguro…", retry: "Tentar outra vez", e_pay: "Não foi possível carregar o pagamento. Tenta outra vez.",
    confT: "A confirmar o pagamento…", confP: "Costuma demorar uns segundos. Não feches esta página.",
    doneT: "Estás dentro.", doneP: "A tua inscrição está confirmada. Enviámos a confirmação para {email}.", doneP2: "A tua inscrição está confirmada. Enviámos-te um email de confirmação.",
    slowT: "Pagamento recebido", slowP: "Ainda estamos a confirmar a tua inscrição. Recebes um email assim que estiver feito.",
    refT: "Esgotou enquanto pagavas", refP: "A última vaga foi ocupada antes de o teu pagamento ser concluído. Foste reembolsado na totalidade.",
    expT: "O tempo acabou", expP: "A tua reserva expirou e o lugar foi libertado. Podes começar de novo.", restart: "Começar de novo",
    closedT: "As inscrições ainda não abriram", closedP: "Segue @thechairultra para saberes quando abrem.",
    e_required: "Preenche os campos assinalados.", e_consent: "Confirma as três declarações para continuar.", e_perso: "Adiciona todos os atletas para continuar.",
    e_duplicate_email: "Cada atleta precisa de um email diferente.", e_gender_mismatch: "Os géneros dos atletas não correspondem ao escalão escolhido.",
    e_sold_out: "Esta categoria acabou de esgotar.", e_closed: "As inscrições ainda não abriram.", e_generic: "Algo correu mal. Tenta outra vez.",
    e_rate_limited: "Demasiadas tentativas. Espera uns minutos e tenta outra vez.", e_too_many_holds: "Já tens reservas em curso. Termina uma, ou espera que expirem.", e_captcha: "Não conseguimos confirmar que não és um robô. Tenta outra vez.",
    p_required: "Preenche os campos assinalados.", p_terms: "Confirma as condições do bilhete.", p_sign: "Lê o documento até ao fim e assina.",
  },
};

// Indicativos de telemóvel (ISO + indicativo) e lista completa de países para a morada.
const DIAL = Object.fromEntries("PT351 ES34 FR33 DE49 IT39 GB44 IE353 NL31 BE32 LU352 CH41 AT43 DK45 SE46 NO47 FI358 IS354 PL48 CZ420 SK421 HU36 RO40 BG359 GR30 HR385 SI386 RS381 BA387 ME382 MK389 AL355 XK383 EE372 LV371 LT370 UA380 MD373 BY375 RU7 TR90 CY357 MT356 AD376 MC377 SM378 LI423 US1 CA1 MX52 BR55 AR54 CL56 CO57 PE51 UY598 PY595 BO591 EC593 VE58 CR506 PA507 GT502 DO1 CU53 AO244 MZ258 CV238 GW245 ST239 TL670 ZA27 MA212 DZ213 TN216 EG20 NG234 KE254 GH233 SN221 CI225 CM237 ET251 TZ255 UG256 AE971 SA966 QA974 KW965 BH973 OM968 IL972 JO962 LB961 IN91 PK92 BD880 LK94 NP977 CN86 HK852 MO853 TW886 JP81 KR82 SG65 MY60 TH66 VN84 ID62 PH63 AU61 NZ64 GE995 AM374 AZ994 KZ7".split(" ").map((x) => [x.slice(0, 2), x.slice(2)]));
const CODES = "AF AX AL DZ AS AD AO AI AG AR AM AW AU AT AZ BS BH BD BB BY BE BZ BJ BM BT BO BA BW BR BN BG BF BI CV KH CM CA KY CF TD CL CN CO KM CG CD CK CR CI HR CU CW CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FO FJ FI FR GF PF GA GM GE DE GH GI GR GL GD GP GU GT GG GN GW GY HT HN HK HU IS IN ID IR IQ IE IM IL IT JM JP JE JO KZ KE KI XK KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MQ MR MU YT MX FM MD MC MN ME MS MA MZ MM NA NR NP NL NC NZ NI NE NG KP MK NO OM PK PW PS PA PG PY PE PH PL PT PR QA RE RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SX SK SI SB SO ZA KR SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TC TV UG UA AE GB US UY UZ VU VA VE VN VG VI YE ZM ZW".split(" ");

const qs = new URLSearchParams(location.search);
const PREVIEW = ["localhost", "127.0.0.1"].includes(location.hostname) && qs.has("preview");
const TS_KEY = (PREVIEW && qs.get("ts")) || TURNSTILE_SITE_KEY; // ?ts= só serve para testar localmente

let lang = "en";
try { lang = localStorage.getItem("lang") || ((navigator.language || "").toLowerCase().startsWith("pt") ? "pt" : "en"); } catch {}
if (!S[lang]) lang = "en";
const t = (k, v = {}) => (S[lang][k] ?? S.en[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => v[n] ?? "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (cents) => new Intl.NumberFormat(lang === "pt" ? "pt-PT" : "en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const flag = (cc) => "https://flagcdn.com/" + cc.toLowerCase() + ".svg";
const dn = {};
const region = (cc) => { try { dn[lang] ??= new Intl.DisplayNames([lang], { type: "region" }); const n = dn[lang].of(cc); return n && n !== cc ? n : cc === "XK" ? "Kosovo" : cc; } catch { return cc; } };
const countryOpts = (list, sel, dial) => list.map((c) => [c, region(c)]).sort((a, b) => a[1].localeCompare(b[1], lang))
  .map(([c, n]) => `<option value="${c}"${c === sel ? " selected" : ""}>${esc(n)}${dial ? ` (+${DIAL[c]})` : ""}</option>`).join("");

// ---------- API ----------
async function makeApi() {
  if (PREVIEW) {
    const types = [
      { code: "solo", team_size: 1, price_cents: 8000, on_sale: true, remaining: 180 },
      { code: "duo", team_size: 2, price_cents: 15000, on_sale: true, remaining: 100 },
      { code: "crew4", team_size: 4, price_cents: 26000, on_sale: true, remaining: 50 },
    ];
    return {
      types: async () => types,
      reserve: async (code, men, women, captcha) => { window.__lastReserve = { code, men, women, captcha }; return { ok: true, token: "preview", expires_at: new Date(Date.now() + 15 * 60000).toISOString(), price_cents: types.find((x) => x.code === code).price_cents }; },
      save: async (token, buyer, athletes) => { window.__lastSave = { buyer, athletes }; return { ok: true }; },
      release: async () => ({ ok: true }),
      get: async () => ({ ok: false }),
      checkout: async () => ({ ok: false, error: "preview" }),
    };
  }
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
  const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) throw error; return data; };
  return {
    types: () => rpc("ticket_availability"),
    // a reserva passa pela Edge Function reserve-ticket (anti-bot + limites por IP)
    reserve: async (code, men, women, captcha) => {
      const r = await fetch(SUPABASE_URL + "/functions/v1/reserve-ticket", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY },
        body: JSON.stringify({ type: code, men, women, lang, captcha }),
      });
      return r.json();
    },
    save: (token, buyer, athletes) => rpc("save_registration_details", { p_token: token, p_buyer: buyer, p_athletes: athletes }),
    release: (token) => rpc("release_ticket", { p_token: token }),
    get: (token) => rpc("get_registration", { p_token: token }),
    // cria a sessão de pagamento na Stripe (Edge Function create-checkout)
    checkout: async (token) => {
      const r = await fetch(SUPABASE_URL + "/functions/v1/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY },
        body: JSON.stringify({ token }),
      });
      return r.json();
    },
  };
}

// ---------- Estado ----------
const state = { step: "loading", types: [], code: null, division: null, women: 1, token: null, expiresAt: null, price: 0, buyer: {}, athletes: [], error: null, bad: [], busy: false };
let api, tick;
const root = document.getElementById("app"), side = document.getElementById("side");
const dlg = document.getElementById("perso"), doc = document.getElementById("doc");
const type = () => state.types.find((x) => x.code === state.code) || null;
const comp = () => {
  const size = type().team_size;
  if (state.division === "men") return { men: size, women: 0 };
  if (state.division === "women") return { men: 0, women: size };
  return { men: size - state.women, women: state.women };
};
const blankAthletes = (n) => Array.from({ length: n }, () => ({ done: false, first_name: "", last_name: "", email: "", gender: "", signature: "" }));
const saveToken = (v) => { try { v ? sessionStorage.setItem(TOKEN_KEY, v) : sessionStorage.removeItem(TOKEN_KEY); } catch {} };

// ---------- Anti-bot (Turnstile): só existe se houver chave ----------
const tsBox = document.getElementById("ts");
let tsId = null, tsToken = null;
function loadTurnstile() {
  if (!TS_KEY || document.getElementById("ts-js")) return;
  const set = (tok) => { tsToken = tok; if (state.step === "select") render(); };
  window.__tsReady = () => { tsId = window.turnstile.render(tsBox, { sitekey: TS_KEY, theme: "dark", language: lang, callback: set, "expired-callback": () => set(null), "error-callback": () => set(null) }); };
  const s = document.createElement("script");
  s.id = "ts-js"; s.async = true; s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__tsReady";
  document.head.appendChild(s);
}
// cada código só serve uma vez: usa-o e pede outro
function takeCaptcha() {
  const tok = tsToken; tsToken = null;
  if (tsId !== null && window.turnstile) window.turnstile.reset(tsId);
  return tok;
}

// ---------- Temporizador ----------
function startTimer() {
  clearInterval(tick);
  const el = document.getElementById("timer"), v = document.getElementById("timer-v");
  const paint = () => {
    const left = Math.max(0, Math.floor((state.expiresAt - Date.now()) / 1000));
    v.textContent = Math.floor(left / 60) + "m " + String(left % 60).padStart(2, "0") + "s";
    el.classList.toggle("low", left < 120);
    if (left <= 0) expire();
  };
  el.hidden = false; paint(); tick = setInterval(paint, 1000);
}
function stopTimer() { clearInterval(tick); document.getElementById("timer").hidden = true; }
function expire() {
  stopTimer(); saveToken(null); state.token = null; state.step = "expired";
  if (doc.open) doc.close(); if (dlg.open) dlg.close();
  destroyCheckout(); pay = null;
  render();
}

// ---------- Vistas ----------
function viewSelect() {
  const cur = type();
  const cats = state.types.map((x) => {
    const out = x.remaining <= 0;
    return `<button type="button" class="cat${cur && cur.code === x.code ? " on" : ""}" data-act="type" data-v="${x.code}"${out ? " disabled" : ""}>
      <span class="cat-n"><i>.</i>${NAMES[x.code] || esc(x.code)}</span>
      <span class="cat-s">${x.team_size === 1 ? t("one") : t("team", { n: x.team_size })}</span>
      <span class="cat-p">${out ? t("soldout") : money(x.price_cents) + (x.team_size > 1 ? `<small>${t("perTeam")}</small>` : "")}</span></button>`;
  }).join("");
  let div = "";
  if (cur) {
    const opts = cur.team_size === 1 ? ["men", "women"] : ["men", "women", "mixed"];
    div = `<p class="lbl">${t("division")}</p><div class="seg">${opts.map((o) => `<button type="button" class="${state.division === o ? "on" : ""}" data-act="division" data-v="${o}">${t(o)}</button>`).join("")}</div>`;
    if (state.division === "mixed" && cur.team_size > 2) {
      const c = comp();
      div += `<div class="mix"><p>${t("howMany", { w: c.women, m: c.men })}</p><div><button type="button" data-act="women" data-v="-1" aria-label="-"${state.women <= 1 ? " disabled" : ""}>−</button><button type="button" data-act="women" data-v="1" aria-label="+"${state.women >= cur.team_size - 1 ? " disabled" : ""}>+</button></div></div>`;
    }
  }
  return `<h1>${t("pick")}</h1><div class="cats">${cats}</div>${div}${msg()}
    <button type="button" class="go" data-act="reserve"${cur && state.division && !state.busy && (!TS_KEY || tsToken) ? "" : " disabled"}>${t("cont")}</button>`;
}

function viewDetails() {
  const b = state.buyer, cur = type(), badc = (n) => (state.bad.includes(n) ? "bad" : "");
  const inp = (name, ph, kind = "text", auto = "", max = 60) => `<div class="f"><input type="${kind}" name="${name}" placeholder="${esc(ph)}" aria-label="${esc(ph)}" value="${esc(b[name])}" maxlength="${max}"${auto ? ` autocomplete="${auto}"` : ""} class="${badc(name)}" /></div>`;
  const tog = (name, title, desc) => `<label class="tog ${badc(name)}"><input type="checkbox" name="${name}"${b[name] ? " checked" : ""} /><span class="sw"></span><b>${t(title)}</b><span class="d">${t(desc)}</span></label>`;
  const pcc = b.phone_cc || "PT", cc = b.country || "PT";
  const rows = state.athletes.map((a, i) => `<div class="tk${a.done ? " ok" : state.bad.includes("perso") ? " bad" : ""}">
      <em class="tk-n">${String(i + 1).padStart(2, "0")}</em>
      <div><b>${a.done ? esc(a.first_name + " " + a.last_name) : cur.team_size > 1 ? t("athlete", { n: i + 1 }) : t("runner")}</b><span>${a.done ? esc(a.email) : t("notPerso")}</span></div>
      <button type="button" class="pill" data-act="perso" data-v="${i}">${a.done ? t("editP") : "+ " + t("persoNow")}</button></div>`).join("");
  return `<form id="f" novalidate><h1>${t("yours")}</h1>
    <p class="lbl">${t("nameL")}</p>
    <div class="row">${inp("first_name", t("first"), "text", "given-name")}${inp("last_name", t("last"), "text", "family-name")}</div>
    <p class="lbl">${t("emailL")}</p>${inp("email", t("email"), "email", "email", 254)}
    <p class="lbl">${t("phoneL")}</p>
    <div class="f tel"><label class="cc"><img src="${flag(pcc)}" alt="" /><span>+${DIAL[pcc]}</span><select name="phone_cc" aria-label="${t("prefix")}" autocomplete="tel-country-code">${countryOpts(Object.keys(DIAL), pcc, true)}</select></label>
      <input type="tel" name="phone" placeholder="${t("phone")}" aria-label="${t("phone")}" value="${esc(b.phone)}" maxlength="15" inputmode="tel" autocomplete="tel-national" class="${badc("phone")}" /></div>
    <p class="lbl">${t("addrL")}</p>${inp("street", t("street"), "text", "street-address", 120)}
    <div class="row pc">${inp("postal_code", t("postal"), "text", "postal-code", 16)}${inp("city", t("city"), "text", "address-level2", 80)}</div>
    <div class="f"><label class="cc"><img src="${flag(cc)}" alt="" /><span>${esc(region(cc))}</span><select name="country" aria-label="${t("country")}" autocomplete="country">${countryOpts(CODES, cc, false)}</select></label></div>
    <h2>${t("extra")}</h2><p class="sub">${t("extraSub")}</p>
    ${tog("privacy", "privacy", "privacyD")}${tog("terms", "terms", "termsD")}${tog("liability", "liab", "liabD")}
    <h2>${t("perso")}<span class="cnt">${state.athletes.filter((a) => a.done).length}/${state.athletes.length}</span></h2><p class="sub">${t("persoSub")}</p><div class="tks">${rows}</div>${msg()}
    <button type="submit" class="go"${state.busy ? " disabled" : ""}>${t("toPay")}</button>
    <button type="button" class="back" data-act="change">${t("change")}</button></form>`;
}

function viewPayment() {
  const b = state.buyer;
  return `<h1>${t("payT")}</h1><dl class="sum">
    <div><dt>${t("buyer")}</dt><dd>${esc(b.first_name)} ${esc(b.last_name)}<br />${esc(b.email)}<br />+${DIAL[b.phone_cc]} ${esc(b.phone)}</dd></div>
    <div><dt>${t("addrL")}</dt><dd>${esc(b.street)}<br />${esc(b.postal_code)} ${esc(b.city)}<br />${esc(region(b.country))}</dd></div>
    <div><dt>${t("athletes")}</dt><dd>${state.athletes.map((a) => esc(a.first_name) + " " + esc(a.last_name)).join("<br />")}</dd></div></dl>
    ${pay && pay.preview ? `<p class="note">${t("payNote")}</p>`
      : state.error === "pay" ? `${msg()}<button type="button" class="go" data-act="retry-pay">${t("retry")}</button>`
      : `<div id="checkout" class="co"><p>${t("payLoad")}</p></div>`}
    <button type="button" class="back" data-act="edit">${t("edit")}</button>`;
}

function viewSide() {
  const cur = type();
  const price = state.token ? state.price : cur.price_cents;
  return `<h2>${t("overview")}</h2>
    <div class="ev"><b>thechair<em>.24</em></b><span>${t("when")}</span></div>
    <div class="ln"><span>.${NAMES[cur.code]}${state.division ? " · " + t(state.division) : ""}<small>${cur.team_size === 1 ? t("one") : t("team", { n: cur.team_size })}</small></span><b>${money(price)}</b></div>
    <div class="ln tot"><span>${t("total")}</span><b>${money(price)}</b></div>`;
}

const msg = () => (state.error ? `<p class="msg" role="alert">${t("e_" + state.error)}</p>` : "");
const simple = (title, text, act, label) => `<h1>${t(title)}</h1>${text ? `<p class="sub">${t(text)}</p>` : ""}${act ? `<button type="button" class="go" data-act="${act}">${t(label)}</button>` : ""}`;

function render() {
  document.documentElement.lang = lang;
  document.getElementById("when").textContent = t("when");
  document.getElementById("timer-l").textContent = t("remaining");
  document.querySelectorAll("#lang button").forEach((x) => x.setAttribute("aria-pressed", x.dataset.lang === lang));
  const order = { select: 0, details: 1, payment: 2, confirming: 2, done: 2, slow: 2, refunded: 2 }[state.step];
  document.getElementById("steps").innerHTML = ["s1", "s2", "s3"].map((k, i) => `<span class="${i === order ? "on" : ""}">${t(k)}</span>`).join("");
  root.innerHTML = {
    loading: () => `<p class="sub">${t("loading")}</p>`,
    select: viewSelect, details: viewDetails, payment: viewPayment,
    expired: () => simple("expT", "expP", "restart", "restart"),
    confirming: () => simple("confT", "confP"),
    done: () => `<h1>${t("doneT")}</h1><p class="sub">${state.buyer.email ? t("doneP", { email: esc(state.buyer.email) }) : t("doneP2")}</p>`,
    slow: () => simple("slowT", "slowP"),
    refunded: () => simple("refT", "refP", "restart", "restart"),
    closed: () => simple("closedT", "closedP"),
    failed: () => simple("e_generic", null, "restart", "restart"),
  }[state.step]();
  tsBox.hidden = !TS_KEY || state.step !== "select";
  const showSide = ["details", "payment", "confirming", "done", "slow"].includes(state.step) && !!type();
  side.hidden = !showSide;
  document.getElementById("wrap").classList.toggle("two", showSide);
  if (showSide) side.innerHTML = viewSide();
  if (state.step === "payment" && pay && pay.client_secret) queueMount();
}

// ---------- Dados do comprador ----------
function collect() {
  const f = document.getElementById("f");
  if (!f) return;
  const fd = new FormData(f), g = (k) => String(fd.get(k) ?? "").trim();
  state.buyer = { first_name: g("first_name"), last_name: g("last_name"), email: g("email").toLowerCase(), phone_cc: g("phone_cc"), phone: g("phone"), street: g("street"), postal_code: g("postal_code"), city: g("city"), country: g("country"), privacy: fd.has("privacy"), terms: fd.has("terms"), liability: fd.has("liability") };
}

function validate() {
  const b = state.buyer, bad = [];
  if (!b.first_name) bad.push("first_name");
  if (!b.last_name) bad.push("last_name");
  if (!EMAIL.test(b.email)) bad.push("email");
  if (!DIAL[b.phone_cc] || !/^[0-9][0-9 ]{5,14}$/.test(b.phone)) bad.push("phone");
  if (b.street.length < 3) bad.push("street");
  if (b.postal_code.length < 2) bad.push("postal_code");
  if (!b.city) bad.push("city");
  if (bad.length) return [bad, "required"];
  const noConsent = ["privacy", "terms", "liability"].filter((k) => !b[k]);
  if (noConsent.length) return [noConsent, "consent"];
  if (state.athletes.some((a) => !a.done)) return [["perso"], "perso"];
  const mails = state.athletes.map((a) => a.email);
  if (new Set(mails).size !== mails.length) return [["perso"], "duplicate_email"];
  if (state.athletes.filter((a) => a.gender === "female").length !== comp().women) return [["perso"], "gender_mismatch"];
  return [[], null];
}

// ---------- Personalização (pop-up) ----------
let m = null; // { i, read, ink, clear }
function openPerso(i) {
  collect();
  const a = state.athletes[i], mixed = state.division === "mixed";
  m = { i, read: false, ink: false, clear: null };
  dlg.innerHTML = `<form class="dlg-in" novalidate>
    <div class="dlg-h"><div><p class="kick"><i>.</i>${NAMES[type().code]} · ${t(state.division)}</p><h2 id="perso-t">${type().team_size > 1 ? t("athlete", { n: i + 1 }) : t("runner")}</h2></div><button type="button" class="x" data-close aria-label="${t("close")}">×</button></div>
    <p class="stp"><em>01</em>${t("stp1")}</p>
    <div class="row"><div class="f"><input type="text" name="p_first" placeholder="${t("first")}" aria-label="${t("first")}" value="${esc(a.first_name)}" maxlength="60" autocomplete="off" /></div>
    <div class="f"><input type="text" name="p_last" placeholder="${t("last")}" aria-label="${t("last")}" value="${esc(a.last_name)}" maxlength="60" autocomplete="off" /></div></div>
    ${mixed ? `<div class="f"><select name="p_gender" aria-label="${t("gender")}"><option value=""${a.gender ? "" : " selected"} disabled>${t("gender")}</option><option value="female"${a.gender === "female" ? " selected" : ""}>${t("female")}</option><option value="male"${a.gender === "male" ? " selected" : ""}>${t("male")}</option></select></div>` : ""}
    <div class="f"><input type="email" name="p_email" placeholder="${t("aEmail")}" aria-label="${t("aEmail")}" value="${esc(a.email)}" maxlength="254" autocomplete="off" /><p class="hint">${t("aEmailH")}</p></div>
    <p class="stp"><em>02</em>${t("waiver")}</p>
    <div class="docbox" id="docbox"></div>
    <label class="tog"><input type="checkbox" name="p_terms"${a.done ? " checked" : ""} /><span class="sw"></span><b>${t("tTerms")}</b><span class="d">${t("tTermsD")}</span></label>
    <p class="msg" id="p-msg" role="alert" hidden></p>
    <button type="submit" class="go">${t("submit")}</button>
    <button type="button" class="back" data-close>${t("cancel")}</button>
    <p class="imp">${t("pImp")}</p></form>`;
  paintDocbox();
  dlg.showModal();
}

function paintDocbox() {
  const box = dlg.querySelector("#docbox");
  if (!m.read) { box.innerHTML = `<button type="button" class="prev" data-open-doc aria-label="${t("openDoc")}"><canvas></canvas></button><div class="dl"><span class="pdf">PDF</span><div><b>${t("waiver")}</b><small>${t("review")}</small></div></div><button type="button" class="ghost" data-open-doc>${t("openDoc")} →</button>`; paintPreview(box); return; }
  box.innerHTML = `<div class="dl ok"><span class="pdf">✓</span><div><b>${t("docRead")}</b><button type="button" class="lnk" data-open-doc>${t("again")}</button></div></div><div class="sigh"><span>${t("signHere")}</span><button type="button" class="lnk" data-clear>${t("clear")}</button></div><canvas id="sig" role="img" aria-label="${t("signHere")}"></canvas>`;
  const c = box.querySelector("#sig"), r = c.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
  c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
  const x = c.getContext("2d"); x.scale(dpr, dpr);
  m.clear = () => { x.fillStyle = "#f1f0ea"; x.fillRect(0, 0, r.width, r.height); m.ink = false; };
  m.clear(); x.strokeStyle = "#000"; x.lineWidth = 2.2; x.lineCap = "round"; x.lineJoin = "round";
  let on = false;
  const pos = (e) => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  c.onpointerdown = (e) => { on = true; try { c.setPointerCapture(e.pointerId); } catch {} const [px, py] = pos(e); x.beginPath(); x.moveTo(px, py); e.preventDefault(); };
  c.onpointermove = (e) => { if (!on) return; const [px, py] = pos(e); x.lineTo(px, py); x.stroke(); m.ink = true; };
  c.onpointerup = c.onpointercancel = () => { on = false; };
}

dlg.addEventListener("click", (e) => {
  if (e.target.closest("[data-close]")) dlg.close();
  else if (e.target.closest("[data-open-doc]")) openDoc();
  else if (e.target.closest("[data-clear]")) m.clear();
});
dlg.addEventListener("submit", (e) => {
  e.preventDefault();
  const fd = new FormData(e.target), g = (k) => String(fd.get(k) ?? "").trim(), mixed = state.division === "mixed";
  const v = { first_name: g("p_first"), last_name: g("p_last"), email: g("p_email").toLowerCase(), gender: mixed ? g("p_gender") : state.division === "men" ? "male" : "female" };
  const bad = [];
  if (!v.first_name) bad.push("p_first");
  if (!v.last_name) bad.push("p_last");
  if (!EMAIL.test(v.email)) bad.push("p_email");
  if (mixed && !v.gender) bad.push("p_gender");
  const noTerms = !fd.has("p_terms"), noSign = !m.read || !m.ink;
  ["p_first", "p_last", "p_email", "p_gender"].forEach((n) => { const el = e.target.querySelector(`[name="${n}"]`); if (el) el.classList.toggle("bad", bad.includes(n)); });
  e.target.querySelector(".tog").classList.toggle("bad", !bad.length && noTerms);
  dlg.querySelector("#docbox").classList.toggle("bad", !bad.length && !noTerms && noSign);
  const err = bad.length ? "p_required" : noTerms ? "p_terms" : noSign ? "p_sign" : null;
  const p = dlg.querySelector("#p-msg");
  p.hidden = !err; p.textContent = err ? t(err) : "";
  if (err) return;
  state.athletes[m.i] = { ...v, done: true, signature: dlg.querySelector("#sig").toDataURL("image/png") };
  if (state.error === "perso" || state.error === "duplicate_email" || state.error === "gender_mismatch") { state.error = null; state.bad = []; }
  dlg.close(); render();
});

// ---------- Documento (PDF): tem de ser lido até ao fim ----------
let pdfLib, pdfP, docRun = 0;
function loadPdf() {
  return (pdfP ??= (async () => {
    pdfLib ??= await import(PDFJS + "pdf.min.mjs");
    pdfLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs";
    return pdfLib.getDocument(WAIVER.url).promise;
  })().catch((e) => { pdfP = null; throw e; }));
}
// Primeira página do documento, em miniatura, no cartão do termo de responsabilidade.
async function paintPreview(box) {
  const c = box.querySelector(".prev canvas");
  try {
    const pdf = await loadPdf(), page = await pdf.getPage(1);
    if (!c.isConnected) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vp = page.getViewport({ scale: ((c.clientWidth || 400) / page.getViewport({ scale: 1 }).width) * dpr });
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    c.parentElement.classList.add("on");
  } catch (e) { console.error(e); c.parentElement.hidden = true; }
}
async function openDoc() {
  const run = ++docRun;
  doc.innerHTML = `<div class="dlg-h"><h2 id="doc-t">${t("waiver")}</h2><button type="button" class="x" data-close aria-label="${t("close")}">×</button></div>
    <div class="doc-scroll" id="doc-scroll" tabindex="0"><p class="doc-load">${t("loading")}</p></div>
    <div class="doc-f"><p id="doc-hint">${t("scrollEnd")}</p><div><button type="button" class="ghost" data-close>${t("close")}</button><button type="button" class="go" id="doc-ok" disabled>${t("toSign")}</button></div></div>`;
  doc.showModal();
  const box = doc.querySelector("#doc-scroll");
  const check = () => {
    if (!box.dataset.ready || box.scrollTop + box.clientHeight < box.scrollHeight - 40) return;
    doc.querySelector("#doc-ok").disabled = false;
    doc.querySelector("#doc-hint").textContent = t("endReached");
  };
  box.addEventListener("scroll", check, { passive: true });
  try {
    const pdf = await loadPdf();
    const width = box.clientWidth - 20, dpr = Math.min(window.devicePixelRatio || 1, 2), pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      if (run !== docRun || !doc.open) return;
      const page = await pdf.getPage(n);
      const vp = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * dpr });
      const c = document.createElement("canvas");
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      pages.push(c);
    }
    if (run !== docRun || !doc.open) return;
    box.replaceChildren(...pages);
    box.dataset.ready = "1";
    check();
  } catch (e) {
    console.error(e);
    if (run === docRun) box.innerHTML = `<p class="doc-load">${t("docFail")}</p>`;
  }
}
doc.addEventListener("click", (e) => {
  if (e.target.closest("#doc-ok")) { if (!m.read) { m.read = true; doc.close(); paintDocbox(); dlg.querySelector("#docbox").classList.remove("bad"); } else doc.close(); }
  else if (e.target.closest("[data-close]")) doc.close();
});

// ---------- Pagamento (Stripe Checkout embutido) ----------
let stripeJs, checkout = null, pay = null, mountQ = Promise.resolve();
function loadStripe() {
  return (stripeJs ??= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://js.stripe.com/v3/";
    s.onload = () => res(window.Stripe);
    s.onerror = () => { stripeJs = null; s.remove(); rej(new Error("stripe.js")); };
    document.head.appendChild(s);
  }));
}
function destroyCheckout() { if (checkout) { try { checkout.destroy(); } catch {} checkout = null; } }

// pede a sessão de pagamento; o formulário é montado pelo render()
async function startPayment() {
  destroyCheckout(); pay = null; state.error = null;
  try {
    const res = await api.checkout(state.token);
    if (state.step !== "payment") return;
    if (res && res.error === "preview") { pay = { preview: true }; return render(); }
    if (res && res.error === "expired") return expire();
    if (res && res.error === "already_paid") return finish();
    if (res && res.error === "processing") return confirmPayment();
    if (!res || !res.ok) throw new Error((res && res.error) || "checkout");
    pay = res; render();
  } catch (e) { console.error(e); if (state.step === "payment") { state.error = "pay"; render(); } }
}

// só pode existir um formulário da Stripe de cada vez: as montagens fazem fila
function queueMount() {
  mountQ = mountQ.then(async () => {
    if (state.step !== "payment" || !pay || !pay.client_secret || !document.getElementById("checkout")) return;
    const Stripe = await loadStripe();
    destroyCheckout();
    const co = await Stripe(pay.publishable_key).initEmbeddedCheckout({ clientSecret: pay.client_secret, onComplete: () => confirmPayment() });
    const box = document.getElementById("checkout");
    if (state.step !== "payment" || !box) { co.destroy(); return; }
    checkout = co; box.replaceChildren(); co.mount("#checkout");
  }).catch((e) => { console.error(e); if (state.step === "payment") { pay = null; state.error = "pay"; render(); } });
}

// a inscrição só fica paga quando a Stripe avisa o servidor: espera por essa confirmação
async function confirmPayment() {
  stopTimer(); destroyCheckout(); pay = null; state.error = null; state.step = "confirming"; render(); scrollTo(0, 0);
  for (let i = 0; i < 40; i++) {
    try {
      const r = await api.get(state.token);
      if (r && r.ok && r.status === "paid") return finish();
      if (r && r.ok && r.status === "refunded") { saveToken(null); state.step = "refunded"; return render(); }
    } catch (e) { console.error(e); }
    await new Promise((r) => setTimeout(r, 1500));
  }
  state.step = "slow"; render();
}
function finish() { stopTimer(); destroyCheckout(); pay = null; saveToken(null); state.step = "done"; render(); scrollTo(0, 0); }

// ---------- Ações ----------
async function loadTypes() {
  state.types = (await api.types()) || [];
  if (!state.types.some((x) => x.on_sale)) { state.step = "closed"; return false; }
  state.types = state.types.filter((x) => x.on_sale);
  return true;
}

async function reserve() {
  state.busy = true; state.error = null; render();
  try {
    const c = comp(), res = await api.reserve(state.code, c.men, c.women, TS_KEY ? takeCaptcha() : undefined);
    if (!res || !res.ok) {
      state.error = ["sold_out", "closed", "rate_limited", "too_many_holds", "captcha"].includes(res && res.error) ? res.error : "generic";
      if (res && res.error === "sold_out") { await loadTypes(); state.code = null; state.division = null; }
    } else {
      state.token = res.token; state.expiresAt = new Date(res.expires_at).getTime(); state.price = res.price_cents;
      state.athletes = blankAthletes(type().team_size);
      state.buyer = {}; state.bad = []; saveToken(res.token); state.step = "details"; startTimer();
    }
  } catch (e) { console.error(e); state.error = "generic"; }
  state.busy = false; render(); scrollTo(0, 0);
}

async function submitDetails() {
  collect();
  const [bad, err] = validate();
  state.bad = bad; state.error = err;
  if (err) { render(); const el = root.querySelector(".bad"); if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
  state.busy = true; render();
  try {
    const b = state.buyer;
    const buyer = { first_name: b.first_name, last_name: b.last_name, email: b.email, phone: "+" + DIAL[b.phone_cc] + " " + b.phone, street: b.street, postal_code: b.postal_code, city: b.city, country: b.country, privacy: true, terms: true, liability: true };
    const athletes = state.athletes.map((a) => ({ first_name: a.first_name, last_name: a.last_name, email: a.email, gender: a.gender, terms: true, signature: a.signature, waiver_version: WAIVER.version }));
    const res = await api.save(state.token, buyer, athletes);
    if (res && res.ok) state.step = "payment";
    else if (res && res.error === "expired") { state.busy = false; return expire(); }
    else state.error = ["duplicate_email", "gender_mismatch"].includes(res && res.error) ? res.error : "generic";
  } catch (e) { console.error(e); state.error = "generic"; }
  state.busy = false; render();
  if (state.step === "payment") { scrollTo(0, 0); startPayment(); }
}

async function backToSelect() {
  const token = state.token;
  stopTimer(); saveToken(null); state.token = null; state.error = null; state.bad = []; state.step = "loading"; render();
  try { if (token) await api.release(token); await loadTypes(); if (state.step !== "closed") state.step = "select"; }
  catch (e) { console.error(e); state.step = "failed"; }
  render();
}

root.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled) return;
  const act = b.dataset.act, v = b.dataset.v;
  if (act === "type") { state.code = v; state.division = null; state.women = Math.max(1, Math.floor(type().team_size / 2)); state.error = null; render(); }
  else if (act === "division") { state.division = v; render(); }
  else if (act === "women") { state.women = Math.min(type().team_size - 1, Math.max(1, state.women + Number(v))); render(); }
  else if (act === "reserve") reserve();
  else if (act === "perso") openPerso(Number(v));
  else if (act === "change" || act === "restart") { state.code = null; state.division = null; backToSelect(); }
  else if (act === "edit") { destroyCheckout(); pay = null; state.step = "details"; state.error = null; render(); }
  else if (act === "retry-pay") { state.error = null; render(); startPayment(); }
});
root.addEventListener("change", (e) => {
  const s = e.target;
  if (s.name !== "phone_cc" && s.name !== "country") return;
  const l = s.closest(".cc");
  l.querySelector("img").src = flag(s.value);
  l.querySelector("span").textContent = s.name === "phone_cc" ? "+" + DIAL[s.value] : region(s.value);
});
root.addEventListener("submit", (e) => { e.preventDefault(); if (!state.busy) submitDetails(); });
document.getElementById("lang").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  collect(); lang = b.dataset.lang; try { localStorage.setItem("lang", lang); } catch {} render();
});

// ---------- Arranque ----------
(async () => {
  render();
  try {
    api = await makeApi();
    let token = null; try { token = sessionStorage.getItem(TOKEN_KEY); } catch {}
    const res = token ? await api.get(token) : null;
    const open = await loadTypes();
    // voltou do pagamento (ou recarregou a página depois de pagar)
    if (res && res.ok && (res.status === "paid" || (res.status === "hold" && qs.has("paid")))) {
      state.code = res.ticket_type; state.token = token; state.price = res.price_cents;
      state.division = res.women === 0 ? "men" : res.men === 0 ? "women" : "mixed";
      if (qs.has("paid")) history.replaceState(null, "", location.pathname);
      return res.status === "paid" ? finish() : confirmPayment();
    }
    if (!open) return render();
    loadTurnstile();
    if (res && res.ok && res.status === "hold" && state.types.some((x) => x.code === res.ticket_type)) {
      state.code = res.ticket_type; state.token = token; state.price = res.price_cents; state.expiresAt = new Date(res.expires_at).getTime();
      state.division = res.women === 0 ? "men" : res.men === 0 ? "women" : "mixed"; state.women = res.women || 1;
      state.athletes = blankAthletes(res.men + res.women);
      state.step = "details"; startTimer();
    } else { saveToken(null); state.step = "select"; }
  } catch (e) { console.error(e); state.step = "failed"; }
  render();
})();
