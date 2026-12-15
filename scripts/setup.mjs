// Prepara o projeto:
//  1. cria o .env com chaves aleatórias (ou só acrescenta as variáveis que faltarem — nunca troca chaves existentes);
//  2. baixa o modelo de pose e confere o SHA-256 (scripts/baixar-modelo.mjs);
//  3. copia o WASM do MediaPipe para public/mediapipe.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const raiz = path.resolve(import.meta.dirname, "..");
const arqEnv = path.join(raiz, ".env");
const chave = () => crypto.randomBytes(32).toString("hex");

const VARIAVEIS = [
  ["HOST", "127.0.0.1", "Servidor (127.0.0.1 = só este notebook; 0.0.0.0 = toda a rede local)"],
  ["PORT", "8123"],
  ["ALLOWED_HOSTS", "localhost,127.0.0.1,[::1],192.168.0.100",
    "Nomes de host aceitos no cabeçalho Host (proteção contra DNS rebinding). Sem porta."],
  ["ADMIN_IPS", "127.0.0.1,::1,192.168.0.100",
    "IPs autorizados para administradores. 127.0.0.1/::1 = o próprio notebook; 192.168.0.100 = IP do notebook no Wi-Fi (exemplo — troque pelo seu, veja com ipconfig)"],
  ["ADMIN_SETUP_TOKEN", () => crypto.randomBytes(18).toString("base64url"),
    "Código secreto exigido para criar uma conta de administrador"],
  ["TRUST_PROXY", "false", "Só ative atrás de um proxy reverso confiável"],
  ["COOKIE_SECURE", "false", "Ative quando servir por HTTPS (cookies Secure + HSTS)"],
  ["SESSION_HOURS", "8"],
  ["ADMIN_SESSION_HOURS", "2"],
  ["LOGIN_MAX_POR_IP", "20", "Tentativas de login por IP a cada 15 min"],
  ["CADASTRO_MAX_POR_IP", "10", "Cadastros por IP a cada 15 min"],
  ["DATA_ENC_KEY", chave, "Chaves (32 bytes hex). Perder = perder os dados cifrados e as senhas"],
  ["BLIND_INDEX_KEY", chave],
  ["PASSWORD_PEPPER", chave],
];

// ---------- .env ----------
const existente = fs.existsSync(arqEnv) ? fs.readFileSync(arqEnv, "utf8") : "";
const definidas = new Set([...existente.matchAll(/^([A-Z_]+)=/gm)].map(m => m[1]));
let novo = existente ? existente.replace(/\s*$/, "\n") : "# Gerado por \"npm run setup\". NÃO compartilhe nem versione este arquivo.\n";
const acrescentadas = [];
for (const [nome, valor, comentario] of VARIAVEIS) {
  if (definidas.has(nome)) continue;
  novo += `${comentario ? `\n# ${comentario}\n` : ""}${nome}=${typeof valor === "function" ? valor() : valor}\n`;
  acrescentadas.push(nome);
}
if (acrescentadas.length) {
  fs.writeFileSync(arqEnv, novo, { mode: 0o600 });
  console.log(`.env: acrescentadas ${acrescentadas.join(", ")}`);
} else console.log(".env já completo — nada alterado.");
fs.mkdirSync(path.join(raiz, "data"), { recursive: true });

// ---------- modelo de pose ----------
await import("./baixar-modelo.mjs");

await import("./copiar-mediapipe.mjs");

const token = (fs.readFileSync(arqEnv, "utf8").match(/^ADMIN_SETUP_TOKEN=(.+)$/m) || [])[1];
console.log(`\nCódigo para criar conta de administrador (guarde em segredo): ${token}`);
