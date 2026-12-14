# Relatório de pentest — Postura LED

Data: 14/12/2026 · Ferramenta: bateria própria `scripts/pentest.mjs` (OWASP Top 10 / ASVS), 64 verificações
em duas instâncias do mesmo banco: **A** = IP autorizado (o notebook) e **B** = simula um atacante em outro IP.

## Resultado

| Versão | Passaram | Falhas | Avisos |
|---|---|---|---|
| v1 (servidor Node simples, versão anterior) | 49 | **5** | 5 |
| **v2 (Next.js 16, atual)** | **62** | **0** | 2 |

## Vulnerabilidades encontradas na v1 e como foram corrigidas

| ID | Sev. | Problema na v1 | Correção na v2 |
|---|---|---|---|
| C13 | Alta | **DNS rebinding**: um site malicioso aberto no notebook apontava seu domínio para 127.0.0.1 e criava/entrava numa conta admin (o IP "autorizado") | `server.mjs` só aceita os hosts de `ALLOWED_HOSTS`; o resto recebe 421 |
| C3 | Alta | Qualquer pessoa no notebook criava um admin sem segredo | Criar admin exige `ADMIN_SETUP_TOKEN` (comparação em tempo constante) |
| C5 | Alta | Admin entrava só com senha | **2FA TOTP obrigatório** para admin (RFC 6238), com anti-replay e 5 tentativas por pré-login |
| C10 | Média | Cookie de admin roubado era recusado em outro IP, mas a sessão continuava viva | A sessão é destruída na primeira tentativa de uso fora do IP de origem |
| R13 | Média | MediaPipe e modelo vinham de CDN de terceiros (cadeia de suprimentos) | WASM e modelo servidos pelo próprio site; o modelo é baixado no setup com **SHA-256 conferido** |
| D4 | Baixa | Requisições anônimas inundavam o log de segurança | Eventos repetidos (tipo/IP/usuário) gravados no máx. 1×/min; log limitado a 5000 linhas |
| S5 | Baixa | Sessões antigas continuavam válidas após novo login | Sessão única por conta: o login revoga as anteriores |
| A11 | Baixa | E-mails com caracteres "homógrafos" (ex.: largura total) viravam contas distintas | E-mail normalizado com NFKC e restrito a ASCII |

## Outras camadas adicionadas na v2

- **CSP estrita com nonce por requisição** (`src/proxy.ts`): `script-src 'self' 'nonce-…' 'strict-dynamic' 'wasm-unsafe-eval'`, sem `unsafe-inline`/`unsafe-eval` em produção.
- **Servidor de borda** (`server.mjs`): descarta cabeçalhos de IP forjáveis (`X-Forwarded-For`, `X-Real-IP`, `Forwarded`…) e cabeçalhos internos do Next (`x-middleware-subrequest` — CVE-2025-29927), restringe métodos a GET/HEAD/POST, limita o corpo a 16 KB e o tempo dos cabeçalhos e da requisição.
- **Portão de admin em duas camadas**: o `server.mjs` barra `/admin` e `/api/admin` vindos de IPs de fora (testado contra `/ADMIN`, `/%61dmin`, `//admin`, `/api/./admin`…) e o Next confere de novo.
- **JSON endurecido**: limite de tamanho e de profundidade, descarta `__proto__`/`constructor`, objeto sem protótipo.
- Cabeçalhos: `X-Frame-Options`, `nosniff`, `no-referrer`, COOP, CORP, `Origin-Agent-Cluster`, `Permissions-Policy`, HSTS quando `COOKIE_SECURE=true`. Sem `X-Powered-By`, sem source maps, sem a rota `/_next/image`.
- Dependências com versões fixas; `npm audit`: 0 vulnerabilidades.

## Mantido da v1 (testado de novo)

Argon2id (64 MiB, t=3, p=4) + pepper · AES-256-GCM com AAD por campo · índice cego HMAC-SHA256 · token de sessão de 256 bits guardado como SHA-256 · cookies `HttpOnly` + `SameSite=Strict` · CSRF por `Origin` + `Content-Type` · bloqueio após 5 erros · limites por IP · resposta e tempo iguais para e-mail inexistente e senha errada · login de admin fora do IP recusado sem contar falha.

## Avisos restantes (riscos aceitos)

- **S1b — cookie sem `Secure`**: no `http://localhost` não dá para usar. Ao publicar com HTTPS, defina `COOKIE_SECURE=true` (ativa `Secure`, HSTS e `upgrade-insecure-requests`).
- **A10 — o cadastro revela se um e-mail já existe (409)**: evitar isso exige confirmação por e-mail. Mitigado pelo limite de cadastros por IP.

## Limites conhecidos

- A restrição por IP é uma camada a mais, não autenticação: numa rede local, outro aparelho pode se passar pelo IP do notebook. Por isso o admin também exige senha e 2FA.
- Os limites de tentativas ficam em memória (zeram ao reiniciar o servidor) — suficiente para um único processo.

## Como repetir o pentest

```powershell
npm run build
# instância A (IP autorizado) e B (simula atacante), com banco de teste separado e limites altos:
$env:DB_PATH="data/pentest.db"; $env:LOGIN_MAX_POR_IP="100000"; $env:CADASTRO_MAX_POR_IP="100000"
$env:PORT="8141"; Start-Process node "server.mjs --producao"
$env:PORT="8142"; $env:ADMIN_IPS="192.168.0.100"; Start-Process node "server.mjs --producao"
node scripts/pentest.mjs --a http://127.0.0.1:8141 --b http://127.0.0.1:8142 --db data/pentest.db --app /app --codigo-admin <ADMIN_SETUP_TOKEN>
# fase de limites: reinicie sem LOGIN_MAX_POR_IP/CADASTRO_MAX_POR_IP e rode com --fase limites
```
Depois apague `data/pentest.db*`.
