import type { NextRequest } from "next/server";
import { db, type LinhaUsuario } from "@/server/banco";
import { hashSenha, indiceCego, obterHashFalso, verificarSenha } from "@/server/cripto";
import { CFG, LIMITES, ipAdminPermitido } from "@/server/config";
import { excedeuLimite, registrar } from "@/server/auditoria";
import { ipDe, json, lerJson, rota, verificarOrigem } from "@/server/http";
import { normalizarEmail } from "@/server/validacao";
import { criarPreAuth, criarSessao } from "@/server/sessao";
import { prepararTotp } from "@/server/contas";

const INVALIDO = { erro: "E-mail ou senha inválidos." };
const MUITAS = { erro: "Muitas tentativas. Aguarde alguns minutos." };

export const POST = rota(async (req: NextRequest) => {
  verificarOrigem(req);
  const ip = ipDe(req.headers);
  if (excedeuLimite(`login:${ip}`, CFG.loginMaxPorIp)) {
    registrar("login_limite_ip", null, ip);
    return json(429, MUITAS);
  }
  const c = await lerJson(req);
  const email = normalizarEmail(c.email);
  const senha = c.senha;
  // Senha absurda é recusada antes do Argon2 (evita DoS de CPU/memória)
  if (!email || typeof senha !== "string" || senha.length === 0 || senha.length > 128) return json(401, INVALIDO);

  const u = db().prepare("SELECT * FROM usuarios WHERE email_idx = ?").get(indiceCego(email, "usuarios.email")) as LinhaUsuario | undefined;
  if (!u) {
    await verificarSenha(senha, await obterHashFalso()); // mesmo custo: não revela se o e-mail existe
    registrar("login_falhou", null, ip);
    return json(401, INVALIDO);
  }

  // Admin fora do IP autorizado: resposta genérica, sem contar falha (ninguém de fora testa senhas nem bloqueia o admin)
  if (u.papel === "admin" && !ipAdminPermitido(ip)) {
    await verificarSenha(senha, await obterHashFalso());
    registrar("admin_login_ip_bloqueado", u.id, ip);
    return json(401, INVALIDO);
  }

  if (u.bloqueado_ate > Date.now()) {
    await verificarSenha(senha, await obterHashFalso());
    return json(429, MUITAS);
  }

  const { ok, precisaRehash } = await verificarSenha(senha, u.senha_hash);
  if (!ok) {
    const falhas = u.falhas_login + 1;
    const bloquear = falhas >= LIMITES.falhasAteBloquear;
    db().prepare("UPDATE usuarios SET falhas_login = ?, bloqueado_ate = ? WHERE id = ?")
      .run(bloquear ? 0 : falhas, bloquear ? Date.now() + LIMITES.bloqueioContaMs : 0, u.id);
    registrar(bloquear ? "conta_bloqueada" : "login_falhou", u.id, ip);
    return json(401, INVALIDO);
  }

  db().prepare("UPDATE usuarios SET falhas_login = 0, bloqueado_ate = 0 WHERE id = ?").run(u.id);
  if (precisaRehash) db().prepare("UPDATE usuarios SET senha_hash = ? WHERE id = ?").run(await hashSenha(senha), u.id);

  if (u.papel === "admin") {
    if (u.totp_ativo) {
      const res = json(200, { precisa2fa: true });
      criarPreAuth(res, u.id, "login", ip);
      return res;
    }
    // Admin que ainda não ativou o 2FA: precisa ativar antes de entrar
    const res = json(200, { precisa2fa: true, ativar: true, ...(await prepararTotp(u)) });
    criarPreAuth(res, u.id, "ativar", ip);
    return res;
  }

  db().prepare("UPDATE usuarios SET ultimo_login = ? WHERE id = ?").run(Date.now(), u.id);
  registrar("login", u.id, ip);
  const res = json(200, { ok: true });
  criarSessao(res, u, ip, req.headers.get("user-agent") || "");
  return res;
});
