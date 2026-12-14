import "server-only";

const lista = (v?: string) => (v || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
export const normalizarIp = (ip: string | null | undefined) => (ip || "").replace(/^::ffff:/, "");

export const CFG = {
  adminIps: new Set(lista(process.env.ADMIN_IPS).map(normalizarIp)),
  cookieSeguro: process.env.COOKIE_SECURE === "true",
  horasSessao: Number(process.env.SESSION_HOURS || 8),
  horasSessaoAdmin: Number(process.env.ADMIN_SESSION_HOURS || 2),
  loginMaxPorIp: Number(process.env.LOGIN_MAX_POR_IP || 20),
  cadastroMaxPorIp: Number(process.env.CADASTRO_MAX_POR_IP || 10),
  codigoAdmin: process.env.ADMIN_SETUP_TOKEN || "",
  caminhoBanco: process.env.DB_PATH || "data/postura.db",
};

export const LIMITES = {
  corpoMaxBytes: 16 * 1024,
  janelaMs: 15 * 60_000,
  falhasAteBloquear: 5,
  bloqueioContaMs: 15 * 60_000,
  preAuthMinutos: 10,
  tentativas2fa: 5,
};

/** Cabeçalho preenchido pelo server.mjs com o IP do socket (o do cliente é descartado). */
export const CABECALHO_IP = "x-postura-ip";

export const ipAdminPermitido = (ip: string) => !!ip && CFG.adminIps.has(ip);
