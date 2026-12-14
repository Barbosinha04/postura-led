import type { NextRequest } from "next/server";
import { json, rota } from "@/server/http";
import { sessaoDe } from "@/server/contas";
import { decifrar } from "@/server/cripto";

export const GET = rota(async (req: NextRequest) => {
  const { sessao } = sessaoDe(req);
  if (!sessao) return json(401, { erro: "Não autenticado." });
  const u = sessao.usuario;
  return json(200, {
    nome: decifrar(u.nome_enc, "usuarios.nome"),
    email: decifrar(u.email_enc, "usuarios.email"),
    tipo: u.papel,
  });
});
