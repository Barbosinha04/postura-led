import "server-only";

const RE_EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const COMUNS = new Set(["1234567890", "12345678910", "123456789012", "0123456789", "senha12345", "senha123456", "password123",
  "password1234", "qwertyuiop", "qwerty12345", "abcdefghij", "abc1234567", "senhasenha", "iloveyou12", "admin12345", "brasil2026"]);

/** NFKC + minúsculas; recusa o que não for ASCII depois de normalizar (homógrafos). */
export function normalizarEmail(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 254) return null;
  const e = v.normalize("NFKC").trim().toLowerCase();
  if (!/^[\x21-\x7e]+$/.test(e) || !RE_EMAIL.test(e)) return null;
  return e;
}

export function validarNome(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const n = v.normalize("NFKC").replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, "").trim();
  return n.length >= 2 && n.length <= 80 ? n : null;
}

export function problemaSenha(senha: unknown, email: string): string | null {
  if (typeof senha !== "string") return "Senha inválida.";
  if (senha.length < 10) return "A senha precisa ter pelo menos 10 caracteres.";
  if (senha.length > 128) return "A senha pode ter no máximo 128 caracteres.";
  const s = senha.toLowerCase();
  if (COMUNS.has(s) || /^(.)\1+$/.test(senha) || new Set(senha).size < 4) return "Essa senha é fácil demais de adivinhar.";
  const local = email.split("@")[0];
  if (local.length >= 4 && s.includes(local)) return "A senha não pode conter o seu e-mail.";
  return null;
}
