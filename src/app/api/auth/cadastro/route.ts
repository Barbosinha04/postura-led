import type { NextRequest } from "next/server";
import { db } from "@/server/banco";
import { cifrar, hashSenha, iguaisTempoConstante, indiceCego } from "@/server/cripto";
import { CFG, ipAdminPermitido } from "@/server/config";
import { excedeuLimite, registrar } from "@/server/auditoria";
import { ipDe, json, lerJson, rota, verificarOrigem } from "@/server/http";
import { normalizarEmail, problemaSenha, validarNome } from "@/server/validacao";
import { criarPreAuth, criarSessao } from "@/server/sessao";
import { buscarPorId, prepararTotp } from "@/server/contas";

export const POST = rota(async (req: NextRequest) => {
  verificarOrigem(req);
  const ip = ipDe(req.headers);
  if (excedeuLimite(`cad:${ip}`, CFG.cadastroMaxPorIp)) return json(429, { erro: "Muitas tentativas. Tente de novo mais tarde." });

  const c = await lerJson(req);
  const nome = validarNome(c.nome);
  if (!nome) return json(400, { erro: "Informe um nome entre 2 e 80 caracteres." });
  const email = normalizarEmail(c.email);
  if (!email) return json(400, { erro: "Informe um e-mail válido." });
  const erroSenha = problemaSenha(c.senha, email);
  if (erroSenha) return json(400, { erro: erroSenha });
  if (c.tipo !== "normal" && c.tipo !== "admin") return json(400, { erro: "Tipo de conta inválido." });
  const senha = c.senha as string;
  const tipo = c.tipo;

  if (tipo === "admin") {
    if (!ipAdminPermitido(ip)) {
      registrar("admin_cadastro_ip_bloqueado", null, ip);
      return json(403, { erro: "Contas de administrador só podem ser criadas no notebook autorizado." });
    }
    if (!CFG.codigoAdmin || typeof c.codigoAdmin !== "string" || !iguaisTempoConstante(c.codigoAdmin, CFG.codigoAdmin)) {
      registrar("admin_cadastro_codigo_invalido", null, ip);
      return json(403, { erro: "Código de administrador inválido." });
    }
  }

  const idx = indiceCego(email, "usuarios.email");
  if (db().prepare("SELECT 1 FROM usuarios WHERE email_idx = ?").get(idx)) {
    return json(409, { erro: "Não foi possível criar a conta com esse e-mail." });
  }

  const r = db().prepare(`INSERT INTO usuarios (email_idx, email_enc, nome_enc, senha_hash, papel, criado_em) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(idx, cifrar(email, "usuarios.email"), cifrar(nome, "usuarios.nome"), await hashSenha(senha), tipo, Date.now());
  const id = Number(r.lastInsertRowid);
  registrar(tipo === "admin" ? "cadastro_admin" : "cadastro", id, ip);

  if (tipo === "normal") {
    db().prepare("UPDATE usuarios SET ultimo_login = ? WHERE id = ?").run(Date.now(), id);
    const res = json(201, { ok: true });
    criarSessao(res, { id, papel: "normal" }, ip, req.headers.get("user-agent") || "");
    return res;
  }

  // Admin: só entra depois de ativar o 2FA
  const dados2fa = await prepararTotp(buscarPorId(id)!);
  const res = json(201, { precisa2fa: true, ...dados2fa });
  criarPreAuth(res, id, "ativar", ip);
  return res;
});
