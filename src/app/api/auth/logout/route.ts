import type { NextRequest } from "next/server";
import { json, rota, verificarOrigem } from "@/server/http";
import { COOKIE_SESSAO, encerrarSessao } from "@/server/sessao";
import { sessaoDe } from "@/server/contas";
import { registrar } from "@/server/auditoria";
import { CFG } from "@/server/config";

export const POST = rota(async (req: NextRequest) => {
  verificarOrigem(req);
  const { sessao, ip } = sessaoDe(req);
  if (sessao) {
    encerrarSessao(sessao.tokenHash);
    registrar("logout", sessao.usuario.id, ip);
  }
  const res = json(200, { ok: true });
  res.cookies.set(COOKIE_SESSAO, "", { httpOnly: true, sameSite: "strict", path: "/", maxAge: 0, secure: CFG.cookieSeguro });
  return res;
});
