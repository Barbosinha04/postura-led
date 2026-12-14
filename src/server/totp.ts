import "server-only";
// TOTP (RFC 6238): HMAC-SHA1, 6 dígitos, passo de 30 s — compatível com Google Authenticator, Authy, 1Password etc.
import crypto from "node:crypto";

const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function gerarSegredo() {
  const bytes = crypto.randomBytes(20);
  let bits = "";
  for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  let out = "";
  for (let i = 0; i + 5 <= bits.length; i += 5) out += ALFABETO[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

function decodificar(segredo: string) {
  let bits = "";
  for (const ch of segredo.toUpperCase()) {
    const v = ALFABETO.indexOf(ch);
    if (v < 0) throw new Error("Segredo TOTP inválido");
    bits += v.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function codigo(segredo: string, passo: number) {
  const cont = Buffer.alloc(8);
  cont.writeBigUInt64BE(BigInt(passo));
  const h = crypto.createHmac("sha1", decodificar(segredo)).update(cont).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/**
 * Confere o código aceitando 1 passo de tolerância (±30 s).
 * Retorna o passo usado (para impedir reutilização) ou null.
 */
export function verificarTotp(segredo: string, entrada: string, ultimoPassoUsado: number): number | null {
  if (!/^\d{6}$/.test(entrada)) return null;
  const agora = Math.floor(Date.now() / 30_000);
  for (const d of [0, -1, 1]) {
    const passo = agora + d;
    if (passo <= ultimoPassoUsado) continue; // anti-replay
    const esperado = Buffer.from(codigo(segredo, passo));
    if (crypto.timingSafeEqual(esperado, Buffer.from(entrada))) return passo;
  }
  return null;
}

export function uriOtpauth(segredo: string, conta: string) {
  const emissor = "Postura LED";
  return `otpauth://totp/${encodeURIComponent(`${emissor}:${conta}`)}?secret=${segredo}&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=6&period=30`;
}
