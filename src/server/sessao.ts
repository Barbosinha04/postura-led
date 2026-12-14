import "server-only";
import type { NextResponse } from "next/server";
import { db, type LinhaUsuario } from "./banco";
import { cifrar, decifrar, gerarToken, hashToken } from "./cripto";
import { CFG, LIMITES, ipAdminPermitido } from "./config";
import { registrar } from "./auditoria";

export const COOKIE_SESSAO = "sid";
export const COOKIE_PRE = "pre";

export type Sessao = { tokenHash: string; usuario: Pick<LinhaUsuario, "id" | "papel" | "nome_enc" | "email_enc"> };

/**
 * Cria a sessão e encerra todas as outras da conta (sessão única: um token antigo
 * vazado deixa de valer no próximo login). Sessões de admin ficam presas ao IP.
 */
export function criarSessao(res: NextResponse, usuario: Pick<LinhaUsuario, "id" | "papel">, ip: string, userAgent: string) {
  const token = gerarToken();
  const horas = usuario.papel === "admin" ? CFG.horasSessaoAdmin : CFG.horasSessao;
  const agora = Date.now();
  const banco = db();
  banco.prepare("DELETE FROM sessoes WHERE usuario_id = ?").run(usuario.id);
  banco.prepare("DELETE FROM pre_auth WHERE usuario_id = ?").run(usuario.id);
  banco.prepare("INSERT INTO sessoes (token_hash, usuario_id, criada_em, expira_em, ip_enc, ua_enc) VALUES (?, ?, ?, ?, ?, ?)")
    .run(hashToken(token), usuario.id, agora, agora + horas * 3_600_000, cifrar(ip, "sessoes.ip"), cifrar(userAgent.slice(0, 300), "sessoes.ua"));
  res.cookies.set(COOKIE_SESSAO, token, { httpOnly: true, sameSite: "strict", path: "/", maxAge: horas * 3600, secure: CFG.cookieSeguro, priority: "high" });
  res.cookies.set(COOKIE_PRE, "", { httpOnly: true, sameSite: "strict", path: "/api/auth/2fa", maxAge: 0, secure: CFG.cookieSeguro });
}

export function lerSessao(token: string | undefined, ip: string): Sessao | null {
  if (!token || token.length > 64 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const tokenHash = hashToken(token);
  const banco = db();
  const l = banco.prepare(`
    SELECT s.expira_em, s.ip_enc, u.id, u.papel, u.nome_enc, u.email_enc
    FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id WHERE s.token_hash = ?`).get(tokenHash) as
    | { expira_em: number; ip_enc: string; id: number; papel: "normal" | "admin"; nome_enc: string; email_enc: string } | undefined;
  if (!l) return null;
  if (l.expira_em < Date.now()) {
    banco.prepare("DELETE FROM sessoes WHERE token_hash = ?").run(tokenHash);
    return null;
  }
  if (l.papel === "admin" && (!ipAdminPermitido(ip) || decifrar(l.ip_enc, "sessoes.ip") !== ip)) {
    // Cookie de admin usado fora do IP de origem: a sessão é destruída na hora
    banco.prepare("DELETE FROM sessoes WHERE token_hash = ?").run(tokenHash);
    registrar("admin_sessao_ip_bloqueado", l.id, ip);
    return null;
  }
  return { tokenHash, usuario: { id: l.id, papel: l.papel, nome_enc: l.nome_enc, email_enc: l.email_enc } };
}

export function encerrarSessao(tokenHash: string) {
  db().prepare("DELETE FROM sessoes WHERE token_hash = ?").run(tokenHash);
}

// ---------- pré-autenticação (2FA) ----------
export function criarPreAuth(res: NextResponse, usuarioId: number, finalidade: "login" | "ativar", ip: string) {
  const token = gerarToken();
  const banco = db();
  banco.prepare("DELETE FROM pre_auth WHERE usuario_id = ?").run(usuarioId);
  banco.prepare("INSERT INTO pre_auth (token_hash, usuario_id, finalidade, expira_em, ip_enc) VALUES (?, ?, ?, ?, ?)")
    .run(hashToken(token), usuarioId, finalidade, Date.now() + LIMITES.preAuthMinutos * 60_000, cifrar(ip, "pre.ip"));
  res.cookies.set(COOKIE_PRE, token, { httpOnly: true, sameSite: "strict", path: "/api/auth/2fa", maxAge: LIMITES.preAuthMinutos * 60, secure: CFG.cookieSeguro });
}

/** Conta uma tentativa e devolve a pré-autenticação válida (mesmo IP, não expirada, < 5 tentativas). */
export function usarPreAuth(token: string | undefined, finalidade: "login" | "ativar", ip: string) {
  if (!token || token.length > 64 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const banco = db();
  const th = hashToken(token);
  const p = banco.prepare("SELECT * FROM pre_auth WHERE token_hash = ?").get(th) as
    | { usuario_id: number; finalidade: string; expira_em: number; tentativas: number; ip_enc: string } | undefined;
  if (!p || p.finalidade !== finalidade || p.expira_em < Date.now() || decifrar(p.ip_enc, "pre.ip") !== ip) return null;
  if (p.tentativas >= LIMITES.tentativas2fa) {
    banco.prepare("DELETE FROM pre_auth WHERE token_hash = ?").run(th);
    return null;
  }
  banco.prepare("UPDATE pre_auth SET tentativas = tentativas + 1 WHERE token_hash = ?").run(th);
  return { usuarioId: p.usuario_id, tokenHash: th };
}
