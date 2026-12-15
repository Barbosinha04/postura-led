# Relatório de pentest — Postura LED

Data: 15/12/2026 (revisão) · Ferramenta: bateria própria `scripts/pentest.mjs` (OWASP Top 10 / ASVS), 67 verificações
em três instâncias do mesmo banco: **A** = IP autorizado (o notebook), **B** = simula um atacante em outro IP e
**C** = atrás de um proxy (`TRUST_PROXY=true`).

## Resultado

| Versão | Passaram | Falhas | Avisos |
|---|---|---|---|
| v1 (servidor Node simples, versão anterior) | 49 | **5** | 5 |
| v2 (Next.js 16) — rodada com os testes novos | 61 | **1** (C14, crítica) | 2 |
| v2.1 | 65 | 0 | 2 |
| **v2.2 (publicado no Fly.io)** | **65** + 3 de limites | **0** | 2 |

## Revisão de 15/12/2026

| ID | Sev. | Problema encontrado | Correção |
|---|---|---|---|
| C14 | **Crítica** | Com `TRUST_PROXY=true`, o `server.mjs` apagava o `X-Forwarded-For` **antes** de lê-lo: todo visitante ficava com o IP do proxy (em geral `127.0.0.1`, que está em `ADMIN_IPS`) e passava no portão de IP do admin. Além disso usava o **primeiro** item do cabeçalho, que o cliente pode forjar | O IP é lido antes de descartar os cabeçalhos e vem do **último** item (o que o proxy acrescentou). Confirmado antes (307) e depois (403) |
| C9b | Média | O portão de borda não resolvia `..` (`/x/../admin`); o Next barrava, mas a 1ª camada era contornável | Caminho normalizado com `path.posix.normalize`, igual ao roteamento |
| D5 | Baixa | POST "chunked" (sem `Content-Length`) fora de `/api/` escapava do limite de 16 KB | `Content-Length` exigido em todo POST |
| — | Baixa | `Permissions-Policy` com `interest-cohort` (FLoC, removido do Chrome) gerava erro no console | Removido (assim como `browsing-topics`, também descontinuado); adicionados `picture-in-picture=(self)` (mini player), `serial`, `hid`, `bluetooth`, `display-capture` bloqueados |
| — | Info | Em dev, a CSP listava nonce **e** `'unsafe-inline'` em `style-src` (o nonce anula o outro) e bloqueava os estilos das ferramentas do Next | Só em dev: `style-src 'self' 'unsafe-inline'`. Produção continua só com nonce |

Código novo do lado do navegador revisado: o mini player (Document Picture-in-Picture) monta a janela só com
`textContent`/CSSOM (sem `innerHTML` nem `<style>`, respeitando a CSP herdada); o relógio de segundo plano é um
Web Worker `blob:` já permitido por `worker-src`; a foto de referência fica só na memória da aba (nunca é salva
nem enviada); o filtro de console silencia só padrões fixos de avisos de terceiros. `npm audit`: 0 vulnerabilidades.

## Revisão de produção — Fly.io (15/12/2026)

Pentest local repetido com o código da publicação (67/67 sem falhas: 62 + 2 avisos aceitos na fase principal, 3/3 na de limites) e
testes de caixa-preta contra `https://postura-led.fly.dev`:

| Teste no site publicado | Resultado |
|---|---|
| `/admin` e `/api/admin` com `X-Forwarded-For`, `X-Real-IP`, `Fly-Client-IP`, `Forwarded` = 127.0.0.1 | 403 em todos |
| Variações de caminho (`/ADMIN`, `/%61dmin`, `/x/../admin`, `//admin`, `/admin%2f`) | 403 em todas |
| Limite de login por IP trocando o `X-Forwarded-For` a cada tentativa | 401 ×20, depois 429: o IP usado é o que o proxy do Fly acrescenta, não o forjado |
| `PUT/DELETE/OPTIONS/TRACE/PATCH` · corpo de 40 KB · POST chunked · `Origin` de outro site | 405 · 413 · 411 · 403 |
| `/.env`, `/.env.producao`, `/server.mjs`, `/data/postura.db`, `/.next/...`, travessia `/_next/static/../../` | 404 em todos |
| HTTP → HTTPS · HSTS · CSP com nonce · `Permissions-Policy` | 301 · presentes |

Ajustes feitos na imagem depois da inspeção por dentro do container:

| Sev. | Problema | Correção |
|---|---|---|
| Média | Código do app pertencia ao usuário `node`, o mesmo que roda o servidor: uma execução remota de código poderia alterar o próprio site | Código e dependências do root, só leitura; graváveis apenas `.next/cache` e o volume `/data` (`700`) |
| Média | Banco SQLite criado com permissão `644` | `process.umask(0o077)` no `server.mjs`: banco e WAL nascem `600` |
| Baixa | Imagem levava as dependências de desenvolvimento (eslint, tsc…) e o cache do build | `npm prune --omit=dev` e `.next/cache` apagado no build |
| Baixa | `npm ci` rodava scripts de instalação de terceiros; imagem base `node:24-slim` móvel | `npm ci --ignore-scripts`; base fixada em `node:24.24.0-slim` |
| Info | Sem health check: um deploy quebrado derrubaria o site | Health check HTTP em `/login` com o `Host` certo |

Chaves de produção só como segredos do Fly (nunca na imagem nem no git); volume cifrado com snapshots diários.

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
- Os limites de tentativas ficam em memória (zeram ao reiniciar o servidor) — suficiente para um único processo. No Fly.io a máquina dorme quando ociosa, o que também zera os contadores; o bloqueio de conta após 5 erros fica no banco e não é afetado.
- No Fly.io o painel admin fica fechado (`ADMIN_IPS` vazio). Para abrir, use o seu IP público fixo; IP residencial dinâmico muda e pode ser reaproveitado por outra pessoa da mesma operadora (o admin continua exigindo senha + 2FA).

## Como repetir o pentest

```powershell
npm run build
# instância A (IP autorizado) e B (simula atacante), com banco de teste separado e limites altos:
$env:DB_PATH="data/pentest.db"; $env:LOGIN_MAX_POR_IP="100000"; $env:CADASTRO_MAX_POR_IP="100000"
$env:PORT="8141"; Start-Process node "server.mjs --producao"
$env:PORT="8142"; $env:ADMIN_IPS="192.168.0.100"; Start-Process node "server.mjs --producao"
$env:PORT="8143"; $env:ADMIN_IPS="127.0.0.1"; $env:TRUST_PROXY="true"; Start-Process node "server.mjs --producao"
node scripts/pentest.mjs --a http://127.0.0.1:8141 --b http://127.0.0.1:8142 --c http://127.0.0.1:8143 --db data/pentest.db --app /app --codigo-admin <ADMIN_SETUP_TOKEN>
# No Git Bash, prefixe com MSYS_NO_PATHCONV=1 (senão "/app" vira "C:/Program Files/Git/app").
# fase de limites: reinicie sem LOGIN_MAX_POR_IP/CADASTRO_MAX_POR_IP e rode com --fase limites
```
Depois apague `data/pentest.db*`.
