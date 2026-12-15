// Servidor HTTP do Postura LED: primeira camada de defesa antes do Next.js.
//  - Host permitido (bloqueia DNS rebinding)
//  - IP real do socket num cabeçalho interno confiável (cabeçalhos de IP do cliente são descartados)
//  - remove cabeçalhos internos do Next que um atacante poderia forjar (ex.: x-middleware-subrequest)
//  - /admin e /api/admin só para os IPs autorizados (o Next confere de novo: defesa em profundidade)
//  - métodos HTTP restritos, limite de corpo, timeouts e cabeçalhos de segurança
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import next from "next";

// Arquivos criados pelo servidor (banco SQLite, WAL) só legíveis pelo próprio usuário.
process.umask(0o077);

const raiz = import.meta.dirname;
const arqEnv = path.join(raiz, ".env");
if (fs.existsSync(arqEnv)) process.loadEnvFile(arqEnv); // variáveis já definidas no ambiente têm prioridade
// Na nuvem (Fly.io etc.) não há .env: as chaves vêm como segredos no ambiente.
const faltando = ["DATA_ENC_KEY", "BLIND_INDEX_KEY", "PASSWORD_PEPPER", "ALLOWED_HOSTS"].filter(v => !process.env[v]);
if (faltando.length) {
  console.error(`Faltam variáveis: ${faltando.join(", ")}. Rode primeiro: npm run setup (ou defina-as no ambiente).`);
  process.exit(1);
}

const producao = process.argv.includes("--producao");
process.env.NODE_ENV ||= producao ? "production" : "development";

const lista = (v) => (v || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
const normalizarIp = (ip) => (ip || "").replace(/^::ffff:/, "");
const CFG = {
  host: process.env.HOST || "127.0.0.1",
  porta: Number(process.env.PORT || 8123),
  hostsPermitidos: new Set(lista(process.env.ALLOWED_HOSTS)),
  adminIps: new Set(lista(process.env.ADMIN_IPS).map(normalizarIp)),
  confiarProxy: process.env.TRUST_PROXY === "true",
  https: process.env.COOKIE_SECURE === "true",
};
const METODOS = new Set(["GET", "HEAD", "POST"]);
const CORPO_MAX = 16 * 1024;
export const CABECALHO_IP = "x-postura-ip";
const DESCARTAR = /^(x-postura-|x-forwarded-|forwarded$|x-real-ip$|true-client-ip$|cf-connecting-ip$|x-client-ip$|x-cluster-client-ip$|fastly-client-ip$|x-originating-ip$|x-middleware-|x-nonce$|x-invoke-|x-matched-path$|x-now-route-matches$)/i;

function nomeDoHost(cabecalho) {
  if (!cabecalho) return "";
  const h = cabecalho.trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);   // [::1]:8123 → [::1]
  return h.replace(/:\d+$/, "");
}

/**
 * IP real do cliente. Precisa ser lido ANTES de descartar os cabeçalhos de IP.
 * Com TRUST_PROXY=true vale o ÚLTIMO item do X-Forwarded-For: é o que o proxy confiável
 * acrescentou. Os anteriores vêm do próprio cliente e podem ser forjados.
 */
function ipDoCliente(req) {
  if (CFG.confiarProxy) {
    const xff = req.headers["x-forwarded-for"];
    const ultimo = (Array.isArray(xff) ? xff.join(",") : xff || "").split(",").map(s => s.trim()).filter(Boolean).pop();
    if (ultimo) return normalizarIp(ultimo);
  }
  return normalizarIp(req.socket.remoteAddress);
}

/** Normaliza o caminho para a checagem de admin (decodifica, junta barras, resolve "." e "..", minúsculas). */
function caminhoNormalizado(url) {
  let p = (url || "/").split(/[?#]/)[0];
  for (let i = 0; i < 3; i++) { try { const d = decodeURIComponent(p); if (d === p) break; p = d; } catch { break; } }
  // "/x/../admin" chega ao Next como "/admin": resolve os segmentos como ele faria.
  return path.posix.normalize("/" + p.replace(/\\/g, "/")).replace(/\/{2,}/g, "/").toLowerCase();
}
const rotaDeAdmin = (p) => /^\/(api\/)?admin(\/|$)/.test(p);

function recusar(res, status, texto) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", Connection: "close" });
  res.end(texto);
}

function cabecalhosDeSeguranca(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Origin-Agent-Cluster", "?1");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  res.setHeader("Permissions-Policy", "camera=(self), picture-in-picture=(self), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), display-capture=()");
  if (CFG.https) res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
}

/** Retorna null se a requisição pode seguir, ou [status, mensagem] para recusar. */
function filtrar(req) {
  const host = nomeDoHost(req.headers.host);
  if (!CFG.hostsPermitidos.has(host)) return [421, "Host não permitido."];
  if (!METODOS.has(req.method)) return [405, "Método não permitido."];

  const ip = ipDoCliente(req); // antes de descartar: com TRUST_PROXY o IP vem do X-Forwarded-For
  for (const nome of Object.keys(req.headers)) if (DESCARTAR.test(nome)) delete req.headers[nome];
  req.headers[CABECALHO_IP] = ip;

  const caminho = caminhoNormalizado(req.url);
  // Visitante anônimo de fora: barrado aqui mesmo. Com cookie de sessão, segue para o Next,
  // que recusa do mesmo jeito e ainda destrói a sessão se for um cookie de admin usado fora do IP.
  const temSessao = /(?:^|;\s*)sid=/.test(req.headers.cookie || "");
  if (rotaDeAdmin(caminho) && !CFG.adminIps.has(ip) && !temSessao) return [403, "Acesso negado."];

  const tamanho = Number(req.headers["content-length"] || 0);
  if (tamanho > CORPO_MAX) return [413, "Requisição grande demais."];
  // Sem Content-Length (corpo "chunked") o limite acima não valeria: exigido em todo POST.
  if (req.method === "POST" && !req.headers["content-length"]) return [411, "Content-Length obrigatório."];
  return null;
}

const app = next({ dev: !producao, dir: raiz, hostname: CFG.host, port: CFG.porta });
const handle = app.getRequestHandler();
await app.prepare();

const servidor = http.createServer((req, res) => {
  const bloqueio = filtrar(req);
  if (bloqueio) return recusar(res, ...bloqueio);
  cabecalhosDeSeguranca(res);
  handle(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) recusar(res, 500, "Erro interno.");
  });
});

// WebSocket (recarregamento do modo dev): mesmo filtro de Host
servidor.on("upgrade", (req, socket) => {
  if (!CFG.hostsPermitidos.has(nomeDoHost(req.headers.host))) socket.destroy();
});

servidor.headersTimeout = 15_000;
servidor.requestTimeout = 30_000;
servidor.keepAliveTimeout = 5_000;
servidor.maxHeadersCount = 100;

servidor.listen(CFG.porta, CFG.host, () => {
  const url = `http://${CFG.host === "127.0.0.1" || CFG.host === "0.0.0.0" ? "localhost" : CFG.host}:${CFG.porta}`;
  console.log(`Postura LED (${producao ? "produção" : "desenvolvimento"}) em ${url}`);
  console.log(`Hosts aceitos: ${[...CFG.hostsPermitidos].join(", ")}`);
  console.log(`IPs de administrador: ${[...CFG.adminIps].join(", ")}`);
});
