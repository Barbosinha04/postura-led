import "server-only";
// Senhas: Argon2id (RFC 9106) + pepper. Dados sensíveis: AES-256-GCM com o nome do campo como AAD.
// Busca por e-mail: índice cego HMAC-SHA256. Tokens: só o SHA-256 vai para o banco.
import crypto from "node:crypto";
import { promisify } from "node:util";

const argon2 = promisify(crypto.argon2);
const ARGON = { memory: 65536, passes: 3, parallelism: 4, tagLength: 32 };
const VERSAO = "v1";

function lerChave(nome: string) {
  const hex = process.env[nome];
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error(`${nome} ausente ou inválida no .env — rode npm run setup`);
  return Buffer.from(hex, "hex");
}

type Chaves = { dados: Buffer; indice: Buffer; pepper: Buffer };
const g = globalThis as unknown as { __posturaChaves?: Chaves };
function chaves(): Chaves {
  if (!g.__posturaChaves) {
    const c = { dados: lerChave("DATA_ENC_KEY"), indice: lerChave("BLIND_INDEX_KEY"), pepper: lerChave("PASSWORD_PEPPER") };
    if (c.dados.equals(c.indice) || c.dados.equals(c.pepper) || c.indice.equals(c.pepper)) throw new Error("As chaves do .env precisam ser diferentes.");
    g.__posturaChaves = c;
  }
  return g.__posturaChaves;
}

// ---------- senhas ----------
const b64 = (b: Buffer) => b.toString("base64").replace(/=+$/, "");
type ParamArgon = { memory: number; passes: number; parallelism: number; tagLength: number };

function derivar(senha: string, salt: Buffer, p: ParamArgon) {
  return argon2("argon2id", {
    message: Buffer.from(senha.normalize("NFKC"), "utf8"),
    nonce: salt,
    secret: chaves().pepper,
    ...p,
  }) as Promise<Buffer>;
}

export async function hashSenha(senha: string) {
  const salt = crypto.randomBytes(16);
  const hash = await derivar(senha, salt, ARGON);
  return `$argon2id$v=19$m=${ARGON.memory},t=${ARGON.passes},p=${ARGON.parallelism}$${b64(salt)}$${b64(hash)}`;
}

export async function verificarSenha(senha: string, phc: string) {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(phc || "");
  if (!m) return { ok: false, precisaRehash: false };
  const esperado = Buffer.from(m[5], "base64");
  const p = { memory: +m[1], passes: +m[2], parallelism: +m[3], tagLength: esperado.length };
  const obtido = await derivar(senha, Buffer.from(m[4], "base64"), p);
  const ok = obtido.length === esperado.length && crypto.timingSafeEqual(obtido, esperado);
  return { ok, precisaRehash: p.memory !== ARGON.memory || p.passes !== ARGON.passes || p.parallelism !== ARGON.parallelism };
}

// ---------- dados sensíveis ----------
export function cifrar(texto: string | null | undefined, campo: string) {
  if (texto === null || texto === undefined) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", chaves().dados, iv);
  c.setAAD(Buffer.from(campo));
  const ct = Buffer.concat([c.update(String(texto), "utf8"), c.final()]);
  return [VERSAO, iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function decifrar(valor: string | null | undefined, campo: string) {
  if (!valor) return null;
  const [versao, iv, tag, ct] = valor.split(".");
  if (versao !== VERSAO) throw new Error("Versão de cifra desconhecida");
  const d = crypto.createDecipheriv("aes-256-gcm", chaves().dados, Buffer.from(iv, "base64url"));
  d.setAAD(Buffer.from(campo));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}

export const indiceCego = (valor: string, campo: string) =>
  crypto.createHmac("sha256", chaves().indice).update(`${campo}:${valor}`).digest("hex");

// ---------- tokens ----------
export const gerarToken = () => crypto.randomBytes(32).toString("base64url");
export const hashToken = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

export function iguaisTempoConstante(a: string, b: string) {
  const x = crypto.createHash("sha256").update(a).digest();
  const y = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(x, y) && a.length === b.length;
}

// Hash "falso" para igualar o tempo de resposta quando o usuário não existe
let hashFalso: Promise<string> | null = null;
export const obterHashFalso = () => (hashFalso ??= hashSenha(crypto.randomBytes(16).toString("hex")));
