// Porta de entrada do registo (waitlist.thechairultra.com): pede uma palavra-passe antes de mostrar o formulário.
// A palavra-passe vem da variável de ambiente WAITLIST_PASSWORD (Vercel > Settings > Environment Variables).
// Os links de convite de equipa (?invite=...) passam sem palavra-passe: o token do convite já é pessoal.
// Se a variável não existir, o registo fica fechado.

export const config = { matcher: ["/", "/register.html", "/admin.html"] };

const HOST = "waitlist.thechairultra.com";
const COOKIE = "wl_access";

const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const next = () => new Response(null, { headers: { "x-middleware-next": "1" } });
const rewrite = (url, path) => new Response(null, { status: 307, headers: { location: new URL(path, url).toString(), "cache-control": "no-store" } });
// na raiz, mostra o registo (o index.html do site público tem prioridade sobre o vercel.json)
const serve = (url) => (url.pathname === "/" ? rewrite(url, "/register.html") : next());
const cookie = (req, name) => (req.headers.get("cookie") || "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === name)?.[1];

const page = (msg = "") => new Response(`<!doctype html><html lang="pt"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><meta name="robots" content="noindex, nofollow" /><title>thechair.24</title>
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#f1f0ea;font-family:Helvetica,Arial,sans-serif;padding:24px}
form{width:100%;max-width:380px}h1{font-size:30px;letter-spacing:-.03em;margin:0 0 8px}h1 em{font-style:italic;color:#ebff00;font-weight:400}p{color:#8a8984;font-size:14px;line-height:1.6;margin:0 0 22px}
input{width:100%;padding:16px 18px;border-radius:14px;border:1px solid #262626;background:#0a0a0a;color:#f1f0ea;font-size:16px;margin-bottom:12px}
button{width:100%;padding:16px;border:0;border-radius:999px;background:#ebff00;color:#000;font-weight:700;font-size:14px;letter-spacing:.08em;text-transform:uppercase;cursor:pointer}.e{color:#ff6b6b;margin:0 0 12px}</style></head>
<body><form method="post" action="/register.html"><h1>thechair<em>.24</em></h1><p>O registo está aberto apenas a quem está na waitlist. Introduz a palavra-passe que recebeste por email.</p>
${msg ? `<p class="e">${msg}</p>` : ""}<input type="password" name="pw" placeholder="Palavra-passe" autocomplete="current-password" autofocus required /><button type="submit">Entrar</button></form></body></html>`,
  { status: msg === "closed" ? 503 : 401, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });

export default async function middleware(req) {
  const url = new URL(req.url);
  if (url.hostname === "dash.thechairultra.com") return url.pathname === "/" ? rewrite(url, "/admin.html") : next();
  if (url.hostname !== HOST) return next(); // só protege o domínio da waitlist
  if (process.env.WAITLIST_GATE !== "1") return serve(url); // registo aberto a todos (WAITLIST_GATE=1 na Vercel volta a pedir palavra-passe)
  if (url.searchParams.has("invite")) return serve(url); // convites de equipa
  if (/^[0-9a-f-]{36}$/i.test(url.searchParams.get("w") || "")) return serve(url); // link pessoal da waitlist (validado na reserva)

  const secret = process.env.WAITLIST_PASSWORD;
  if (!secret) return page("O registo ainda não está aberto.");
  const token = await sha("wl:" + secret);

  if (req.method === "POST") {
    const pw = String((await req.formData()).get("pw") || "");
    if ((await sha("wl:" + pw)) !== token) return page("Palavra-passe errada.");
    return new Response(null, { status: 303, headers: { location: "/register.html", "set-cookie": `${COOKIE}=${token}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`, "cache-control": "no-store" } });
  }
  if (cookie(req, COOKIE) === token) return serve(url);
  return page();
}
