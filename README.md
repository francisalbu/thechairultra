# The Chair Ultra · thechair.24

> ⚠️ **Lançamento a 26 de dezembro de 2026, apenas para a waitlist.**
> O registo **não está aberto ao público**. O link só é enviado às pessoas da waitlist.
> Não partilhes os links, os domínios nem as chaves fora da equipa.

## Domínios (Vercel, um só projeto)

| Domínio | Serve |
| --- | --- |
| `waitlist.thechairultra.com` | Registo (`register.html`) |
| `dash.thechairultra.com` | Painel de admin (`admin.html`) |
| `www.thechairultra.com` | Site público |

As regras por domínio estão em `vercel.json`: o registo só abre em `waitlist.`, o admin só em `dash.`.

## Estrutura

- `register.html` / `register.js`: fluxo de inscrição (bilhete → dados → pagamento).
- `admin.html` / `admin.js`: dashboard (visão geral, inscrições, equipas, atletas, bilhetes).
- `supabase/migrations`: base de dados (aplicadas com `supabase db query --linked -f <ficheiro>`).
- `supabase/functions`: `create-checkout`, `checkout-webhook`, `ticket-prices`, `team-deadline`, `waitlist-email`.

## Regras de negócio

- Lugares: solo 250, duos 150, crews 70.
- Preço final vem do Stripe (IVA 23 % e taxa de administração 3 % incluídos).
- Duos e crews: depois de o capitão pagar, a equipa tem 72 h para completar. Lembretes às 24 h e 48 h; passado o prazo o pagamento é reembolsado e o lugar libertado (verificação de 15 em 15 minutos).

## Segredos (nunca no repositório)

Ficam nos *secrets* do Supabase: `REG_STRIPE_SECRET_KEY`, `REG_STRIPE_PUBLISHABLE_KEY`, `REG_STRIPE_WEBHOOK_SECRET`, `REG_PRICE_SOLO/DUO/CREW4`, `REG_TAX_RATE`, `RESEND_API_KEY`, `CRON_SECRET`, `MAIL_BCC`.
A chave `sb_publishable_…` em `register.js` e `admin.js` é pública por desenho.

## Desenvolvimento local

```
python3 -m http.server 8000
# http://localhost:8000/register.html?preview
# http://localhost:8000/admin.html?preview
```
