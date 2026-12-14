import type { NextRequest } from "next/server";
import { rota } from "@/server/http";
import { concluirSegundoFator } from "@/server/segundo-fator";

export const POST = rota((req: NextRequest) => concluirSegundoFator(req, "ativar"));
