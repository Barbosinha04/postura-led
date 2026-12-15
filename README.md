<div align="center">

# 🟢 Postura LED 🟡

**Correção de postura em tempo real com a webcam — sua coluna vira uma fita de LED.**

Verde quando você está sentado certo. Amarelo quando sai da postura.
Tudo roda no seu navegador: **nenhuma imagem sai do seu computador.**

### ▶️ [Usar agora: postura-led.fly.dev](https://postura-led.fly.dev)

![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-3D-000000?style=for-the-badge&logo=threedotjs&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)

![Pentest](https://img.shields.io/badge/pentest-67%2F67_sem_falhas-22ff88?style=flat-square)
![Senhas](https://img.shields.io/badge/senhas-Argon2id-22ff88?style=flat-square)
![Dados](https://img.shields.io/badge/dados-AES--256--GCM-22ff88?style=flat-square)
![Admin](https://img.shields.io/badge/admin-2FA_%2B_IP-ffd21f?style=flat-square)
![npm audit](https://img.shields.io/badge/npm_audit-0_vulnerabilidades-22ff88?style=flat-square)

</div>

---

## ✨ O que faz

| | |
|---|---|
| 🎥 **Câmera + IA no navegador** | O MediaPipe Pose roda localmente (GPU, com fallback para CPU) e lê 33 pontos do corpo ~30× por segundo |
| 💡 **Fitas de LED no corpo** | Coluna, pescoço, ombros, braços, quadril e um halo na cabeça, com LEDs que pulsam em onda e silhueta brilhante |
| 📏 **8 verificações** | Coluna, peito aberto (ombros curvados), pescoço alongado, cabeça sobre os ombros (profundidade 3D), ombros nivelados, cabeça reta, cabeça centralizada e distância da tela |
| 🪟 **Mini player flutuante** | Um quadradinho sempre por cima das outras janelas (como o do YouTube) que continua monitorando e avisando — com voz — enquanto você usa outros apps |
| 🎯 **Foto de referência por sessão** | Ao ligar a câmera o app faz um teste: confere peito, cabeça e coluna, mostra em amarelo o que está errado e só tira a foto de referência quando a postura chega a 100% |
| 🔔 **Alerta gentil** | Mais de 5 s fora de postura → aviso na tela, bipe e voz dizendo o que ajeitar |
| 📊 **Nota de 0 a 100** | Anel colorido, % do tempo em boa postura e tempo monitorado |

## 🔐 Segurança

O site passou por um pentest próprio com **64 verificações** (OWASP Top 10 / ASVS) — veja o relatório em [`SEGURANCA.md`](SEGURANCA.md).

- **Senhas** com **Argon2id** (64 MiB, 3 passadas, 4 lanes) + *pepper* secreto
- **Dados pessoais cifrados** no banco com **AES-256-GCM** (e-mail, nome, IPs, navegador); busca por e-mail via índice cego HMAC-SHA256
- **Administradores** só no notebook autorizado (lista de IPs) **e** com **2FA TOTP** (Google Authenticator, Authy, 1Password…); criar admin exige um código secreto
- **CSP estrita** com nonce por requisição, sem scripts de terceiros (o modelo e o WASM são servidos pelo próprio site, com SHA-256 conferido)
- **Proteção contra DNS rebinding**, IP spoofing por cabeçalhos, CSRF, fixação de sessão, força bruta, enumeração de usuários e inundação de log
- Sessões com token de 256 bits (só o hash fica no banco), cookies `HttpOnly` + `SameSite=Strict`, sessão única por conta

## 🚀 Como rodar

> Requer **Node.js 24.7+** (usa o Argon2id e o SQLite nativos do Node — sem dependências nativas para compilar).

```bash
git clone https://github.com/Barbosinha04/postura-led.git
cd postura-led
npm install
npm run setup   # cria o .env com chaves aleatórias, baixa o modelo de pose e mostra o código de admin
npm run build
npm start       # → http://localhost:8123
```

Para desenvolvimento: `npm run dev`.

> ⚠️ Use sempre `npm start` / `npm run dev` (e não `next start`): eles passam pelo `server.mjs`, onde ficam as proteções de host e de IP.
>
> A câmera só funciona em `localhost` ou em **HTTPS**.

### Primeiro uso
1. Abra `http://localhost:8123` e clique em **Criar conta**.
2. No app, clique em **Ligar câmera** e permita o acesso.
3. No teste, fique de peito erguido, cabeça erguida e coluna reta; corrija o que aparecer em amarelo até chegar a 100% e segure ~2 s — a foto de referência é tirada sozinha, a cada sessão.
4. Curve-se e veja os LEDs ficarem amarelos. 🟡

### Conta de administrador
1. No notebook autorizado, em **Criar conta**, escolha **Administrador** e informe o código mostrado pelo `npm run setup` (`ADMIN_SETUP_TOKEN` no `.env`).
2. Escaneie o QR code com um app autenticador e digite o código de 6 dígitos.
3. O painel `/admin` mostra os usuários e os eventos de segurança.

## 🌐 Publicar na web (Fly.io)

O app precisa de servidor Node contínuo e disco para o SQLite, então vai num container (`Dockerfile` + `fly.toml`) com volume persistente e HTTPS automático.

```bash
fly auth login
fly launch --no-deploy --copy-config          # aceite o fly.toml; troque o nome do app se "postura-led" estiver em uso
fly volumes create postura_dados --region iad --size 1
fly secrets set DATA_ENC_KEY=$(openssl rand -hex 32) BLIND_INDEX_KEY=$(openssl rand -hex 32) \
  PASSWORD_PEPPER=$(openssl rand -hex 32) ADMIN_SETUP_TOKEN=$(openssl rand -base64 18)
fly deploy
```

- Se o build ficar parado em "Waiting for a Depot worker", rode `fly deploy --depot=false` (usa o builder Docker do Fly).
- Se mudar o nome do app, atualize `ALLOWED_HOSTS` no `fly.toml` (ex.: `meu-app.fly.dev`).
- **Guarde as chaves** (`fly secrets` não as mostra de novo): perdê-las = perder contas e dados cifrados. Uma cópia local num `.env.producao` fica fora do git e da imagem.
- Painel admin fica fechado na web (`ADMIN_IPS` vazio). Para liberar, ponha seu IP público.
- Domínio próprio depois: `fly certs add seudominio.com`, crie o registro DNS indicado e acrescente o domínio em `ALLOWED_HOSTS`.

## ⚙️ Configuração

O `npm run setup` gera o `.env` (nunca versionado). Principais variáveis — modelo em [`.env.example`](.env.example):

| Variável | Para quê |
|---|---|
| `HOST` / `PORT` | `127.0.0.1` = só este computador · `0.0.0.0` = rede local |
| `ALLOWED_HOSTS` | Nomes aceitos no cabeçalho `Host` (anti DNS rebinding) |
| `ADMIN_IPS` | IPs autorizados para administradores (descubra o seu com `ipconfig`) |
| `TRUST_PROXY` | `true` só se o site estiver atrás de um proxy reverso seu (nginx, Caddy…): o IP passa a vir do último item do `X-Forwarded-For` |
| `ADMIN_SETUP_TOKEN` | Código exigido para criar conta admin |
| `COOKIE_SECURE` | `true` ao servir por HTTPS (cookies `Secure` + HSTS) |
| `DATA_ENC_KEY`, `BLIND_INDEX_KEY`, `PASSWORD_PEPPER` | Chaves de criptografia — **faça backup**: sem elas os dados não podem ser lidos |

As tolerâncias de cada métrica de postura ficam em [`src/lib/postura/config.ts`](src/lib/postura/config.ts).

## 🧱 Stack e estrutura

**Next.js 16** (App Router, Turbopack) · **React 19** · **TypeScript** · **Tailwind CSS 4** · **Three.js + React Three Fiber** · **Motion** · **Lenis** · **MediaPipe Tasks Vision** · `node:sqlite` · `crypto.argon2`

```
server.mjs              servidor de borda: hosts, IP real, portão de admin, limites, cabeçalhos
src/proxy.ts            CSP com nonce por requisição
src/app/                páginas (/, /login, /cadastro, /app, /admin) e rotas da API
src/server/             criptografia, banco, sessões, 2FA, auditoria (só no servidor)
src/lib/postura/        motor de postura (MediaPipe + LEDs no canvas) e tolerâncias
src/components/         landing 3D, formulários, app e painel admin
scripts/setup.mjs       gera o .env e baixa o modelo com SHA-256 conferido
scripts/pentest.mjs     bateria de pentest (npm run pentest)
```

## 🧪 Pentest

```bash
npm run pentest -- --a http://127.0.0.1:8141 --b http://127.0.0.1:8142 --db data/pentest.db --app /app --codigo-admin <ADMIN_SETUP_TOKEN>
```
Instruções completas (duas instâncias, banco de teste separado) em [`SEGURANCA.md`](SEGURANCA.md#como-repetir-o-pentest).

---

<div align="center">
<sub>Roda no seu notebook ou na web. Sem rastreadores, sem anúncios, sem upload de vídeo.</sub>
</div>
