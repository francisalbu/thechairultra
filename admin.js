// Dashboard privado das inscrições (admin.html).
// O acesso é controlado no Supabase: só as contas listadas em public.admins conseguem ler ou mudar alguma coisa
// (ver supabase/migrations/20261211000100_admin.sql). Esta página, sozinha, não dá acesso a nada.
// Pré-visualização com dados de exemplo: http://localhost:8000/admin.html?preview

const SUPABASE_URL = "https://exxqaluncgpzbopeikdh.supabase.co";
const SUPABASE_KEY = "sb_publishable_vxKOlEHNuY4ergTKLGWHwg_ZbgTzltC";
const NAMES = { solo: ".solo", duo: ".duos", crew4: ".crews" };
const STATUS = { paid: "Paga", hold: "Em reserva", expired: "Expirada", cancelled: "Cancelada", refunded: "Reembolsada" };
const TABS = [["all", "Todas"], ["paid", "Pagas"], ["hold", "Em reserva"], ["expired", "Expiradas"], ["cancelled", "Canceladas"], ["refunded", "Reembolsadas"]];

const qs = new URLSearchParams(location.search);
const PREVIEW = ["localhost", "127.0.0.1"].includes(location.hostname) && qs.has("preview");

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (cents) => new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
const when = (d) => (d ? new Date(d).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const name = (code) => NAMES[code] || code;
const division = (r) => (r.women === 0 ? "Masculino" : r.men === 0 ? "Feminino" : r.men + r.women > 2 ? `Misto (${r.women}F/${r.men}M)` : "Misto");
const full = (x) => [x.first_name, x.last_name].filter(Boolean).join(" ");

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
  };
}

// Dados de exemplo, só para ver o aspeto em localhost.
function previewApi() {
  const types = [
    { code: "solo", team_size: 1, price_cents: 8000, capacity: 180, hold_minutes: 15, on_sale: true, paid: 2, holds: 1 },
    { code: "duo", team_size: 2, price_cents: 15000, capacity: 100, hold_minutes: 15, on_sale: true, paid: 1, holds: 0 },
    { code: "crew4", team_size: 4, price_cents: 26000, capacity: 50, hold_minutes: 15, on_sale: false, paid: 1, holds: 0 },
  ];
  const mk = (i, type, men, women, status, first, last) => {
    const n = men + women, price = types.find((t) => t.code === type).price_cents;
    return { id: "r" + i, created_at: new Date(Date.now() - i * 3600e3).toISOString(), ticket_type: type, men, women, price_cents: price, status, expires_at: new Date(Date.now() + 9e5).toISOString(), lang: "pt",
      first_name: first, last_name: last, email: first ? `${first}.${last}@exemplo.pt`.toLowerCase() : null, phone: first ? "+351 912 345 67" + i : null, street: first ? "Rua das Flores " + i : null, postal_code: first ? "1000-00" + i : null, city: first ? "Lisboa" : null, country: first ? "PT" : null,
      athletes: first ? Array.from({ length: n }, (_, k) => ({ id: `a${i}-${k}`, position: k + 1, first_name: k ? "Atleta" + (k + 1) : first, last_name: last, email: `atleta${k + 1}.${last}@exemplo.pt`.toLowerCase(), gender: k < women ? "female" : "male", signed: true, signed_at: new Date().toISOString() })) : [] };
  };
  const regs = [mk(1, "solo", 1, 0, "hold", "Rui", "Costa"), mk(2, "duo", 1, 1, "paid", "Ana", "Silva"), mk(3, "solo", 0, 1, "paid", "Marta", "Lopes"), mk(4, "crew4", 1, 3, "paid", "Inês", "Rocha"), mk(5, "solo", 1, 0, "paid", "João", "Pires"), mk(6, "duo", 2, 0, "expired", "Tiago", "Melo"), mk(7, "solo", 1, 0, "expired"), mk(8, "crew4", 4, 0, "cancelled")];
  const mode = qs.has("forbidden") ? "forbidden" : "ok";
  let user = qs.has("login") ? null : { email: "preview@exemplo.pt", id: "00000000-0000-0000-0000-000000000000" };
  return {
    user: async () => user,
    login: async (email, password) => { if (password !== "preview") throw new Error("Invalid login credentials"); user = { email, id: "00000000-0000-0000-0000-000000000000" }; return user; },
    logout: async () => { user = null; },
    dashboard: async () => (mode === "forbidden" ? { ok: false, error: "forbidden", user_id: user.id } : { ok: true, types: structuredClone(types), registrations: structuredClone(regs) }),
    update: async (code, v) => { Object.assign(types.find((t) => t.code === code), v); return { ok: true }; },
    signature: async () => ({ ok: true, signature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", waiver_version: "draft", signed_at: new Date().toISOString() }),
  };
}

// ---------- Estado ----------
const state = { user: null, data: null, tab: "all", q: "", open: new Set(), loadedAt: null };
let api;
const root = $("#app"), editDlg = $("#edit"), sigDlg = $("#sig");

function header() {
  $("#who").textContent = state.user ? state.user.email : "";
  $("#out").hidden = !state.user;
}

// ---------- Vistas simples ----------
function viewLogin(error) {
  header();
  root.innerHTML = `<form class="box" id="login" novalidate><h1>Entrar</h1>
    <div class="f"><label for="l-email">Email</label><input type="email" id="l-email" autocomplete="username" required /></div>
    <div class="f"><label for="l-pass">Palavra-passe</label><input type="password" id="l-pass" autocomplete="current-password" required /></div>
    ${error ? `<p class="msg" role="alert">${esc(error)}</p>` : ""}
    <button type="submit" class="btn solid" style="margin-top:14px;width:100%;padding:14px">Entrar</button></form>`;
}
function viewForbidden(userId) {
  header();
  root.innerHTML = `<div class="box"><h1>Sem acesso</h1>
    <p class="sub">A conta <b>${esc(state.user.email)}</b> existe, mas ainda não tem acesso ao dashboard. Pede a quem gere o projeto para a adicionar à lista de administradores.</p>
    <p class="sub">Identificador da conta: <b>${esc(userId || state.user.id)}</b></p></div>`;
}
function viewError() {
  header();
  root.innerHTML = `<div class="box"><h1>Algo correu mal</h1><p class="sub">Não foi possível carregar os dados.</p><button type="button" class="btn solid" data-act="reload">Tentar outra vez</button></div>`;
}

// ---------- Dashboard ----------
function shell() {
  header();
  root.innerHTML = `<h1>Inscrições</h1><div class="kpis" id="kpis"></div>
    <h2>Bilhetes</h2><div class="cards" id="cards"></div>
    <h2>Lista</h2>
    <div class="tools"><div class="tabs" id="tabs"></div>
      <div class="f"><input type="search" id="q" placeholder="Procurar nome, email ou telemóvel" aria-label="Procurar" value="${esc(state.q)}" /></div>
      <button type="button" class="btn" data-act="csv">Exportar CSV</button><button type="button" class="btn" data-act="reload">Atualizar</button></div>
    <div class="scroll"><table><thead><tr><th>Data</th><th>Bilhete</th><th>Estado</th><th>Comprador</th><th>Atletas</th><th class="num">Valor</th></tr></thead><tbody id="rows"></tbody></table></div>
    <p class="foot" id="foot"></p>`;
}

function filtered() {
  const q = state.q.trim().toLowerCase();
  return state.data.registrations.filter((r) => {
    if (state.tab !== "all" && r.status !== state.tab) return false;
    if (!q) return true;
    return [full(r), r.email, r.phone, ...r.athletes.flatMap((a) => [full(a), a.email])].some((v) => v && v.toLowerCase().includes(q));
  });
}

function paint() {
  const { types, registrations } = state.data;
  const paid = registrations.filter((r) => r.status === "paid");
  $("#kpis").innerHTML = [
    ["Receita", money(paid.reduce((s, r) => s + r.price_cents, 0))],
    ["Inscrições pagas", paid.length],
    ["Atletas confirmados", paid.reduce((s, r) => s + r.men + r.women, 0)],
    ["Em reserva agora", registrations.filter((r) => r.status === "hold").length],
  ].map(([k, v]) => `<div class="kpi"><span>${k}</span><b>${v}</b></div>`).join("");

  $("#cards").innerHTML = types.map((t) => {
    const free = Math.max(0, t.capacity - t.paid - t.holds), pct = (n) => (t.capacity ? Math.min(100, (n / t.capacity) * 100) : 0);
    return `<div class="card"><div class="card-h"><b>${esc(name(t.code))}</b><span class="pill${t.on_sale ? " on" : ""}">${t.on_sale ? "Vendas abertas" : "Vendas fechadas"}</span></div>
      <p class="big">${t.paid}<small> / ${t.capacity} vendidos</small></p>
      <div class="bar"><i style="width:${pct(t.paid)}%"></i><i style="width:${pct(t.holds)}%"></i></div>
      <p>${t.holds} em reserva · ${free} livres</p>
      <p>${money(t.price_cents)}${t.team_size > 1 ? " por equipa de " + t.team_size : ""} · bloqueio de ${t.hold_minutes} min</p>
      <button type="button" class="btn" data-act="edit" data-v="${esc(t.code)}">Editar</button></div>`;
  }).join("");

  $("#tabs").innerHTML = TABS.map(([k, label]) => `<button type="button" class="${state.tab === k ? "on" : ""}" data-act="tab" data-v="${k}">${label} (${k === "all" ? registrations.length : registrations.filter((r) => r.status === k).length})</button>`).join("");
  paintRows();
}

function paintRows() {
  const list = filtered();
  $("#rows").innerHTML = list.length ? list.map((r) => {
    const open = state.open.has(r.id);
    const row = `<tr class="r" data-act="row" data-v="${esc(r.id)}"><td>${when(r.created_at)}</td><td>${esc(name(r.ticket_type))}<small>${division(r)}</small></td>
      <td><span class="st st-${esc(r.status)}">${STATUS[r.status] || esc(r.status)}</span>${r.livemode === false ? "<small>Pagamento de teste</small>" : ""}</td>
      <td>${r.email ? `${esc(full(r))}<small>${esc(r.email)}</small>` : "<small>Sem dados</small>"}</td>
      <td>${r.athletes.length ? r.athletes.map((a) => esc(full(a))).join("<br />") : "<small>—</small>"}</td><td class="num">${money(r.price_cents)}</td></tr>`;
    if (!open) return row;
    const aths = r.athletes.map((a) => `<div class="at"><p>${a.position}. ${esc(full(a))} · ${a.gender === "female" ? "F" : "M"}<small>${esc(a.email)}</small></p>${a.signed ? `<button type="button" class="btn" data-act="sig" data-v="${esc(a.id)}" data-n="${esc(full(a))}">Ver assinatura</button>` : "<small>Sem assinatura</small>"}</div>`).join("");
    return row + `<tr class="d"><td colspan="6"><div class="dg">
      <div><h4>Comprador</h4><p>${r.email ? `${esc(full(r))}<br />${esc(r.email)}<br />${esc(r.phone)}<br />${esc(r.street)}<br />${esc(r.postal_code)} ${esc(r.city)} · ${esc(r.country)}` : "Sem dados preenchidos."}</p>
        ${r.status === "hold" ? `<p style="margin-top:8px;color:var(--mute)">Reserva até ${when(r.expires_at)}</p>` : ""}
        ${r.paid_at ? `<p style="margin-top:8px;color:var(--mute)">Paga em ${when(r.paid_at)}${r.payment_method ? " · " + esc(r.payment_method) : ""}${(r.receipt_url || "").startsWith("https://") ? ` · <a href="${esc(r.receipt_url)}" target="_blank" rel="noopener" style="color:inherit">recibo</a>` : ""}</p>` : ""}
        ${r.refunded_at ? `<p style="margin-top:8px;color:var(--mute)">Reembolsada em ${when(r.refunded_at)}</p>` : ""}</div>
      <div><h4>Atletas</h4>${aths || "<p>Sem atletas preenchidos.</p>"}</div></div></td></tr>`;
  }).join("") : `<tr><td colspan="6" class="empty">Sem inscrições para mostrar.</td></tr>`;
  $("#foot").textContent = `${list.length} de ${state.data.registrations.length} · atualizado às ${state.loadedAt.toLocaleTimeString("pt-PT")}${state.data.registrations.length >= 3000 ? " · a mostrar só as 3000 mais recentes" : ""}`;
}

// ---------- CSV (uma linha por atleta; abre no Excel em português) ----------
function toCsv(list) {
  const cell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const head = ["Data", "Bilhete", "Escalão", "Estado", "Valor (EUR)", "Comprador", "Email comprador", "Telemóvel", "Morada", "Código postal", "Localidade", "País", "N.º atleta", "Atleta", "Email atleta", "Género", "Assinou"];
  const lines = [head.map(cell).join(";")];
  for (const r of list) {
    const base = [when(r.created_at), name(r.ticket_type), division(r), STATUS[r.status] || r.status, (r.price_cents / 100).toFixed(2).replace(".", ","), full(r), r.email, r.phone, r.street, r.postal_code, r.city, r.country];
    const aths = r.athletes.length ? r.athletes : [null];
    for (const a of aths) lines.push([...base, ...(a ? [a.position, full(a), a.email, a.gender === "female" ? "F" : "M", a.signed ? "Sim" : "Não"] : ["", "", "", "", ""])].map(cell).join(";"));
  }
  return "\uFEFF" + lines.join("\r\n");
}
function exportCsv() {
  const csv = toCsv(filtered());
  if (PREVIEW) window.__csv = csv;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `inscricoes-thechair24-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- Carregar ----------
async function load(quiet) {
  try {
    const d = await api.dashboard();
    if (!d || !d.ok) { state.data = null; return d && d.error === "forbidden" ? viewForbidden(d.user_id) : viewError(); }
    const first = !state.data;
    state.data = d; state.loadedAt = new Date();
    if (first || !$("#rows")) shell();
    paint();
  } catch (e) { console.error(e); if (!quiet) { state.data = null; viewError(); } }
}

async function start() {
  state.user = await api.user();
  if (!state.user) return viewLogin();
  header();
  root.innerHTML = `<p class="sub">A carregar…</p>`;
  await load();
}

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
root.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act, v = b.dataset.v;
  if (act === "tab") { state.tab = v; paint(); }
  else if (act === "edit") openEdit(v);
  else if (act === "csv") exportCsv();
  else if (act === "reload") (state.data ? load() : start());
  else if (act === "sig") openSig(v, b.dataset.n);
  else if (act === "row") { state.open.has(v) ? state.open.delete(v) : state.open.add(v); paintRows(); }
});
root.addEventListener("input", (e) => { if (e.target.id === "q") { state.q = e.target.value; paintRows(); } });
root.addEventListener("submit", async (e) => {
  if (e.target.id !== "login") return;
  e.preventDefault();
  const email = $("#l-email").value.trim(), pass = $("#l-pass").value;
  if (!email || !pass) return viewLogin("Preenche o email e a palavra-passe.");
  try { state.user = await api.login(email, pass); await start(); }
  catch (err) { console.error(err); viewLogin("Email ou palavra-passe errados."); $("#l-email").value = email; }
});
$("#out").addEventListener("click", async () => { await api.logout(); state.user = null; state.data = null; viewLogin(); });
document.addEventListener("click", (e) => { if (e.target.closest("dialog [data-close]")) e.target.closest("dialog").close(); });

// atualiza sozinho de 30 em 30 segundos, se a página estiver visível e sem janelas abertas
setInterval(() => { if (state.data && document.visibilityState === "visible" && !editDlg.open && !sigDlg.open) load(true); }, 30000);

(async () => {
  root.innerHTML = `<p class="sub">A carregar…</p>`;
  try { api = await makeApi(); await start(); } catch (e) { console.error(e); viewError(); }
})();
