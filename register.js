// Fluxo de inscrição thechair.24: escolher bilhete → dados + personalização (documento + assinatura) → pagamento (ainda por ligar).
// Toda a lógica de stock e validação vive no Supabase (supabase/migrations/20261211000000_registrations.sql).
// Pré-visualização sem base de dados: http://localhost:8000/register.html?preview

const SUPABASE_URL = "https://exxqaluncgpzbopeikdh.supabase.co";
const SUPABASE_KEY = "sb_publishable_vxKOlEHNuY4ergTKLGWHwg_ZbgTzltC";
const TOKEN_KEY = "tc_reg_token";
// Anti-bot (Cloudflare Turnstile). Vazio = desligado. A chave secreta correspondente fica no Supabase (TURNSTILE_SECRET_KEY).
const TURNSTILE_SITE_KEY = "";
const NAMES = { solo: "solo", duo: "duos", crew4: "crews" };
// IVA já incluído no preço. Tem de coincidir com a taxa da Stripe (segredo REG_TAX_RATE).
const VAT = 23;
const FEE_PCT = 3; // taxa de administração: já está incluída no preço final do Stripe (preço c/ IVA + 3%)
const feeOf = (cents) => cents - Math.round(cents / (1 + FEE_PCT / 100));
// Documento que cada atleta tem de ler até ao fim e assinar. Muda a versão sempre que o PDF mudar.
// Termo de responsabilidade: um PDF por idioma; a versão assinada fica guardada com a assinatura
const DOCS = "https://exxqaluncgpzbopeikdh.supabase.co/storage/v1/object/public/Docs/";
const WAIVERS = { pt: { url: DOCS + "risk_pt_pt.pdf", version: "risk_pt_pt" }, en: { url: DOCS + "risk_en_en.pdf", version: "risk_en_en" } };
const waiver = () => WAIVERS[lang] || WAIVERS.en;
const PDFJS = new URL("vendor/pdfjs/", import.meta.url).href;

const S = {
  en: {
    when: "April 10th 2027 · Lisbon", s1: "Select tickets", s2: "Details", s2b: "Team", s3: "Payment", teamStep: "Your team", contBtn: "Continue", backD: "Back to your details", remaining: "Remaining time",
    pick: "How are you running?", pickSub: "Choose your category.", repNote: "The person who completes the registration and payment is automatically considered by the organization the team's official representative.", incl: "Includes race kit and insurance", inclTip: "The price includes the sports accident insurance and the athlete's race kit.", one: "1 runner", team: "Team of {n}", perTeam: "per team", perAthlete: "per athlete · VAT incl.", ticketsLine: "{n} tickets", soldout: "Sold out",
    division: "Category", men: "Men", women: "Women", mixed: "Mixed", howMany: "Women in the team: {w} · Men: {m}",
    cont: "Continue", loading: "Loading…",
    yours: "Your details", nameL: "Name", first: "First name", last: "Last name", emailL: "Your email address", email: "Email address",
    phoneL: "Your phone number", phone: "Phone number", prefix: "Country code", addrL: "Your address", street: "Street and house number", postal: "Postal code", city: "City", country: "Country",
    extra: "Required confirmations", extraSub: "You have to accept both to complete your registration.", waiverOk: "Waiver acceptance", waiverOkD: "I have read the event waiver to the end and I accept it.",
    privacy: "I confirm the <a href=\"/privacy-policy/en\" target=\"_blank\" rel=\"noopener\">Privacy Policy</a> and the <a href=\"/terms/en\" target=\"_blank\" rel=\"noopener\">Terms & Conditions</a>.", privacyD: "",
    rules: "Acceptance of the Rules", rulesD: "I have read and accept the <a href=\"/rules/en\" target=\"_blank\" rel=\"noopener\">thechair.24 Rules</a>.",
    terms: "Terms & Conditions confirmation", termsD: "I hereby confirm the <a href=\"/terms/en\" target=\"_blank\" rel=\"noopener\">Terms & Conditions</a> of the event.",
    matesOk: "Teammates' consent", matesOkD: "I confirm that my teammates have agreed to me sharing their email address with The Chair Ultra, so that they can receive the invitation and complete their registration.",
    teamL: "Team name", teamPh: "Team name", teamH: "This name appears in the standings and on the live broadcast. The organisation may reject offensive names.", e_team_name: "Please choose a valid team name (real words, nothing offensive).",
    a1Hint: "Uses the details you filled in above.", invSubmit: "Complete registration", e_sign: "Please read the waiver to the end and accept it.", e_mates_consent: "Please confirm that your teammates agreed to share their email address.",
    perso: "Who's running?", persoSub: "Enter the email address of each team member, who will have 3 days to fill in their details and accept the terms, otherwise the registration is cancelled and refunded, without the administration fee.<br /><br />The spot is only confirmed once all members have completed their registration.",
    captain: "You (team captain)", mateEmail: "Email address of athlete {n}", pendingMate: "gets an email to complete", e_mates: "Add a valid email address for every teammate.",
    doneTeam: "All team members have been notified to accept the terms and complete their registration. If any of them doesn't do so within 72 hours, the booking is cancelled and the spot becomes available again.",
    doneDuo: "Your teammate has been notified to accept the terms and complete their registration. If they don't do so within 72 hours, the booking is cancelled and the spot becomes available again.",
    nifL: "Tax number (NIF), optional", nif: "NIF (optional)", e_emergency_same: "The emergency contact can't have your own phone number or name.",
    invT: "Complete your registration", invP: "{captain} registered you in a .{type} team for thechair.24. Fill in your details and accept the waiver to complete your entry.", invBtn: "Fill in my details",
    invDoneT: "All set.", invDoneP: "Your details are saved. See you on the start line.",
    invBadT: "This link isn't valid", invExpT: "The deadline has passed", invExpP: "Your team had 72 hours to complete the registration and the place was released. Write to hello@thechairultra.com if you think this is a mistake.", invBadP: "Ask your team captain to check your email address, or write to hello@thechairultra.com.", persoSubSolo: "Add the details of the athlete on the start line. They have to sign the event waiver.",
    athlete: "Athlete {n}", runner: "Athlete", notPerso: "Details and signature missing", persoNow: "Add athlete", editP: "Edit",
    stpEm: "Emergency contact", emName: "Emergency contact name", emPhone: "Emergency contact phone (e.g. +351 912 345 678)", emH: "Someone we can call on race day if something happens.",
    stp1: "Athlete details", pImp: "Use the details of the athlete who will actually run. Entries with wrong or incomplete information may not be accepted on race day.",
    gender: "Gender", male: "Male", female: "Female",
    tTerms: "Acknowledgment of ticket terms", tTermsD: "I confirm that I understand the terms of the ticket I have purchased, as set out in the <a href=\"/terms/en\" target=\"_blank\" rel=\"noopener\">Terms & Conditions</a> of the event.",
    aEmail: "Athlete email address", aEmailH: "Please enter the email address of the athlete. For teams, each athlete needs an individual email address!",
    review: "Read it to the end to be able to accept it.", openDoc: "Read document", docRead: "Document read", again: "Open again", signHere: "Sign here", clear: "Clear",
    submit: "Save athlete", cancel: "Cancel", close: "Close",
    waiver: "Event waiver", scrollEnd: "Scroll to the end of the document to continue.", endReached: "You've reached the end of the document.", toSign: "Continue", docFail: "The document couldn't be loaded. Close this window and try again.",
    overview: "Purchase overview", normalPrice: "Regular price", total: "Total", subtotal: "Subtotal (excl. VAT)", vat: "VAT ({n}%)", fee: "Administration fee", inclTax: "VAT incl.", secure: "Secure payment by Stripe.", payNow: "Pay {amount}",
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
    e_required: "Please fill in the highlighted fields (check the phone number).", e_consent: "Please confirm the statements to continue.", e_perso: "Fill in your athlete details and sign to continue.",
    e_duplicate_email: "Each athlete needs a different email address.", e_gender_mismatch: "The athletes' genders don't match the category you picked.",
    e_sold_out: "This category just sold out.", e_closed: "Registrations aren't open yet.", e_generic: "Something went wrong. Please try again.",
    e_rate_limited: "Too many attempts. Wait a few minutes and try again.", e_too_many_holds: "You already have reservations in progress. Finish one, or wait for them to expire.", e_captcha: "We couldn't confirm you're not a robot. Please try again.",
    e_invite: "Please open the personal link we emailed you (the button in the email).", e_invite_used: "This personal link has already been used to complete a registration.",
    p_required: "Please fill in the highlighted fields.", p_terms: "Please confirm the ticket terms.", p_sign: "Please read the document to the end and sign.",
  },
  pt: {
    when: "10 de abril de 2027 · Lisboa", s1: "Bilhetes", s2: "Dados", s2b: "Equipa", s3: "Pagamento", teamStep: "A tua equipa", contBtn: "Continuar", backD: "Voltar aos teus dados", remaining: "Tempo restante",
    pick: "Como vais correr?", pickSub: "Escolhe a tua modalidade.", repNote: "O elemento que realiza a inscrição e o pagamento será automaticamente considerado pela organização o representante oficial da equipa.", incl: "Inclui race kit e seguro", inclTip: "O preço inclui o seguro de acidentes desportivos e o race kit do atleta.", one: "1 atleta", team: "Equipa de {n}", perTeam: "por equipa", perAthlete: "por atleta · IVA incl.", ticketsLine: "{n} bilhetes", soldout: "Esgotado",
    division: "Escalão", men: "Masculino", women: "Feminino", mixed: "Misto", howMany: "Mulheres na equipa: {w} · Homens: {m}",
    cont: "Continuar", loading: "A carregar…",
    yours: "Os teus dados", nameL: "Nome", first: "Nome", last: "Apelido", emailL: "O teu email", email: "Email",
    phoneL: "O teu telemóvel", phone: "Número de telemóvel", prefix: "Indicativo", addrL: "A tua morada", street: "Rua e número", postal: "Código postal", city: "Localidade", country: "País",
    extra: "Confirmações obrigatórias", extraSub: "Tens de aceitar as duas para concluir a inscrição.", waiverOk: "Aceitação do termo de responsabilidade", waiverOkD: "Li o termo de responsabilidade até ao fim e aceito-o.",
    privacy: "Confirmo a <a href=\"/privacy-policy\" target=\"_blank\" rel=\"noopener\">Política de Privacidade</a> e os <a href=\"/terms\" target=\"_blank\" rel=\"noopener\">Termos e Condições</a>.", privacyD: "",
    rules: "Aceitação do Regulamento", rulesD: "Li e aceito o <a href=\"/rules\" target=\"_blank\" rel=\"noopener\">Regulamento do thechair.24</a>.",
    terms: "Confirmação dos Termos e Condições", termsD: "Confirmo os <a href=\"/terms\" target=\"_blank\" rel=\"noopener\">Termos e Condições</a> do evento.",
    matesOk: "Consentimento dos colegas de equipa", matesOkD: "Confirmo que os meus colegas de equipa me autorizaram a partilhar o email deles com o The Chair Ultra, para receberem o convite e concluírem a inscrição.",
    teamL: "Nome da equipa", teamPh: "Nome da equipa", teamH: "Este nome aparece nas classificações e na transmissão em direto. A organização pode recusar nomes ofensivos.", e_team_name: "Escolhe um nome de equipa válido (palavras reais, nada ofensivo).",
    a1Hint: "Com os dados que preencheste acima.", invSubmit: "Completar inscrição", e_sign: "Lê o termo de responsabilidade até ao fim e aceita-o.", e_mates_consent: "Confirma que os teus colegas autorizaram a partilha do email.",
    perso: "Quem vai correr?", persoSub: "Indica o email de cada elemento da equipa, que terá 3 dias para preencher os dados e aceitar os termos, caso contrário a inscrição é cancelada e reembolsada, sem a taxa administrativa.<br /><br />A vaga só fica confirmada quando todos os membros completarem a inscrição.",
    captain: "Tu (capitão da equipa)", mateEmail: "Email do atleta {n}", pendingMate: "recebe um email para completar", e_mates: "Indica um email válido para cada colega de equipa.",
    doneTeam: "Todos os elementos da equipa foram notificados para aceitar os termos e completar a sua inscrição. Se algum não o fizer no prazo de 72 horas, a reserva é cancelada e a vaga volta a ficar disponível.",
    doneDuo: "O elemento da equipa foi notificado para aceitar os termos e completar a sua inscrição. Se não o fizer no prazo de 72 horas, a reserva é cancelada e a vaga volta a ficar disponível.",
    nifL: "NIF para a fatura (opcional)", nif: "NIF (opcional)", e_emergency_same: "O contacto de emergência não pode ter o teu número de telemóvel nem o teu nome.",
    invT: "Completa a tua inscrição", invP: "{captain} inscreveu-te numa equipa .{type} do thechair.24. Preenche os teus dados e aceita o termo de responsabilidade para completares a inscrição.", invBtn: "Preencher os meus dados",
    invDoneT: "Está feito.", invDoneP: "Os teus dados ficaram guardados. Vemo-nos na partida.",
    invBadT: "Este link não é válido", invExpT: "O prazo terminou", invExpP: "A equipa tinha 72 horas para completar a inscrição e o lugar foi libertado. Escreve para hello@thechairultra.com se achas que é um engano.", invBadP: "Pede ao capitão da equipa para confirmar o teu email, ou escreve para hello@thechairultra.com.", persoSubSolo: "Adiciona os dados do atleta que vai estar na partida. Tem de assinar o termo de responsabilidade.",
    athlete: "Atleta {n}", runner: "Atleta", notPerso: "Faltam os dados e a assinatura", persoNow: "Adicionar atleta", editP: "Editar",
    stpEm: "Contacto de emergência", emName: "Nome do contacto de emergência", emPhone: "Telemóvel do contacto de emergência (ex.: +351 912 345 678)", emH: "Alguém a quem possamos ligar no dia da prova se acontecer alguma coisa.",
    stp1: "Dados do atleta", pImp: "Usa os dados do atleta que vai mesmo correr. Inscrições com informação errada ou incompleta podem não ser aceites no dia da prova.",
    gender: "Género", male: "Masculino", female: "Feminino",
    tTerms: "Aceitação das condições do bilhete", tTermsD: "Confirmo que compreendo as condições do bilhete que comprei, tal como estão nos <a href=\"/terms\" target=\"_blank\" rel=\"noopener\">Termos e Condições</a> do evento.",
    aEmail: "Email do atleta", aEmailH: "Indica o email do atleta. Nas equipas, cada atleta precisa de um email próprio!",
    review: "Lê até ao fim para o poderes aceitar.", openDoc: "Ler documento", docRead: "Documento lido", again: "Abrir outra vez", signHere: "Assina aqui", clear: "Limpar",
    submit: "Guardar atleta", cancel: "Cancelar", close: "Fechar",
    waiver: "Termo de responsabilidade", scrollEnd: "Percorre o documento até ao fim para continuar.", endReached: "Chegaste ao fim do documento.", toSign: "Continuar", docFail: "Não foi possível carregar o documento. Fecha esta janela e tenta outra vez.",
    overview: "Resumo da compra", normalPrice: "Preço normal", total: "Total", subtotal: "Subtotal (s/ IVA)", vat: "IVA ({n}%)", fee: "Taxa de administração", inclTax: "IVA incl.", secure: "Pagamento seguro por Stripe.", payNow: "Pagar {amount}",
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
    e_required: "Preenche os campos assinalados (verifica o número de telemóvel).", e_consent: "Confirma as declarações para continuar.", e_perso: "Preenche os teus dados de atleta e assina para continuar.",
    e_duplicate_email: "Cada atleta precisa de um email diferente.", e_gender_mismatch: "Os géneros dos atletas não correspondem ao escalão escolhido.",
    e_sold_out: "Esta categoria acabou de esgotar.", e_closed: "As inscrições ainda não abriram.", e_generic: "Algo correu mal. Tenta outra vez.",
    e_rate_limited: "Demasiadas tentativas. Espera uns minutos e tenta outra vez.", e_too_many_holds: "Já tens reservas em curso. Termina uma, ou espera que expirem.", e_captcha: "Não conseguimos confirmar que não és um robô. Tenta outra vez.",
    e_invite: "Abre o link pessoal que recebeste por email (o botão do email).", e_invite_used: "Este link pessoal já foi usado para concluir uma inscrição.",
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
      { code: "solo", team_size: 1, price_cents: 9800, on_sale: true, remaining: 180 },
      { code: "duo", team_size: 2, price_cents: 18000, on_sale: true, remaining: 100 },
      { code: "crew4", team_size: 4, price_cents: 34000, on_sale: true, remaining: 50 },
    ];
    return {
      types: async () => types,
      prices: async () => null,
      reserve: async (code, men, women, captcha) => { window.__lastReserve = { code, men, women, captcha }; return { ok: true, token: "preview", expires_at: new Date(Date.now() + 30 * 60000).toISOString(), price_cents: types.find((x) => x.code === code).price_cents }; },
      save: async (token, buyer, athletes) => { window.__lastSave = { buyer, athletes }; return { ok: true }; },
      release: async () => ({ ok: true }),
      get: async () => ({ ok: false }),
      checkout: async () => ({ ok: false, error: "preview" }),
      getInvite: async () => ({ ok: true, done: false, ticket_type: "duo", team_size: 2, men: 1, women: 1, lang, email: "colega@exemplo.pt", position: 2, genders: ["female"], captain: "Ana Silva" }),
      completeInvite: async (token, athlete) => { window.__lastInvite = athlete; return { ok: true }; },
    };
  }
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
  const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) throw error; return data; };
  return {
    types: () => rpc("ticket_availability"),
    prices: async () => {
      const r = await fetch(SUPABASE_URL + "/functions/v1/ticket-prices", { headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY } });
      const j = await r.json();
      window.__disc = j && j.ok && j.discount && j.discount.percent > 0 ? j.discount : null;
      return j && j.ok ? j.prices : null;
    },
    // a reserva passa pela Edge Function reserve-ticket (anti-bot + limites por IP)
    reserve: async (code, men, women, captcha) => {
      const r = await fetch(SUPABASE_URL + "/functions/v1/reserve-ticket", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY },
        body: JSON.stringify({ type: code, men, women, lang, captcha, invite: (() => { try { const w = new URLSearchParams(location.search).get("w"); if (w) sessionStorage.setItem("wl_invite", w); return w || sessionStorage.getItem("wl_invite") || undefined; } catch (_) { return undefined; } })() }),
      });
      return r.json();
    },
    save: (token, buyer, athletes) => rpc("save_registration_details", { p_token: token, p_buyer: buyer, p_athletes: athletes }),
    release: (token) => rpc("release_ticket", { p_token: token }),
    get: (token) => rpc("get_registration", { p_token: token }),
    // convite de equipa: o colega completa os seus dados e assina
    getInvite: (token) => rpc("get_invite", { p_token: token }),
    completeInvite: (token, athlete) => rpc("complete_invite", { p_token: token, p_athlete: athlete }),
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

// Nome da equipa: mesma lógica de public.team_name_ok (migração 20261221000000_team_name.sql); o servidor volta a validar.
function teamNameOk(p) {
  const s = String(p || "").trim();
  if (s.length < 2 || s.length > 30 || !/^[\p{L}\p{N} '.&-]+$/u.test(s)) return false;
  const n = s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[@$013457]/g, (c) => ({ "@": "a", $: "s", 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t" }[c]));
  const flat = n.replace(/[^a-z]/g, "");
  if (flat.length < 2 || /(.)\1{3}/.test(n)) return false;
  if (/(hitler|nazi|fascis|mussolini|kkk|whitepower|holocaust|jihad|estupr|pedofil|pedophil|paedo|nigg|faggot|caralh|foder|fodasse|merd|cabrao|paneleir|punheta|fuck|shit|bitch|cunt|pussy|whore|slut|asshole|bastard|dickhead|motherf)/.test(flat)) return false;
  const bad = ["cu", "cona", "puta", "putas", "dick", "cock", "ass", "rape", "sex", "porn", "porno", "heil", "isis", "retard", "foda", "fodas"];
  return n.replace(/[^a-z]+/g, " ").trim().split(" ").every((w) => !bad.includes(w) && !(w.length >= 4 && (!/[aeiouy]/.test(w) || /[^aeiouy]{6}/.test(w))));
}

// ---------- Estado ----------
const state = { step: "loading", types: [], code: null, division: null, women: 1, token: null, expiresAt: null, price: 0, buyer: {}, athletes: [], error: null, bad: [], busy: false };
let api, tick;
// convite de equipa aberto por um colega (?invite=...): { token, genders, position, captain }
let inv = null;
const pickGender = () => true;
const root = document.getElementById("app"), side = document.getElementById("side");
const doc = document.getElementById("doc");
const type = () => state.types.find((x) => x.code === state.code) || null;
const unitPrice = (totalCents, qty) => Math.round(totalCents / Math.max(1, qty));
const discPct = () => (window.__disc ? window.__disc.percent : 0);
const afterDisc = (c) => c - Math.round(c * discPct() / 100);
// ---------- PostHog: todos os passos do funil (eventos reg_*) ----------
const SRC = (() => { try { const s = qs.get("src"); if (s) sessionStorage.setItem("reg_src", s); return sessionStorage.getItem("reg_src") || document.referrer && new URL(document.referrer).hostname || "direct"; } catch { return "direct"; } })();
const track = (name, extra = {}) => {
  try {
    const ty = state.code ? state.types.find((x) => x.code === state.code) : null;
    const price = state.token && state.price ? state.price : ty ? ty.price_cents : undefined;
    const base = { ticket: state.code || undefined, team_size: ty ? ty.team_size : undefined, price_cents: price, final_cents: price ? afterDisc(price) : undefined, discount_pct: discPct() || undefined, lang, src: SRC, with_invite: !!(qs.get("w") || sessionStorage.getItem("wl_invite")), reg_step: state.step };
    if (window.phTrack) window.phTrack(name, { ...base, ...extra });
  } catch {}
};
let lastStep = null;
// o escalão resulta do género que cada atleta indica nos dados; a reserva só guarda um valor provisório
const comp = () => ({ men: type().team_size, women: 0 });
const blankAthletes = (n) => Array.from({ length: n }, () => ({ done: false, first_name: "", last_name: "", email: "", gender: "", emergency_name: "", emergency_phone: "", signature: "" }));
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
  if (doc.open) doc.close();
  destroyCheckout(); pay = null;
  render();
}

// ---------- Vistas ----------
function viewSelect() {
  const cur = type();
  const cats = state.types.map((x) => {
    const out = x.remaining <= 0;
    const each = money(unitPrice(afterDisc(x.price_cents), x.team_size));
    const was = discPct() ? `<s class="was">${money(unitPrice(x.price_cents, x.team_size))}</s>` : "";
    return `<button type="button" class="cat${cur && cur.code === x.code ? " on" : ""}" data-act="type" data-v="${x.code}"${out ? " disabled" : ""}>
      <span class="cat-n"><i>.</i>${NAMES[x.code] || esc(x.code)}${discPct() ? `<em class="eb">Early bird -${discPct()}%</em>` : ""}</span>
      <span class="cat-s">${x.team_size === 1 ? t("one") : t("team", { n: x.team_size })}</span>
      <span class="cat-p">${out ? t("soldout") : `${was}${each}<small>${t("perAthlete")}</small>`}</span></button>`;
  }).join("");
  let div = "";
  return `<h1 style="font-size:clamp(26px,3.8vw,38px)">${t("pick")}</h1><p class="sub">${t("pickSub")}</p><div class="cats">${cats}</div>${div}${msg()}
    <button type="button" class="go" data-act="reserve"${cur && !state.busy && (!TS_KEY || tsToken) ? "" : " disabled"}>${t("cont")}</button>`;
}

function viewDetails() {
  const b = state.buyer, cur = type(), badc = (n) => (state.bad.includes(n) ? "bad" : "");
  const inp = (name, ph, kind = "text", auto = "", max = 60) => `<div class="f"><input type="${kind}" name="${name}" placeholder="${esc(ph)}" aria-label="${esc(ph)}" value="${esc(b[name])}" maxlength="${max}"${auto ? ` autocomplete="${auto}"` : ""} class="${badc(name)}" /></div>`;
  const tog = (name, title, desc) => `<label class="tog ${badc(name)}"><input type="checkbox" name="${name}"${b[name] ? " checked" : ""} /><span class="sw"></span><b>${t(title)}</b><span class="d">${t(desc)}</span></label>`;
  const pcc = b.phone_cc || "PT", cc = b.country || "PT", ecc = b.em_cc || pcc;
  const team = !inv && cur.team_size > 1, myName = `${b.first_name || ""} ${b.last_name || ""}`.trim();
  const gender = pickGender() ? `<p class="lbl">${t("gender")}</p><div class="f"><select name="gender" aria-label="${t("gender")}" class="${badc("gender")}"><option value=""${b.gender ? "" : " selected"} disabled>${t("gender")}</option><option value="female"${b.gender === "female" ? " selected" : ""}>${t("female")}</option><option value="male"${b.gender === "male" ? " selected" : ""}>${t("male")}</option></select></div>` : "";
  // quem inscreve é o atleta 1, com os dados desta página; os colegas recebem um email para preencherem os seus e assinarem
  const rows = state.athletes.map((a, i) => i === 0 ? `<div class="tk${myName && EMAIL.test(b.email || "") ? " ok" : ""}">
      <em class="tk-n">01</em>
      <div><b id="a1-n">${esc(myName) || t("captain")}</b><span id="a1-e">${esc(b.email) || t("a1Hint")}</span></div></div>`
    : `<div class="tk${EMAIL.test(a.email) ? " ok" : ""}">
      <em class="tk-n">${String(i + 1).padStart(2, "0")}</em>
      <div><b>${t("athlete", { n: i + 1 })}</b><div class="f" style="margin:10px 0 0"><input type="email" name="mate_${i}" placeholder="${t("mateEmail", { n: i + 1 })}" aria-label="${t("mateEmail", { n: i + 1 })}" value="${esc(a.email)}" maxlength="254" autocomplete="off" class="${badc("mate_" + i)}" /></div></div></div>`).join("");
  if (state.step === "team") return `<form id="f" novalidate><h1>${t("teamStep")}</h1>
    <h2>${t("teamL")}</h2>${inp("team_name", t("teamPh"), "text", "off", 30)}<p class="hint" style="margin:-6px 0 14px">${t("teamH")}</p>
    <h2>${t("perso")}</h2><p class="sub">${t("persoSub")}</p><div class="tks">${rows}</div>${tog("mates_ok", "matesOk", "matesOkD")}
    ${msg()}
    <button type="submit" class="go"${state.busy ? " disabled" : ""}>${t("toPay")}</button>
    <button type="button" class="back" data-act="toDetails">${t("backD")}</button></form>`;
  return `<form id="f" novalidate><h1>${t(inv ? "invT" : "yours")}</h1>${inv ? `<p class="sub">${t("invP", { captain: esc(inv.captain), type: NAMES[state.code] || esc(state.code) })}</p>` : (team ? `<p class="sub">${t("repNote")}</p>` : "")}
    <p class="lbl">${t("nameL")}</p>
    <div class="row">${inp("first_name", t("first"), "text", "given-name")}${inp("last_name", t("last"), "text", "family-name")}</div>
    ${gender}
    <p class="lbl">${t("emailL")}</p>${inv ? `<div class="f"><input type="email" name="email" value="${esc(b.email)}" aria-label="${t("email")}" readonly /></div>` : inp("email", t("email"), "email", "email", 254)}
    ${inv ? "" : `<p class="lbl">${t("phoneL")}</p>
    <div class="f tel"><label class="cc"><img src="${flag(pcc)}" alt="" /><span>+${DIAL[pcc]}</span><select name="phone_cc" aria-label="${t("prefix")}" autocomplete="tel-country-code">${countryOpts(Object.keys(DIAL), pcc, true)}</select></label>
      <input type="tel" name="phone" placeholder="${t("phone")}" aria-label="${t("phone")}" value="${esc(b.phone)}" maxlength="15" inputmode="tel" autocomplete="tel-national" class="${badc("phone")}" /></div>
    <p class="lbl">${t("addrL")}</p>${inp("street", t("street"), "text", "street-address", 120)}
    <div class="row pc">${inp("postal_code", t("postal"), "text", "postal-code", 16)}${inp("city", t("city"), "text", "address-level2", 80)}</div>
    <div class="f"><label class="cc"><img src="${flag(cc)}" alt="" /><span>${esc(region(cc))}</span><select name="country" aria-label="${t("country")}" autocomplete="country">${countryOpts(CODES, cc, false)}</select></label></div>
    <p class="lbl">${t("nifL")}</p>${inp("nif", t("nif"), "text", "off", 20)}
    `}
    <h2>${t("stpEm")}</h2>
    ${inp("em_name", t("emName"), "text", "", 120)}
    <div class="f tel"><label class="cc"><img src="${flag(ecc)}" alt="" /><span>+${DIAL[ecc]}</span><select name="em_cc" aria-label="${t("prefix")}">${countryOpts(Object.keys(DIAL), ecc, true)}</select></label>
      <input type="tel" name="em_num" placeholder="${t("emPhone")}" aria-label="${t("emPhone")}" value="${esc(b.em_num)}" maxlength="15" inputmode="tel" autocomplete="off" class="${badc("em_phone")}" /></div>
    <h2>${t("waiver")}</h2><div class="docbox ${badc("docbox")}" id="docbox" style="margin-top:14px"></div>
    <label class="tog ${badc("waiver_ok")}"><input type="checkbox" name="waiver_ok"${sign.read ? "" : " disabled"}${sign.read && b.waiver_ok ? " checked" : ""} /><span class="sw"></span><b>${t("waiverOk")}</b><span class="d">${t("waiverOkD")}</span></label>
    ${tog("rules", "rules", "rulesD")}${tog("privacy", "privacy", "privacyD")}
    ${msg()}
    <button type="submit" class="go"${state.busy ? " disabled" : ""}>${t(inv ? "invSubmit" : team ? "contBtn" : "toPay")}</button>
    ${inv ? "" : `<button type="button" class="back" data-act="change">${t("change")}</button>`}</form>`;
}

function viewPayment() {
  const b = state.buyer;
  const base = state.price || (type()?.price_cents ?? 0);
  const amount = money(afterDisc(base));
  return `<h1>${t("payT")}</h1><dl class="sum">
    <div><dt>${t("buyer")}</dt><dd>${esc(b.first_name)} ${esc(b.last_name)}<br />${esc(b.email)}<br />+${DIAL[b.phone_cc]} ${esc(b.phone)}</dd></div>
    <div><dt>${t("addrL")}</dt><dd>${esc(b.street)}<br />${esc(b.postal_code)} ${esc(b.city)}<br />${esc(region(b.country))}</dd></div>
    <div><dt>${t("athletes")}</dt><dd>${esc(b.first_name)} ${esc(b.last_name)}</dd></div></dl>
    ${pay && pay.preview ? `<p class="note">${t("payNote")}</p>`
      : state.error === "pay" ? `${msg()}<button type="button" class="go" data-act="retry-pay">${t("retry")}</button>`
      : `<div id="checkout" class="co"><p>${t("payLoad")}</p></div><button type="button" class="go pay-go" data-act="pay-now">${t("payNow", { amount })}</button><p class="secure">${t("secure")}</p>`}
    <button type="button" class="back" data-act="edit">${t("edit")}</button>`;
}

function viewSide() {
  const cur = type();
  const full = state.token ? state.price : cur.price_cents;
  const price = afterDisc(full);
  const ebRow = discPct() ? `<div class="vat eb-row"><div><span>${t("normalPrice")}</span><s>${money(full)}</s></div><div><span class="eb-t">Early bird -${discPct()}%</span><span class="eb-t">-${money(full - price)}</span></div></div>` : "";
  const fee = feeOf(price);
  const total = price;
  const vat = Math.round((price - fee) * VAT / (100 + VAT)); // IVA só do preço do bilhete
  return `<button type="button" class="side-t" aria-expanded="false"><span>${t("total")}<small>.${NAMES[cur.code]} · ${t("inclTax")}</small></span><b>${money(total)}</b><i aria-hidden="true">⌃</i></button>
    <h2>${t("overview")}</h2>
    <div class="ev"><b><img src="/media/logo-24.png" alt="thechair.24" /></b><span>${t("when")}</span></div>
    <div class="ev" style="padding-top:0"><b>.${NAMES[cur.code]}</b></div>
    ${ebRow}
    <div class="vat"><div><span>${t("subtotal")} · ${t("ticketsLine", { n: cur.team_size })}</span><span>${money(price - fee - vat)}</span></div><div><span>${t("vat", { n: VAT })}</span><span>${money(vat)}</span></div></div>
    <div class="fee"><span>${t("fee")}</span><span>${money(fee)}</span></div>
    <div class="ln tot"><span>${t("total")}<small>${t("inclTax")}</small></span><b>${money(total)}</b></div>
    <p class="incl-n">${t("incl")}</p>`;
}

side.addEventListener("click", (e) => {
  if (!e.target.closest(".side-t")) return;
  const o = side.classList.toggle("open");
  side.querySelector(".side-t").setAttribute("aria-expanded", o);
});

const msg = () => (state.error ? `<p class="msg" role="alert">${t("e_" + state.error)}${state.error === "generic" && window.__lastErr ? ` <small style="opacity:.7">(${esc(String(window.__lastErr))})</small>` : ""}</p>` : "");
const simple = (title, text, act, label) => `<h1>${t(title)}</h1>${text ? `<p class="sub">${t(text)}</p>` : ""}${act ? `<button type="button" class="go" data-act="${act}">${t(label)}</button>` : ""}`;

function render() {
  if (state.step !== lastStep && state.step !== "loading") {
    lastStep = state.step;
    track("reg_step_" + state.step, state.step === "done" ? { value: (state.price ? afterDisc(state.price) : 0) / 100, currency: "EUR" } : {});
  }
  document.documentElement.lang = lang;
  document.getElementById("when").textContent = t("when");
  document.getElementById("timer-l").textContent = t("remaining");
  document.querySelectorAll("#lang button").forEach((x) => x.setAttribute("aria-pressed", x.dataset.lang === lang));
  const isTeam = !inv && !!type() && type().team_size > 1;
  let order = { select: 0, details: 1, team: 2, payment: 2, confirming: 2, done: 2, slow: 2, refunded: 2 }[state.step];
  if (isTeam && state.step !== "team" && order === 2) order = 3;
  document.getElementById("steps").innerHTML = (isTeam ? ["s1", "s2", "s2b", "s3"] : ["s1", "s2", "s3"]).map((k, i) => `<span class="${i === order ? "on" : ""}">${t(k)}</span>`).join("");
  root.innerHTML = {
    loading: () => `<p class="sub">${t("loading")}</p>`,
    select: viewSelect, details: viewDetails, team: viewDetails, payment: viewPayment,
    expired: () => simple("expT", "expP", "restart", "restart"),
    confirming: () => simple("confT", "confP"),
    done: () => `<h1>${t("doneT")}</h1><p class="sub">${state.buyer.email ? t("doneP", { email: esc(state.buyer.email) }) : t("doneP2")}</p>${type() && type().team_size > 1 ? `<p class="sub" style="font-size:18px;line-height:1.6;color:#fff">${t(type().team_size === 2 ? "doneDuo" : "doneTeam")}</p>` : ""}`,
    invite: viewDetails,
    inviteDone: () => simple("invDoneT", "invDoneP"),
    inviteBad: () => simple("invBadT", "invBadP"),
    inviteExpired: () => simple("invExpT", "invExpP"),
    slow: () => simple("slowT", "slowP"),
    refunded: () => simple("refT", "refP", "restart", "restart"),
    closed: () => simple("closedT", "closedP"),
    failed: () => simple("e_generic", null, "restart", "restart"),
  }[state.step]();
  tsBox.hidden = !TS_KEY || state.step !== "select";
  const showSide = (["details", "team", "payment", "confirming", "done", "slow"].includes(state.step) || (state.step === "select" && !!type())) && !!type();
  side.hidden = !showSide;
  document.getElementById("wrap").classList.toggle("two", showSide);
  side.dataset.step = state.step;
  if (showSide) side.innerHTML = viewSide();
  paintDocbox();
  if (state.step === "payment" && pay && pay.client_secret) queueMount();
}

// ---------- Dados do comprador ----------
// Formato "+351 912345678": prefixo, espaço e o número (assume +351 se vier só com 9 dígitos)
function fmtPhone(v) {
  const s = String(v || "").replace(/[\s().-]/g, "").replace(/^00/, "+");
  if (/^\d{9}$/.test(s)) return "+351 " + s;
  const m = s.match(/^\+(351)(\d{9})$/);
  return m ? "+351 " + m[2] : v;
}
function collect() {
  const f = document.getElementById("f");
  if (!f) return;
  const fd = new FormData(f), g = (k) => String(fd.get(k) ?? "").trim();
  const nb = { first_name: g("first_name"), last_name: g("last_name"), email: g("email").toLowerCase(), phone_cc: g("phone_cc"), phone: g("phone"), street: g("street"), postal_code: g("postal_code"), city: g("city"), country: g("country"), gender: g("gender"), team_name: g("team_name"), em_name: g("em_name"), em_cc: g("em_cc"), em_num: g("em_num"), em_phone: DIAL[g("em_cc")] ? "+" + DIAL[g("em_cc")] + " " + g("em_num") : g("em_num"), nif: g("nif"), privacy: fd.has("privacy"), terms: fd.has("privacy"), rules: fd.has("rules"), mates_ok: fd.has("mates_ok"), waiver_ok: fd.has("waiver_ok") };
  // só actualiza os campos presentes neste passo (os outros mantêm-se)
  const old = state.buyer || {};
  state.buyer = {};
  for (const k of Object.keys(nb)) {
    const present = k === "em_phone" ? f.elements.namedItem("em_num") : f.elements.namedItem(k);
    state.buyer[k] = present ? nb[k] : old[k];
  }
  state.athletes.forEach((a, i) => { if (i > 0) a.email = g("mate_" + i).toLowerCase(); });
}

// Portugal: 9 dígitos (2, 3 ou 9 à frente); outros países: 7 a 14 dígitos
const phoneOut = (cc, num) => "+" + DIAL[cc] + " " + String(num || "").replace(/\D/g, "");
function phoneOk(cc, num) {
  const d = String(num || "").replace(/[\s.-]/g, "");
  if (!DIAL[cc] || !/^\d+$/.test(d)) return false;
  return cc === "PT" ? /^[239]\d{8}$/.test(d) : d.length >= 7 && d.length <= 14;
}

function validateTeam() {
  const b = state.buyer;
  if (!inv && type().team_size > 1 && !teamNameOk(b.team_name)) return [["team_name"], "team_name"];
  const mates = state.athletes.map((a, i) => (i > 0 && !EMAIL.test(a.email) ? "mate_" + i : null)).filter(Boolean);
  if (mates.length) return [mates, "mates"];
  const mails = state.athletes.map((a, i) => (i === 0 ? b.email : a.email));
  const dup = mails.map((x, i) => (i > 0 && mails.indexOf(x) !== i ? "mate_" + i : null)).filter(Boolean);
  if (dup.length) return [dup, "duplicate_email"];
  if (!inv && type().team_size > 1 && !b.mates_ok) return [["mates_ok"], "mates_consent"];
  return null;
}

// part: "team" (passo da equipa), "details" (só os dados, antes da equipa) ou "all"
function validate(part = "all") {
  if (part === "team") return validateTeam() || [[], null];
  const b = state.buyer, bad = [];
  if (!b.first_name) bad.push("first_name");
  if (!b.last_name) bad.push("last_name");
  if (!inv) {
    if (!EMAIL.test(b.email)) bad.push("email");
    if (!phoneOk(b.phone_cc, b.phone)) bad.push("phone");
    if (b.street.length < 3) bad.push("street");
    if (b.postal_code.length < 2) bad.push("postal_code");
    if (!b.city) bad.push("city");
  }
  if (pickGender() && !["male", "female"].includes(b.gender)) bad.push("gender");
  if (part === "all" && !inv && type().team_size > 1 && !teamNameOk(b.team_name)) return [["team_name"], "team_name"];
  if (b.em_name.length < 2) bad.push("em_name");
  if (!phoneOk(b.em_cc, b.em_num)) bad.push("em_phone");
  if (bad.length) return [bad, "required"];
  const digits = (s) => String(s || "").replace(/\D/g, ""), norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const myPhone = inv ? "" : digits("+" + DIAL[b.phone_cc] + b.phone);
  if ((myPhone && digits(b.em_phone) === myPhone) || norm(b.em_name) === norm(b.first_name + " " + b.last_name)) return [["em_phone", "em_name"], "emergency_same"];
  if (!sign.read) return [["docbox", "waiver_ok"], "sign"];
  if (!b.waiver_ok) return [["waiver_ok"], "sign"];
  const noConsent = ["rules", "privacy"].filter((k) => !b[k]);
  if (noConsent.length) return [noConsent, "consent"];
  if (part === "all") return validateTeam() || [[], null];
  return [[], null];
}

// ---------- Termo de responsabilidade: lido até ao fim e aceite numa caixa, na própria página ----------
const sign = { read: false, version: null };
function resetSign() { sign.read = false; sign.version = null; }
const genderOf = () => state.buyer.gender;

function paintDocbox() {
  const box = document.getElementById("docbox");
  if (!box) return;
  // a caixa de aceitação só fica disponível depois de o documento ser lido até ao fim
  const ck = document.querySelector('#f [name="waiver_ok"]');
  if (ck) ck.disabled = !sign.read;
  if (!sign.read) { box.innerHTML = `<button type="button" class="prev" data-open-doc aria-label="${t("openDoc")}"><canvas></canvas></button><div class="dl"><span class="pdf">PDF</span><div><b>${t("waiver")}</b><small>${t("review")}</small></div></div><button type="button" class="ghost" data-open-doc>${t("openDoc")} →</button>`; paintPreview(box); return; }
  box.innerHTML = `<div class="dl ok"><span class="pdf">✓</span><div><b>${t("docRead")}</b><button type="button" class="lnk" data-open-doc>${t("again")}</button></div></div>`;
}


// ---------- Documento (PDF): tem de ser lido até ao fim ----------
let pdfLib, docRun = 0;
const pdfP = {};
function loadPdf() {
  const w = waiver();
  return (pdfP[w.version] ??= (async () => {
    pdfLib ??= await import(PDFJS + "pdf.min.mjs");
    pdfLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs";
    return pdfLib.getDocument(w.url).promise;
  })().catch((e) => { delete pdfP[w.version]; throw e; }));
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
  if (e.target.closest("#doc-ok")) { if (!sign.read) { sign.read = true; track("reg_waiver_read"); sign.version = waiver().version; doc.close(); paintDocbox(); document.getElementById("docbox")?.classList.remove("bad"); } else doc.close(); }
  else if (e.target.closest("[data-close]")) doc.close();
});

// ---------- Pagamento (Stripe Checkout Elements) ----------
let stripeJs, checkout = null, checkoutActions = null, paymentEl = null, pay = null, mountQ = Promise.resolve(), payBusy = false;
function loadStripe() {
  return (stripeJs ??= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://js.stripe.com/endive/stripe.js";
    s.onload = () => res(window.Stripe);
    s.onerror = () => { stripeJs = null; s.remove(); rej(new Error("stripe.js")); };
    document.head.appendChild(s);
  }));
}
function stripeAppearance() {
  return {
    theme: "night",
    variables: {
      colorPrimary: "#ebff00",
      colorBackground: "#0a0a0a",
      colorText: "#f1f0ea",
      colorDanger: "#ff6b6b",
      colorTextSecondary: "#b3b2ac",
      borderRadius: "12px",
      spacingUnit: "4px",
      fontFamily: '"Codec Num", "Codec Pro", "Helvetica Neue", Arial, sans-serif',
    },
    rules: {
      ".Input": { backgroundColor: "#0f0f0f", border: "1px solid #2b2b2b" },
      ".Input:focus": { border: "1px solid #ebff00", boxShadow: "0 0 0 1px #ebff00" },
      ".Tab": { backgroundColor: "#0f0f0f", border: "1px solid #2b2b2b" },
      ".Tab:hover": { color: "#f1f0ea" },
      ".Tab--selected": { border: "1px solid #ebff00", color: "#f1f0ea" },
      ".Label": { color: "#c2c1bb" },
      ".Error": { color: "#ff8b8b" },
      ".AccordionItem": { border: "1px solid #232323", backgroundColor: "#0b0b0b" },
    },
  };
}
function destroyCheckout() {
  if (paymentEl) { try { paymentEl.destroy?.(); } catch {} paymentEl = null; }
  if (checkout) { try { checkout.destroy?.(); } catch {} checkout = null; }
  checkoutActions = null;
  payBusy = false;
}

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
    track("reg_checkout_created");
    pay = res; render();
  } catch (e) { console.error(e); track("reg_checkout_failed", { error: String((e && e.message) || e).slice(0, 80) }); if (state.step === "payment") { state.error = "pay"; render(); } }
}

// só pode existir um formulário da Stripe de cada vez: as montagens fazem fila
function queueMount() {
  mountQ = mountQ.then(async () => {
    if (state.step !== "payment" || !pay || !pay.client_secret || !document.getElementById("checkout")) return;
    const StripeCtor = await loadStripe();
    destroyCheckout();
    const stripe = StripeCtor(pay.publishable_key, { locale: lang === "pt" ? "pt" : "en" });
    const initCheckout = stripe.initCheckoutElementsSdk || stripe.initCheckout;
    if (typeof initCheckout !== "function") throw new Error("stripe-checkout-elements-unavailable");

    const co = initCheckout.call(stripe, {
      clientSecret: pay.client_secret,
      elementsOptions: {
        appearance: stripeAppearance(),
        loader: "auto",
      },
    });

    const loaded = await co.loadActions();
    if (!loaded || loaded.type !== "success" || !loaded.actions) throw new Error("checkout-load-actions");

    // acordeão sempre aberto e sem espaçamento animado: a altura não salta quando se muda de método
    const el = co.createPaymentElement({ layout: { type: "accordion", defaultCollapsed: false, radios: "never", spacedAccordionItems: false } });
    if (el?.on) {
      el.on("loaderror", (ev) => { throw new Error((ev && ev.error && ev.error.message) || "payment-element-loaderror"); });
    }
    const box = document.getElementById("checkout");
    if (state.step !== "payment" || !box) { try { el.destroy?.(); } catch {} return; }

    checkout = co;
    checkoutActions = loaded.actions;
    paymentEl = el;
    box.replaceChildren();
    el.mount("#checkout");
    track("reg_payment_form_loaded");
  }).catch((e) => { console.error(e); track("reg_payment_form_failed", { error: String((e && e.message) || e).slice(0, 80) }); if (state.step === "payment") { pay = null; state.error = "pay"; render(); } });
}

function showPayError(text) {
  let p = document.getElementById("pay-err");
  if (!p) {
    p = document.createElement("p"); p.id = "pay-err"; p.className = "msg"; p.setAttribute("role", "alert");
    const btn = document.querySelector('[data-act="pay-now"]');
    if (btn) btn.before(p);
  }
  p.textContent = text || t("e_pay");
}

async function submitPayment() {
  if (!checkoutActions || payBusy || state.step !== "payment") return;
  payBusy = true;
  track("reg_pay_clicked");
  document.getElementById("pay-err")?.remove();
  const btn = document.querySelector('[data-act="pay-now"]');
  if (btn) btn.disabled = true;
  try {
    // o return_url já foi definido ao criar a sessão (create-checkout)
    const result = await checkoutActions.confirm({ redirect: "if_required" });
    if (result?.type === "error") { track("reg_pay_error", { error: String(result?.error?.code || result?.error?.type || "error"), message: String(result?.error?.message || "").slice(0, 120) }); showPayError(result?.error?.message); return; }
    track("reg_pay_submitted");
    await confirmPayment();
  } catch (e) {
    console.error(e); track("reg_pay_error", { error: "exception", message: String((e && e.message) || e).slice(0, 120) });
    showPayError(e && e.message);
  } finally {
    payBusy = false;
    const b = document.querySelector('[data-act="pay-now"]');
    if (b) b.disabled = false;
  }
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
  // os preços vêm do Stripe (Edge Function ticket-prices); se falhar, ficam os da base de dados
  try {
    const p = await api.prices();
    if (p) state.types.forEach((x) => { if (p[x.code] > 0) x.price_cents = p[x.code]; });
  } catch (e) { console.error(e); }
  if (!state.types.some((x) => x.on_sale)) { state.step = "closed"; return false; }
  state.types = state.types.filter((x) => x.on_sale);
  return true;
}

async function reserve() {
  state.busy = true; state.error = null; render();
  track("reg_reserve_clicked");
  try {
    const c = comp(), res = await api.reserve(state.code, c.men, c.women, TS_KEY ? takeCaptcha() : undefined);
    if (!res || !res.ok) {
      window.__lastErr = res && res.error;
      state.error = ["sold_out", "closed", "rate_limited", "too_many_holds", "captcha", "invite", "invite_used"].includes(res && res.error) ? res.error : "generic";
      track("reg_reserve_failed", { error: (res && res.error) || "unknown" });
      if (res && res.error === "sold_out") { await loadTypes(); state.code = null; state.division = null; }
    } else {
      track("reg_reserved", { ticket: state.code });
      state.token = res.token; state.expiresAt = new Date(res.expires_at).getTime(); state.price = res.price_cents;
      state.athletes = blankAthletes(type().team_size);
      state.buyer = {}; state.bad = []; resetSign(); saveToken(res.token); state.step = "details"; startTimer();
    }
  } catch (e) { console.error(e); window.__lastErr = "net:" + (e && e.message); state.error = "generic"; track("reg_reserve_failed", { error: "network" }); }
  state.busy = false; render(); scrollTo(0, 0);
}

async function submitDetails() {
  collect();
  const isTeam = type().team_size > 1, onTeam = state.step === "team";
  const [bad, err] = validate(isTeam ? (onTeam ? "team" : "details") : "all");
  state.bad = bad; state.error = err;
  if (err) { track("reg_validation_error", { error: err, fields: bad.join(",") }); render(); const el = root.querySelector(".bad"); if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
  if (isTeam && !onTeam) { track("reg_details_submitted"); state.step = "team"; render(); scrollTo(0, 0); return; }
  track(onTeam ? "reg_team_submitted" : "reg_details_submitted");
  state.busy = true; render();
  try {
    const b = state.buyer;
    const buyer = { first_name: b.first_name, last_name: b.last_name, email: b.email, phone: phoneOut(b.phone_cc, b.phone), street: b.street, postal_code: b.postal_code, city: b.city, country: b.country, nif: b.nif || undefined, team_name: type().team_size > 1 ? b.team_name : undefined, privacy: true, terms: true, mates_consent: b.mates_ok === true };
    const athletes = state.athletes.map((a, i) => i > 0 ? { email: a.email } : ({ first_name: b.first_name, last_name: b.last_name, email: b.email, gender: genderOf(), emergency_name: b.em_name, emergency_phone: DIAL[b.em_cc] ? phoneOut(b.em_cc, b.em_num) : b.em_phone, terms: true, waiver_accepted: true, waiver_version: sign.version || waiver().version }));
    const res = await api.save(state.token, buyer, athletes);
    if (res && res.ok) { track("reg_details_saved"); state.step = "payment"; }
    else if (res && res.error === "expired") { state.busy = false; return expire(); }
    else { track("reg_details_save_failed", { error: (res && res.error) || "unknown" }); window.__lastErr = res && res.error; state.error = res && res.error === "invalid_team_name" ? "team_name" : ["duplicate_email", "gender_mismatch", "emergency_same"].includes(res && res.error) ? res.error : "generic"; }
  } catch (e) { console.error(e); window.__lastErr = "net:" + (e && e.message); state.error = "generic"; }
  state.busy = false; render();
  if (state.step === "payment") { scrollTo(0, 0); startPayment(); }
}

// convite: o colega preenche os seus dados e assina na própria página
async function submitInvite() {
  collect();
  const [bad, err] = validate();
  state.bad = bad; state.error = err;
  if (err) { render(); const el = root.querySelector(".bad"); if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
  state.busy = true; render();
  const b = state.buyer;
  let res = null;
  try { res = await api.completeInvite(inv.token, { first_name: b.first_name, last_name: b.last_name, gender: genderOf(), emergency_name: b.em_name, emergency_phone: DIAL[b.em_cc] ? phoneOut(b.em_cc, b.em_num) : b.em_phone, terms: true, waiver_accepted: true, waiver_version: sign.version || waiver().version }); } catch (e) { console.error(e); }
  state.busy = false;
  if (res && res.ok) { state.step = "inviteDone"; render(); scrollTo(0, 0); return; }
  if (res && res.error === "already_done") { state.step = "inviteDone"; return render(); }
  state.error = res && res.error === "gender_full" ? "gender_mismatch" : "generic"; render();
}

async function backToSelect() {
  const token = state.token;
  stopTimer(); saveToken(null); state.token = null; state.error = null; state.bad = []; state.step = "loading"; render();
  try { if (token) await api.release(token); await loadTypes(); if (state.step !== "closed") state.step = "select"; }
  catch (e) { console.error(e); state.step = "failed"; }
  render();
}

root.addEventListener("click", (e) => {
  if (e.target.closest("[data-open-doc]")) { track("reg_waiver_opened"); return openDoc(); }
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled) return;
  const act = b.dataset.act, v = b.dataset.v;
  if (act === "type") { state.code = v; track("reg_ticket_selected", { ticket: v }); }
  if (act === "change" || act === "edit" || act === "toDetails" || act === "retry-pay") track("reg_" + act.replace("-", "_"));
  if (act === "type") { state.code = v; state.division = null; state.women = Math.max(1, Math.floor(type().team_size / 2)); state.error = null; render(); }
  else if (act === "division") { state.division = v; render(); }
  else if (act === "women") { state.women = Math.min(type().team_size - 1, Math.max(1, state.women + Number(v))); render(); }
  else if (act === "reserve") reserve();
  else if (act === "change" || act === "restart") { state.code = null; state.division = null; backToSelect(); }
  else if (act === "edit") { destroyCheckout(); pay = null; state.step = type().team_size > 1 ? "team" : "details"; state.error = null; render(); }
  else if (act === "toDetails") { collect(); state.step = "details"; state.error = null; state.bad = []; render(); scrollTo(0, 0); }
  else if (act === "retry-pay") { state.error = null; render(); startPayment(); }
  else if (act === "pay-now") submitPayment();
});
root.addEventListener("change", (e) => {
  const s = e.target;
  if (s.name !== "phone_cc" && s.name !== "country") return;
  const l = s.closest(".cc");
  l.querySelector("img").src = flag(s.value);
  l.querySelector("span").textContent = s.name === "phone_cc" ? "+" + DIAL[s.value] : region(s.value);
});
root.addEventListener("submit", (e) => { e.preventDefault(); if (!state.busy) (inv ? submitInvite() : submitDetails()); });
// a linha do atleta 1 acompanha o que se escreve nos dados
root.addEventListener("input", (e) => {
  const n = document.getElementById("a1-n");
  if (!n || !["first_name", "last_name", "email"].includes(e.target.name)) return;
  const f = e.target.form, v = (k) => f.elements[k].value.trim(), name = `${v("first_name")} ${v("last_name")}`.trim();
  n.textContent = name || t("captain");
  document.getElementById("a1-e").textContent = v("email") || t("a1Hint");
  n.closest(".tk").classList.toggle("ok", !!name && EMAIL.test(v("email")));
});
document.getElementById("lang").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  collect(); track("reg_lang_changed", { to: b.dataset.lang }); lang = b.dataset.lang; try { localStorage.setItem("lang", lang); } catch {} render();
});

// ---------- Arranque ----------
(async () => {
  render();
  try {
    api = await makeApi();
    let token = null; try { token = sessionStorage.getItem(TOKEN_KEY); } catch {}
    const res = token ? await api.get(token) : null;
    const open = await loadTypes();
    // link de convite: um colega de equipa vem completar os seus dados e assinar
    const invTok = qs.get("invite");
    if (invTok) {
      const r = /^[0-9a-f-]{36}$/i.test(invTok) ? await api.getInvite(invTok) : null;
      if (!r || !r.ok) { state.step = r && ["deadline", "unavailable"].includes(r.error) ? "inviteExpired" : "inviteBad"; return render(); }
      let stored = null; try { stored = localStorage.getItem("lang"); } catch {}
      if (!stored && S[r.lang]) lang = r.lang;
      state.types = [{ code: r.ticket_type, team_size: r.team_size, price_cents: 0 }]; state.code = r.ticket_type;
      state.division = r.women === 0 ? "men" : r.men === 0 ? "women" : "mixed";
      state.athletes = blankAthletes(1); state.buyer = { email: r.email };
      inv = { token: invTok, genders: r.genders || [], position: r.position, captain: r.captain };
      state.step = r.done ? "inviteDone" : "invite";
      return render();
    }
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
