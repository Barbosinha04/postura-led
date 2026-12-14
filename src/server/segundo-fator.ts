import "server-only";
import type { NextRequest } from "next/server";
import { db } from "./banco";
import { decifrar } from "./cripto";
import { CFG, ipAdminPermitido } from "./config";
import { excedeuLimite, registrar } from "./auditoria";
import { ipDe, json, lerJson, verificarOrigem } from "./http";
import { COOKIE_PRE, criarSessao, usarPreAuth } from "./sessao";
import { verificarTotp } from "./totp";
import { buscarPorId } from "./contas";

/** Conclui o login (ou a ativação) do admin com o código do app autenticador. */
export async function concluirSegundoFator(req: NextRequest, finalidade: "login" | "ativar") {
  verificarOrigem(req);
  const ip = ipDe(req.headers);
  if (excedeuLimite(`2fa:${ip}`, CFG.loginMaxPorIp)) return json(429, { erro: "Muitas tentativas. Aguarde alguns minutos." });
  const c = await lerJson(req);
  const codigo = typeof c.codigo === "string" ? c.codigo.replace(/\s/g, "") : "";

  const pre = usarPreAuth(req.cookies.get(COOKIE_PRE)?.value, finalidade, ip);
  if (!pre) return json(401, { erro: "Sessão de verificação expirada. Faça login de novo." });
  const u = buscarPorId(pre.usuarioId);
  if (!u || u.papel !== "admin" || !ipAdminPermitido(ip) || !u.totp_enc) return json(401, { erro: "Sessão de verificação expirada. Faça login de novo." });
  if (finalidade === "login" && !u.totp_ativo) return json(401, { erro: "Sessão de verificação expirada. Faça login de novo." });

  const passo = verificarTotp(decifrar(u.totp_enc, "usuarios.totp")!, codigo, u.totp_ultimo);
  if (passo === null) {
    registrar("2fa_codigo_invalido", u.id, ip);
    return json(401, { erro: "Código inválido. Use o código atual do app autenticador." });
  }

  db().prepare("UPDATE usuarios SET totp_ultimo = ?, totp_ativo = 1, ultimo_login = ? WHERE id = ?").run(passo, Date.now(), u.id);
  registrar(finalidade === "ativar" ? "2fa_ativado" : "login_admin", u.id, ip);
  const res = json(200, { ok: true });
  criarSessao(res, u, ip, req.headers.get("user-agent") || "");
  return res;
}
