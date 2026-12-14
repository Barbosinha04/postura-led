import type { NextRequest } from "next/server";
import { json, rota } from "@/server/http";
import { exigirAdmin } from "@/server/contas";
import { listarUsuarios } from "@/server/admin";

export const GET = rota(async (req: NextRequest) => {
  if (!exigirAdmin(req)) return json(403, { erro: "Acesso negado." });
  return json(200, listarUsuarios());
});
