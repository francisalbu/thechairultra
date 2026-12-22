// Dashboard privado das inscrições (admin.html).
// O acesso é controlado no Supabase: só as contas listadas em public.admins conseguem ler ou mudar alguma coisa
// (ver supabase/migrations/20261211000100_admin.sql). Esta página, sozinha, não dá acesso a nada.
// Pré-visualização com dados de exemplo: http://localhost:8000/admin.html?preview

const SUPABASE_URL = "https://exxqaluncgpzbopeikdh.supabase.co";
const SUPABASE_KEY = "sb_publishable_vxKOlEHNuY4ergTKLGWHwg_ZbgTzltC";
const NAMES = { solo: ".solo", duo: ".duos", crew4: ".crews" };
const STATUS = { paid: "Paga", hold: "Em reserva", expired: "Expirada", cancelled: "Cancelada", refunded: "Reembolsada" };
const TABS = [["all", "Todas"], ["paid", "Pagas"], ["hold", "Em reserva"], ["expired", "Expiradas"], ["cancelled", "Canceladas"], ["refunded", "Reembolsadas"]];
const PAGES = [["overview", "Visão geral"], ["registrations", "Inscrições"], ["teams", "Equipas"], ["athletes", "Atletas"], ["tickets", "Bilhetes"]];
const FEE_PCT = 3, VAT_PCT = 23;
const HOUR = 3600e3;

const qs = new URLSearchParams(location.search);
const PREVIEW = ["localhost", "127.0.0.1"].includes(location.hostname) && qs.has("preview");

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (cents) => new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
const when = (d) => (d ? new Date(d).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const ago = (d) => { const m = Math.max(0, Math.round((Date.now() - new Date(d)) / 60000)); return m < 1 ? "agora" : m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} d`; };
const name = (code) => NAMES[code] || code;
const division = (r) => (r.men + r.women < Math.max(1, r.athletes.length) || (r.men + r.women === 0) ? "Por definir" : r.women === 0 ? "Masculino" : r.men === 0 ? "Feminino" : r.men + r.women > 2 ? `Misto (${r.women}F/${r.men}M)` : "Misto");
const full = (x) => [x.first_name, x.last_name].filter(Boolean).join(" ");
// o preço final já inclui a taxa de administração (3%) e o IVA
const feeOf = (c) => c - Math.round(c / (1 + FEE_PCT / 100));
const charged = (r) => r.amount_paid_cents ?? r.price_cents;
const vatOf = (total) => Math.round((total - feeOf(total)) * VAT_PCT / (100 + VAT_PCT));
const pendingOf = (r) => r.athletes.filter((a) => !a.signed);
const isTeam = (r) => r.athletes.length > 1;
const leftText = (d) => {
  const ms = new Date(d) - Date.now();
  if (ms <= 0) return "Prazo terminado";
  const h = Math.floor(ms / HOUR), m = Math.floor((ms % HOUR) / 60000);
  return h >= 48 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${String(m).padStart(2, "0")}m`;
};

// ---------- API ----------
async function makeApi() {
  if (PREVIEW) return previewApi();
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
  const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) throw error; return data; };
  return {
    user: async () => (await sb.auth.getSession()).data.session?.user ?? null,
    login: async (email, password) => { const { data, error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error; return data.user; },
    logout: () => sb.auth.signOut(),
    dashboard: () => rpc("admin_dashboard"),
    update: (code, v) => rpc("admin_update_ticket_type", { p_code: code, p_price_cents: v.price_cents, p_capacity: v.capacity, p_on_sale: v.on_sale, p_hold_minutes: v.hold_minutes }),
    signature: (id) => rpc("admin_signature", { p_athlete: id }),
    extend: (id, hours) => rpc("admin_extend_deadline", { p_id: id, p_hours: hours }),
  };
}

// Dados de exemplo, só para ver o aspeto em localhost.
function previewApi() {
  const types = [
    { code: "solo", team_size: 1, price_cents: 9800, capacity: 250, hold_minutes: 30, on_sale: true, paid: 0, holds: 0 },
    { code: "duo", team_size: 2, price_cents: 18000, capacity: 150, hold_minutes: 30, on_sale: true, paid: 0, holds: 0 },
    { code: "crew4", team_size: 4, price_cents: 34000, capacity: 70, hold_minutes: 30, on_sale: false, paid: 0, holds: 0 },
  ];
  const first = ["Rui", "Ana", "Marta", "Inês", "João", "Tiago", "Sofia", "Pedro", "Carla", "Nuno", "Rita", "Hugo"], last = ["Costa", "Silva", "Lopes", "Rocha", "Pires", "Melo", "Dias", "Nunes"];
  const regs = [];
  const mk = (i, type, men, women, status, ageH, signedN) => {
    const t = types.find((x) => x.code === type), n = men + women, f = first[i % first.length], l = last[i % last.length];
    const created = new Date(Date.now() - ageH * HOUR).toISOString();
    const r = { id: "r" + i, created_at: created, ticket_type: type, men, women, price_cents: t.price_cents, status, expires_at: new Date(Date.now() + 9e5).toISOString(), lang: "pt",
      first_name: f, last_name: l, email: `${f}.${l}@exemplo.pt`.toLowerCase(), phone: "+351 912 345 6" + (10 + i), street: "Rua das Flores " + i, postal_code: "1000-0" + (10 + i), city: i % 3 ? "Lisboa" : "Porto", country: i % 5 ? "PT" : "ES", amount_paid_cents: status === "paid" || status === "refunded" ? t.price_cents : null,
      paid_at: status === "paid" || status === "refunded" ? created : null, livemode: true, team_name: n > 1 ? ["Os Rápidos", "Chair Crew", "Lisbon Runners", "Sem Cadeira"][i % 4] : null,
      team_deadline: status === "paid" && n > 1 ? new Date(new Date(created).getTime() + 72 * HOUR).toISOString() : null, team_reminders_sent: 0,
      athletes: Array.from({ length: n }, (_, k) => ({ id: `a${i}-${k}`, position: k + 1, first_name: k < signedN ? (k ? first[(i + k) % 12] : f) : null, last_name: k < signedN ? l : null, email: k ? `atleta${k + 1}.${l}@exemplo.pt`.toLowerCase() : `${f}.${l}@exemplo.pt`.toLowerCase(), gender: k < signedN ? (k < women ? "female" : "male") : null, signed: k < signedN, signed_at: k < signedN ? created : null, emergency_name: k < signedN ? "Contacto" : null, emergency_phone: k < signedN ? "+351 910 000 000" : null, waiver_version: k < signedN ? "risco_pt" : null, invite_token: k < signedN ? null : `00000000-0000-0000-0000-0000000000${10 + i}${k}`.slice(0, 36) })) };
    regs.push(r);
  };
  for (let i = 0; i < 34; i++) mk(i + 1, "solo", i % 3 ? 1 : 0, i % 3 ? 0 : 1, i === 4 ? "hold" : "paid", i * 18 + 2, 1);
  for (let i = 0; i < 9; i++) mk(50 + i, "duo", 1, 1, "paid", i * 21 + 4, i % 3 === 0 ? 2 : 1);
  mk(70, "crew4", 2, 2, "paid", 50, 2); mk(71, "crew4", 3, 1, "paid", 14, 1); mk(72, "duo", 2, 0, "refunded", 90, 1);
  mk(80, "solo", 1, 0, "expired", 30, 0); mk(81, "solo", 1, 0, "cancelled", 40, 0);
  regs.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const sync = () => types.forEach((t) => { t.paid = regs.filter((r) => r.ticket_type === t.code && r.status === "paid").length; t.holds = regs.filter((r) => r.ticket_type === t.code && r.status === "hold").length; });
  sync();
  const mode = qs.has("forbidden") ? "forbidden" : "ok";
  let user = qs.has("login") ? null : { email: "preview@exemplo.pt", id: "00000000-0000-0000-0000-000000000000" };
  return {
    user: async () => user,
    login: async (email, password) => { if (password !== "preview") throw new Error("Invalid login credentials"); user = { email, id: "00000000-0000-0000-0000-000000000000" }; return user; },
    logout: async () => { user = null; },
    dashboard: async () => (mode === "forbidden" ? { ok: false, error: "forbidden", user_id: user.id } : { ok: true, types: structuredClone(types), registrations: structuredClone(regs) }),
    update: async (code, v) => { Object.assign(types.find((t) => t.code === code), v); return { ok: true }; },
    signature: async () => ({ ok: true, signature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", waiver_version: "draft", signed_at: new Date().toISOString() }),
    extend: async (id, h) => { const r = regs.find((x) => x.id === id); r.team_deadline = new Date(Math.max(Date.now(), new Date(r.team_deadline)) + h * HOUR).toISOString(); return { ok: true }; },
  };
}

// ---------- Estado ----------
const state = { user: null, data: null, page: "overview", tab: "all", type: "all", teamType: "all", q: "", teamQ: "", athQ: "", drawer: null, loadedAt: null };
let api;
const editDlg = $("#edit"), sigDlg = $("#sig");

const centerBox = (html) => { $("#shell").hidden = true; $("#drawer-root").innerHTML = ""; $("#login-root").innerHTML = html; };
function viewLogin(error) {
  centerBox(`<form class="box" id="login" novalidate><h1>Entrar</h1>
    <div class="f"><label for="l-email">Email</label><input type="email" id="l-email" autocomplete="username" required /></div>
    <div class="f"><label for="l-pass">Palavra-passe</label><input type="password" id="l-pass" autocomplete="current-password" required /></div>
    ${error ? `<p class="msg" role="alert">${esc(error)}</p>` : ""}
    <button type="submit" class="btn solid" style="margin-top:14px;width:100%;padding:14px">Entrar</button></form>`);
}
function viewForbidden(userId) {
  centerBox(`<div class="box"><h1>Sem acesso</h1>
    <p class="sub">A conta <b>${esc(state.user.email)}</b> existe, mas ainda não tem acesso ao dashboard. Pede a quem gere o projeto para a adicionar à lista de administradores.</p>
    <p class="sub">Identificador da conta: <b>${esc(userId || state.user.id)}</b></p><button type="button" class="btn" id="out2">Sair</button></div>`);
  $("#out2").addEventListener("click", logout);
}
function viewError() {
  centerBox(`<div class="box"><h1>Algo correu mal</h1><p class="sub">Não foi possível carregar os dados.</p><button type="button" class="btn solid" data-act="reload">Tentar outra vez</button></div>`);
}

// ---------- Cálculos ----------
function stats() {
  const { types, registrations: regs } = state.data;
  const paid = regs.filter((r) => r.status === "paid");
  const revenue = paid.reduce((s, r) => s + charged(r), 0);
  const fees = paid.reduce((s, r) => s + feeOf(charged(r)), 0);
  const capacity = types.reduce((s, t) => s + t.capacity, 0), sold = types.reduce((s, t) => s + t.paid, 0);
  const lost = regs.filter((r) => ["expired", "cancelled", "refunded"].includes(r.status)).length;
  const teams = paid.filter(isTeam), incomplete = teams.filter((r) => pendingOf(r).length && r.team_deadline);
  const athletes = paid.flatMap((r) => r.athletes.filter((a) => a.signed));
  return {
    paid, revenue, fees, vat: paid.reduce((s, r) => s + vatOf(charged(r)), 0), capacity, sold, athletesTotal: paid.reduce((s, r) => s + r.men + r.women, 0),
    conversion: paid.length + lost ? Math.round((paid.length / (paid.length + lost)) * 100) : 0,
    holds: regs.filter((r) => r.status === "hold").length, avg: paid.length ? revenue / paid.length : 0,
    incomplete, risk: incomplete.filter((r) => new Date(r.team_deadline) - Date.now() < 24 * HOUR),
    men: athletes.filter((a) => a.gender === "male").length, women: athletes.filter((a) => a.gender === "female").length,
  };
}

function revenueChart(paid) {
  const days = 30, W = 640, H = 190, pad = { l: 44, r: 8, t: 10, b: 22 };
  const buckets = Array.from({ length: days }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (days - 1 - i)); return { d, v: 0 }; });
  for (const r of paid) { const t = new Date(r.paid_at || r.created_at); t.setHours(0, 0, 0, 0); const b = buckets.find((x) => x.d.getTime() === t.getTime()); if (b) b.v += charged(r); }
  const max = Math.max(1, ...buckets.map((b) => b.v)), top = Math.ceil(max / 100 / 100) * 100 * 100 || 10000;
  const bw = (W - pad.l - pad.r) / days, ih = H - pad.t - pad.b;
  const lines = [0, 0.5, 1].map((p) => { const y = pad.t + ih - ih * p; return `<line class="grid-l" x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}"/><text x="${pad.l - 6}" y="${y + 3}" text-anchor="end">${Math.round((top * p) / 100)}€</text>`; }).join("");
  const bars = buckets.map((b, i) => { const h = (b.v / top) * ih; return `<rect class="bar" x="${pad.l + i * bw + 2}" y="${pad.t + ih - h}" width="${Math.max(2, bw - 4)}" height="${Math.max(h, b.v ? 2 : 0)}" rx="2"><title>${b.d.toLocaleDateString("pt-PT")} · ${money(b.v)}</title></rect>`; }).join("");
  const labels = [0, 7, 14, 21, 29].map((i) => `<text x="${pad.l + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${buckets[i].d.toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" })}</text>`).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Receita diária nos últimos 30 dias">${lines}${bars}${labels}</svg>`;
}

const kpi = (k, v, s = "", hot = false) => `<div class="card kpi${hot ? " hot" : ""}"><span>${k}</span><b>${v}</b>${s ? `<small>${s}</small>` : ""}</div>`;
const topList = (items, empty) => items.length ? items.map(([k, v]) => `<p>${esc(k)}<span>${v}</span></p>`).join("") : `<p><span>${empty}</span></p>`;
const countBy = (list, fn) => Object.entries(list.reduce((m, x) => { const k = fn(x); if (k) m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);

// ---------- Páginas ----------
function pageOverview() {
  const s = stats(), { types, registrations: regs } = state.data;
  const occupancy = s.capacity ? Math.round((s.sold / s.capacity) * 100) : 0;
  const week = s.paid.filter((r) => Date.now() - new Date(r.paid_at || r.created_at) < 7 * 24 * HOUR);
  const feed = regs.filter((r) => ["paid", "refunded", "hold"].includes(r.status)).slice(0, 8).map((r) => `<p><i class="${esc(r.status)}"></i><span>${esc(full(r) || "Sem nome")} · ${esc(name(r.ticket_type))}<small style="margin-left:6px">${STATUS[r.status]}</small></span><small>${ago(r.created_at)}</small></p>`).join("");
  const countries = countBy(s.paid, (r) => r.country).slice(0, 5).map(([c, n]) => [new Intl.DisplayNames(["pt"], { type: "region" }).of(c) || c, n]);
  return `<div class="head"><div><h1>Visão geral</h1><p>Atualizado às ${state.loadedAt.toLocaleTimeString("pt-PT")}</p></div></div>
  <div class="grid kpis">
    ${kpi("Receita (IVA incl.)", money(s.revenue), `${money(s.fees)} em taxas · ${money(s.vat)} de IVA`, true)}
    ${kpi("Inscrições pagas", s.paid.length, `${week.length} nos últimos 7 dias`)}
    ${kpi("Atletas", s.athletesTotal, `${s.men} M · ${s.women} F com dados`)}
    ${kpi("Ocupação", occupancy + "%", `${s.sold} de ${s.capacity} lugares`)}
    ${kpi("Em reserva agora", s.holds, "a pagar neste momento")}
    ${kpi("Equipas em risco", s.risk.length, `${s.incomplete.length} incompletas no total`)}
  </div>
  <div class="grid two">
    <div class="card"><h2>Receita diária <small>últimos 30 dias · ticket médio ${money(Math.round(s.avg))}</small></h2>${revenueChart(s.paid)}</div>
    <div class="card"><h2>Lugares por categoria</h2>${types.map((t) => {
      const pct = (n) => (t.capacity ? Math.min(100, (n / t.capacity) * 100) : 0);
      return `<div class="row-bar"><header><b>${esc(name(t.code))}</b><span>${t.paid} / ${t.capacity} · ${t.holds} em reserva</span></header><div class="bar-t"><i style="width:${pct(t.paid)}%"></i><i style="width:${pct(t.holds)}%"></i></div></div>`;
    }).join("")}<div class="legend"><span><i></i>Vendidos</span><span><i class="g"></i>Em reserva</span></div></div>
  </div>
  <div class="grid three">
    <div class="card feed"><h2>Atividade recente</h2>${feed || "<p><span>Sem atividade.</span></p>"}</div>
    <div class="card list"><h2>Países</h2>${topList(countries, "Sem dados")}</div>
    <div class="card list"><h2>Funil <small>conversão ${s.conversion}%</small></h2>
      <p>Reservas criadas<span>${regs.length}</span></p><p>Pagas<span>${s.paid.length}</span></p><p>Expiradas<span>${regs.filter((r) => r.status === "expired").length}</span></p><p>Canceladas<span>${regs.filter((r) => r.status === "cancelled").length}</span></p><p>Reembolsadas<span>${regs.filter((r) => r.status === "refunded").length}</span></p></div>
  </div>`;
}

function filteredRegs() {
  const q = state.q.trim().toLowerCase();
  return state.data.registrations.filter((r) => {
    if (state.tab !== "all" && r.status !== state.tab) return false;
    if (state.type !== "all" && r.ticket_type !== state.type) return false;
    if (!q) return true;
    return [full(r), r.email, r.phone, r.team_name, r.nif, ...r.athletes.flatMap((a) => [full(a), a.email])].some((v) => v && v.toLowerCase().includes(q));
  });
}
function pageRegistrations() {
  const regs = state.data.registrations;
  return `<div class="head"><div><h1>Inscrições</h1><p>Clica numa linha para ver todos os detalhes.</p></div><div class="acts"><button type="button" class="btn" data-act="csv-regs">Exportar CSV</button><button type="button" class="btn" data-act="reload">Atualizar</button></div></div>
  <div class="tools"><div class="tabs" id="tabs">${TABS.map(([k, label]) => `<button type="button" class="${state.tab === k ? "on" : ""}" data-act="tab" data-v="${k}">${label} (${k === "all" ? regs.length : regs.filter((r) => r.status === k).length})</button>`).join("")}</div>
    <div class="tabs" id="types">${[["all", "Todos"], ...state.data.types.map((t) => [t.code, name(t.code)])].map(([k, l]) => `<button type="button" class="${state.type === k ? "on" : ""}" data-act="type" data-v="${esc(k)}">${esc(l)}</button>`).join("")}</div>
    <div class="f"><input type="search" id="q" placeholder="Procurar nome, email, telemóvel ou equipa" aria-label="Procurar" value="${esc(state.q)}" /></div></div>
  <div class="scroll"><table><thead><tr><th>Data</th><th>Bilhete</th><th>Estado</th><th>Comprador</th><th>Atletas</th><th class="num">Valor</th></tr></thead><tbody id="rows"></tbody></table></div><p class="foot" id="foot"></p>`;
}
function paintRegRows() {
  const list = filteredRegs();
  $("#rows").innerHTML = list.length ? list.map((r) => `<tr class="r" data-act="open" data-v="${esc(r.id)}"><td>${when(r.created_at)}</td>
    <td>${esc(name(r.ticket_type))}<small>${division(r)}${r.team_name ? " · " + esc(r.team_name) : ""}</small></td>
    <td><span class="st st-${esc(r.status)}">${STATUS[r.status] || esc(r.status)}</span>${r.livemode === false ? "<small>Pagamento de teste</small>" : ""}${r.status === "paid" && isTeam(r) && pendingOf(r).length ? `<small>Equipa incompleta (${r.athletes.length - pendingOf(r).length}/${r.athletes.length})</small>` : ""}</td>
    <td>${r.email ? `${esc(full(r))}<small>${esc(r.email)}</small>` : "<small>Sem dados</small>"}</td>
    <td>${r.athletes.length ? r.athletes.map((a) => esc(full(a)) || `<small>${esc(a.email)} · por completar</small>`).join("<br />") : "<small>—</small>"}</td><td class="num">${money(charged(r))}</td></tr>`).join("") : `<tr><td colspan="6" class="empty">Sem inscrições para mostrar.</td></tr>`;
  $("#foot").textContent = `${list.length} de ${state.data.registrations.length}${state.data.registrations.length >= 3000 ? " · a mostrar só as 3000 mais recentes" : ""}`;
}

function teamCard(r) {
  const pend = pendingOf(r), n = r.athletes.length, done = n - pend.length;
  let cd = "";
  if (r.status === "refunded") cd = `<span class="cd over">Perdeu o lugar</span>`;
  else if (!pend.length) cd = `<span class="cd done">Completa</span>`;
  else if (!r.team_deadline) cd = `<span class="cd">Sem prazo</span>`;
  else { const ms = new Date(r.team_deadline) - Date.now(); cd = `<span class="cd ${ms <= 0 ? "over" : ms < 24 * HOUR ? "risk" : ""}">${leftText(r.team_deadline)}</span>`; }
  const canExtend = r.status === "paid" && r.team_deadline && pend.length;
  return `<div class="card team"><div class="top"><div><h3>${esc(r.team_name || "Sem nome")}<em>${esc(name(r.ticket_type))}</em></h3></div>${cd}</div>
    <p class="cap">${done}/${n} atletas completos</p>
    <div class="acts"><button type="button" class="btn sm" data-act="open" data-v="${esc(r.id)}">Detalhes</button></div></div>`;
}
function pageTeams() {
  const q = state.teamQ.trim().toLowerCase();
  const teams = state.data.registrations.filter((r) => (r.status === "paid" || (r.status === "refunded" && r.team_expired_at)) && isTeam(r))
    .filter((r) => state.teamType === "all" || r.ticket_type === state.teamType)
    .filter((r) => !q || [r.team_name, full(r), r.email, ...r.athletes.map((a) => a.email)].some((v) => v && v.toLowerCase().includes(q)));
  const sorted = (l) => l.sort((a, b) => new Date(a.team_deadline || 0) - new Date(b.team_deadline || 0));
  const paid = teams.filter((r) => r.status === "paid"), pend = (r) => pendingOf(r).length;
  const risk = sorted(paid.filter((r) => pend(r) && r.team_deadline && new Date(r.team_deadline) - Date.now() < 24 * HOUR));
  const running = sorted(paid.filter((r) => pend(r) && !risk.includes(r)));
  const complete = paid.filter((r) => !pend(r)), lost = teams.filter((r) => r.status === "refunded");
  const sect = (t, l) => l.length ? `<p class="sect">${t} (${l.length})</p><div class="grid teams">${l.map(teamCard).join("")}</div>` : "";
  return `<div class="head"><div><h1>Equipas</h1><p>Depois de o capitão pagar, a equipa tem 72 horas para completar. Lembretes a cada 24 h; passado o prazo, o pagamento é reembolsado e o lugar é libertado.</p></div></div>
  <div class="tools"><div class="tabs">${[["all", "Todas"], ["duo", "Duos"], ["crew4", "Crews"]].map(([k, l]) => `<button type="button" class="${state.teamType === k ? "on" : ""}" data-act="ttype" data-v="${k}">${l}</button>`).join("")}</div><div class="f"><input type="search" id="tq" placeholder="Procurar equipa, capitão ou email" aria-label="Procurar" value="${esc(state.teamQ)}" /></div></div>
  <div id="teams-body">${sect("Em risco (menos de 24 h)", risk)}${sect("A decorrer", running)}${sect("Completas", complete)}${sect("Perderam o lugar", lost)}${teams.length ? "" : `<p class="empty">Ainda não há equipas.</p>`}</div>`;
}

function allAthletes() {
  return state.data.registrations.filter((r) => r.status === "paid").flatMap((r) => r.athletes.map((a) => ({ ...a, reg: r })));
}
function pageAthletes() {
  return `<div class="head"><div><h1>Atletas</h1><p>Todos os atletas com inscrição paga.</p></div><div class="acts"><button type="button" class="btn" data-act="csv-aths">Exportar CSV</button></div></div>
  <div class="tools"><div class="f"><input type="search" id="aq" placeholder="Procurar nome, email ou equipa" aria-label="Procurar" value="${esc(state.athQ)}" /></div></div>
  <div class="scroll"><table><thead><tr><th>Atleta</th><th>Categoria</th><th>Género</th><th>Termo</th><th>Contacto de emergência</th></tr></thead><tbody id="arows"></tbody></table></div><p class="foot" id="afoot"></p>`;
}
function paintAthRows() {
  const q = state.athQ.trim().toLowerCase();
  const list = allAthletes().filter((a) => !q || [full(a), a.email, a.reg.team_name].some((v) => v && v.toLowerCase().includes(q)));
  $("#arows").innerHTML = list.length ? list.map((a) => `<tr class="r" data-act="open" data-v="${esc(a.reg.id)}"><td>${esc(full(a)) || "<small>Por completar</small>"}<small>${esc(a.email)}</small></td>
    <td>${esc(name(a.reg.ticket_type))}<small>${esc(a.reg.team_name || "")}</small></td><td>${a.gender ? (a.gender === "female" ? "Feminino" : "Masculino") : "—"}</td>
    <td>${a.signed ? `<span class="st st-paid">Aceite</span><small>${when(a.signed_at)}</small>` : `<span class="st">Em falta</span>`}</td>
    <td>${a.emergency_name ? `${esc(a.emergency_name)}<small>${esc(a.emergency_phone)}</small>` : "—"}</td></tr>`).join("") : `<tr><td colspan="5" class="empty">Sem atletas para mostrar.</td></tr>`;
  $("#afoot").textContent = `${list.length} atletas`;
}

function pageTickets() {
  return `<div class="head"><div><h1>Bilhetes</h1><p>Preços, vagas e abertura de vendas. Os preços de venda vêm do Stripe.</p></div></div>
  <div class="grid tcards">${state.data.types.map((t) => {
    const free = Math.max(0, t.capacity - t.paid - t.holds), pct = (n) => (t.capacity ? Math.min(100, (n / t.capacity) * 100) : 0);
    return `<div class="card tcard"><div class="h"><b>${esc(name(t.code))}</b><span class="pill${t.on_sale ? " on" : ""}">${t.on_sale ? "Vendas abertas" : "Vendas fechadas"}</span></div>
      <p class="big">${t.paid}<small> / ${t.capacity} vendidos</small></p><div class="bar-t"><i style="width:${pct(t.paid)}%"></i><i style="width:${pct(t.holds)}%"></i></div>
      <p style="margin-top:10px">${t.holds} em reserva · ${free} livres</p><p>${money(t.price_cents)}${t.team_size > 1 ? " por equipa de " + t.team_size : ""} · bloqueio de ${t.hold_minutes} min</p>
      <button type="button" class="btn" data-act="edit" data-v="${esc(t.code)}">Editar</button></div>`;
  }).join("")}</div>`;
}

// ---------- Detalhe (gaveta) ----------
function emailPlan(r) {
  if (!isTeam(r) || !r.paid_at) return "";
  const paid = new Date(r.paid_at).getTime(), sent = r.team_reminders_sent || 0, closed = !pendingOf(r).length;
  const row = (label, at, done, skipped) => `<div class="ln"><span>${label}</span><span>${done ? "Enviado" : skipped ? "Não necessário" : "Agendado · " + when(at)}</span></div>`;
  const rows = [row("Email inicial (convite)", paid, true, false),
    row("Lembrete 24 h", paid + 24 * HOUR, sent >= 1, closed || !!r.team_expired_at),
    row("Lembrete 48 h", paid + 48 * HOUR, sent >= 2, closed || !!r.team_expired_at),
    row("Email 72 h (perdeu o lugar)", paid + 72 * HOUR, !!r.team_expired_at, closed)];
  return `<h4>Emails da equipa</h4><div>${rows.join("")}</div>`;
}

function drawer(id) {
  const r = state.data.registrations.find((x) => x.id === id);
  if (!r) { state.drawer = null; return ""; }
  const total = charged(r), fee = feeOf(total), vat = vatOf(total), ln = (a, b, c = "") => `<div class="ln ${c}"><span>${a}</span><span>${b}</span></div>`;
  const aths = r.athletes.map((a) => `<div class="at"><p>${a.position}. ${esc(full(a)) || "Convite por completar"}${a.gender ? " · " + (a.gender === "female" ? "F" : "M") : ""}<small>${esc(a.email)}</small><small>Emergência: ${a.emergency_name ? esc(a.emergency_name) + " · " + esc(a.emergency_phone) : "—"}</small></p>${a.signed && !a.has_signature ? `<small>Termo aceite<br />${when(a.signed_at)}${a.waiver_version ? " · " + esc(a.waiver_version) : ""}</small>` : a.signed ? `<button type="button" class="btn sm" data-act="sig" data-v="${esc(a.id)}" data-n="${esc(full(a))}">Ver assinatura</button>` : a.invite_token ? `<button type="button" class="btn sm" data-act="copy" data-v="${esc(a.invite_token)}">Copiar link</button>` : "<small>Termo por aceitar</small>"}</div>`).join("");
  return `<div class="drawer-bg" data-act="close"></div><aside class="drawer" role="dialog" aria-label="Detalhe da inscrição"><button type="button" class="x" data-act="close" aria-label="Fechar">×</button>
    <h3>${esc(name(r.ticket_type))} · ${division(r)}</h3><p><span class="st st-${esc(r.status)}">${STATUS[r.status] || esc(r.status)}</span>${r.livemode === false ? " Pagamento de teste" : ""}</p>
    ${r.team_name ? `<h4>Equipa</h4><p><b>${esc(r.team_name)}</b>${r.team_deadline && r.status === "paid" && pendingOf(r).length ? `<br />Prazo: ${when(r.team_deadline)} (${leftText(r.team_deadline)})` : ""}${r.team_expired_at ? `<br />Perdeu o lugar em ${when(r.team_expired_at)}` : ""}</p>${emailPlan(r)}` : ""}
    <h4>Comprador</h4><p>${r.email ? `${esc(full(r))}<br />${esc(r.email)}<br />${esc(r.phone)}<br />${esc(r.street)}<br />${esc(r.postal_code)} ${esc(r.city)} · ${esc(r.country)}${r.nif ? `<br />NIF: <b>${esc(r.nif)}</b>` : ""}` : "Sem dados preenchidos."}</p>
    <h4>Atletas</h4>${aths || "<p>Sem atletas preenchidos.</p>"}
    <h4>Pagamento</h4>${r.status === "hold" ? `<p>Reserva até ${when(r.expires_at)}</p>` : ""}${r.paid_at ? `<p>Paga em ${when(r.paid_at)}${r.payment_method ? " · " + esc(r.payment_method) : ""}${(r.receipt_url || "").startsWith("https://") ? ` · <a href="${esc(r.receipt_url)}" target="_blank" rel="noopener">recibo</a>` : ""}</p>` : ""}${r.refunded_at ? `<p>Reembolsada em ${when(r.refunded_at)}</p>` : ""}
    ${["paid", "refunded", "hold"].includes(r.status) ? `<div style="margin-top:10px">${ln(`Bilhete ${esc(name(r.ticket_type))} (s/ IVA)`, money(total - fee - vat))}${ln(`IVA (${VAT_PCT}%)`, money(vat))}${ln(`Taxa de administração (${FEE_PCT}%)`, money(fee))}${ln("Total (IVA incl.)", money(total), "t")}</div>` : ""}
    <p style="margin-top:20px;font-size:12px;color:var(--mute)">Criada em ${when(r.created_at)}</p></aside>`;
}

// ---------- Render ----------
function renderShell() {
  $("#login-root").innerHTML = "";
  $("#shell").hidden = false;
  $("#who").textContent = state.user.email;
  const regs = state.data.registrations, s = stats();
  const badge = { registrations: regs.filter((r) => r.status === "paid").length, teams: s.risk.length || null, athletes: s.athletesTotal };
  $("#nav").innerHTML = PAGES.map(([k, l]) => `<button type="button" class="${state.page === k ? "on" : ""}" data-act="nav" data-v="${k}">${l}${badge[k] ? `<b${k === "teams" ? ' class="warn"' : ""}>${badge[k]}</b>` : ""}</button>`).join("");
}
function render() {
  if (!state.data) return;
  renderShell();
  const fn = { overview: pageOverview, registrations: pageRegistrations, teams: pageTeams, athletes: pageAthletes, tickets: pageTickets }[state.page] || pageOverview;
  $("#page").innerHTML = fn();
  if (state.page === "registrations") paintRegRows();
  if (state.page === "athletes") paintAthRows();
  $("#drawer-root").innerHTML = state.drawer ? drawer(state.drawer) : "";
}
const go = (p) => { state.page = p; state.drawer = null; if (location.hash !== "#/" + p) history.replaceState(null, "", "#/" + p); render(); scrollTo(0, 0); };

// ---------- CSV (uma linha por atleta; abre no Excel em português) ----------
function toCsv(list) {
  const cell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const head = ["Data", "Bilhete", "Escalão", "Equipa", "Estado", "Valor (EUR)", "Comprador", "Email comprador", "Telemóvel", "Morada", "Código postal", "Localidade", "País", "NIF", "N.º atleta", "Atleta", "Email atleta", "Género", "Aceitou o termo", "Contacto de emergência", "Telemóvel de emergência"];
  const lines = [head.map(cell).join(";")];
  for (const r of list) {
    const base = [when(r.created_at), name(r.ticket_type), division(r), r.team_name, STATUS[r.status] || r.status, (charged(r) / 100).toFixed(2).replace(".", ","), full(r), r.email, r.phone, r.street, r.postal_code, r.city, r.country, r.nif];
    const aths = r.athletes.length ? r.athletes : [null];
    for (const a of aths) lines.push([...base, ...(a ? [a.position, full(a), a.email, a.gender ? (a.gender === "female" ? "F" : "M") : "", a.signed ? "Sim" : "Não", a.emergency_name, a.emergency_phone] : ["", "", "", "", "", "", ""])].map(cell).join(";"));
  }
  return "\uFEFF" + lines.join("\r\n");
}
function exportCsv(list, label) {
  const csv = toCsv(list);
  if (PREVIEW) window.__csv = csv;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `${label}-thechair24-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- Carregar ----------
async function load(quiet) {
  try {
    const d = await api.dashboard();
    if (!d || !d.ok) { state.data = null; return d && d.error === "forbidden" ? viewForbidden(d.user_id) : viewError(); }
    const had = !!state.data;
    state.data = d; state.loadedAt = new Date();
    // atualização automática: só redesenha o que não interrompe quem está a escrever
    if (quiet && had && ["registrations", "athletes", "teams"].includes(state.page) && document.activeElement?.tagName === "INPUT") { renderShell(); if (state.page === "registrations") paintRegRows(); else if (state.page === "athletes") paintAthRows(); return; }
    render();
  } catch (e) { console.error(e); if (!quiet) { state.data = null; viewError(); } }
}
async function start() {
  state.user = await api.user();
  if (!state.user) return viewLogin();
  centerBox(`<p class="sub" style="padding:40px">A carregar…</p>`);
  const h = location.hash.replace("#/", "");
  if (PAGES.some(([k]) => k === h)) state.page = h;
  await load();
}
async function logout() { await api.logout(); state.user = null; state.data = null; viewLogin(); }

// ---------- Editar bilhete ----------
let editing = null;
function openEdit(code) {
  editing = state.data.types.find((t) => t.code === code);
  $("#edit-t").innerHTML = `Editar <em>${esc(name(code))}</em>`;
  $("#e-price").value = (editing.price_cents / 100).toFixed(2);
  $("#e-cap").value = editing.capacity;
  $("#e-hold").value = editing.hold_minutes;
  $("#e-sale").checked = editing.on_sale;
  $("#e-msg").hidden = true;
  editDlg.showModal();
}
$("#edit-f").addEventListener("submit", async (e) => {
  e.preventDefault();
  const price = Math.round(Number($("#e-price").value.replace(",", ".")) * 100), cap = Number($("#e-cap").value), hold = Number($("#e-hold").value), sale = $("#e-sale").checked;
  const fail = (m) => { $("#e-msg").textContent = m; $("#e-msg").hidden = false; };
  if (!Number.isInteger(price) || price < 0 || $("#e-price").value === "") return fail("Preço inválido.");
  if (!Number.isInteger(cap) || cap < 0 || $("#e-cap").value === "") return fail("Número de vagas inválido.");
  if (!Number.isInteger(hold) || hold < 1 || hold > 120) return fail("O bloqueio tem de ser entre 1 e 120 minutos.");
  if (cap < editing.paid + editing.holds && !confirm(`Já há ${editing.paid + editing.holds} lugares vendidos ou em reserva em ${name(editing.code)}. Com ${cap} vagas, deixa de haver lugares livres. Continuar?`)) return;
  if (sale && !editing.on_sale && !confirm(`Abrir as vendas de ${name(editing.code)}? Passa a poder ser comprado de imediato.`)) return;
  try {
    const res = await api.update(editing.code, { price_cents: price, capacity: cap, on_sale: sale, hold_minutes: hold });
    if (!res || !res.ok) return fail("Não foi possível guardar.");
    editDlg.close(); await load();
  } catch (err) { console.error(err); fail("Não foi possível guardar."); }
});

// ---------- Assinatura ----------
async function openSig(id, who) {
  try {
    const res = await api.signature(id);
    if (!res || !res.ok || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(res.signature || "")) return alert("Não foi possível abrir a assinatura.");
    $("#sig-t").textContent = who;
    $("#sig-img").src = res.signature;
    $("#sig-meta").textContent = `Assinado em ${when(res.signed_at)} · versão do documento: ${res.waiver_version || "—"}`;
    sigDlg.showModal();
  } catch (e) { console.error(e); alert("Não foi possível abrir a assinatura."); }
}

// ---------- Eventos ----------
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) { if (e.target.closest("dialog [data-close]")) e.target.closest("dialog").close(); return; }
  const act = b.dataset.act, v = b.dataset.v;
  if (act === "nav") go(v);
  else if (act === "tab") { state.tab = v; render(); }
  else if (act === "type") { state.type = v; render(); }
  else if (act === "ttype") { state.teamType = v; render(); }
  else if (act === "edit") openEdit(v);
  else if (act === "csv-regs") exportCsv(filteredRegs(), "inscricoes");
  else if (act === "csv-aths") exportCsv(state.data.registrations.filter((r) => r.status === "paid"), "atletas");
  else if (act === "reload") (state.data ? load() : start());
  else if (act === "sig") openSig(v, b.dataset.n);
  else if (act === "copy") navigator.clipboard.writeText(`https://waitlist.thechairultra.com/register.html?invite=${v}`).then(() => { b.textContent = "Link copiado"; }, () => alert("Não foi possível copiar o link."));
  else if (act === "open") { state.drawer = v; $("#drawer-root").innerHTML = drawer(v); }
  else if (act === "close") { state.drawer = null; $("#drawer-root").innerHTML = ""; }
  else if (act === "extend") {
    const h = Number(b.dataset.h);
    if (!confirm(`Prolongar o prazo desta equipa em ${h} horas?`)) return;
    try { const res = await api.extend(v, h); if (!res || !res.ok) return alert("Não foi possível prolongar o prazo."); await load(); } catch (err) { console.error(err); alert("Não foi possível prolongar o prazo."); }
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.drawer) { state.drawer = null; $("#drawer-root").innerHTML = ""; } });
document.addEventListener("input", (e) => {
  if (e.target.id === "q") { state.q = e.target.value; paintRegRows(); }
  else if (e.target.id === "aq") { state.athQ = e.target.value; paintAthRows(); }
  else if (e.target.id === "tq") { state.teamQ = e.target.value; const keep = e.target.selectionStart; $("#page").innerHTML = pageTeams(); const i = $("#tq"); i.focus(); i.setSelectionRange(keep, keep); }
});
document.addEventListener("submit", async (e) => {
  if (e.target.id !== "login") return;
  e.preventDefault();
  const email = $("#l-email").value.trim(), pass = $("#l-pass").value;
  if (!email || !pass) return viewLogin("Preenche o email e a palavra-passe.");
  try { state.user = await api.login(email, pass); await start(); }
  catch (err) { console.error(err); viewLogin("Email ou palavra-passe errados."); $("#l-email").value = email; }
});
$("#out").addEventListener("click", logout);
window.addEventListener("hashchange", () => { const h = location.hash.replace("#/", ""); if (state.data && PAGES.some(([k]) => k === h) && h !== state.page) go(h); });

// atualiza sozinho de 30 em 30 segundos, se a página estiver visível e sem janelas abertas
setInterval(() => { if (state.data && document.visibilityState === "visible" && !editDlg.open && !sigDlg.open && !state.drawer) load(true); }, 30000);

(async () => {
  centerBox(`<p class="sub" style="padding:40px">A carregar…</p>`);
  try { api = await makeApi(); await start(); } catch (e) { console.error(e); viewError(); }
})();
