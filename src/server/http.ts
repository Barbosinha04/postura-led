import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { CABECALHO_IP, LIMITES, normalizarIp } from "./config";

export class ErroHttp extends Error {
  constructor(public status: number, mensagem: string) { super(mensagem); }
}

/** IP do cliente — vem do server.mjs, que descarta qualquer cabeçalho de IP enviado pelo cliente. */
export function ipDe(headers: Headers) {
  return normalizarIp(headers.get(CABECALHO_IP));
}

/** CSRF: requisições que alteram estado precisam vir da mesma origem (o Host já foi validado no server.mjs). */
export function verificarOrigem(req: NextRequest) {
  const origem = req.headers.get("origin");
  if (!origem || origem === "null") throw new ErroHttp(403, "Origem ausente.");
  let host: string;
  try { host = new URL(origem).host; } catch { throw new ErroHttp(403, "Origem inválida."); }
  if (host !== req.headers.get("host")) throw new ErroHttp(403, "Origem não permitida.");
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") throw new ErroHttp(403, "Origem não permitida.");
}

/** Lê o corpo JSON com limite de tamanho e profundidade, sem herdar protótipos. */
export async function lerJson(req: NextRequest): Promise<Record<string, unknown>> {
  if (!(req.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) throw new ErroHttp(415, "Envie JSON.");
  if (!req.body) return {};
  const leitor = req.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > LIMITES.corpoMaxBytes) { await leitor.cancel(); throw new ErroHttp(413, "Requisição grande demais."); }
    partes.push(value);
  }
  const texto = Buffer.concat(partes).toString("utf8");
  // Recusa aninhamento profundo antes do JSON.parse (ignorando chaves dentro de strings)
  let prof = 0, emString = false, escape = false;
  for (const ch of texto) {
    if (emString) { if (escape) escape = false; else if (ch === "\\") escape = true; else if (ch === '"') emString = false; continue; }
    if (ch === '"') emString = true;
    else if (ch === "{" || ch === "[") { if (++prof > 4) throw new ErroHttp(400, "JSON inválido."); }
    else if (ch === "}" || ch === "]") prof--;
  }
  let obj: unknown;
  try { obj = JSON.parse(texto || "{}", (k, v) => (k === "__proto__" || k === "constructor" || k === "prototype") ? undefined : v); }
  catch { throw new ErroHttp(400, "JSON inválido."); }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new ErroHttp(400, "JSON inválido.");
  return Object.assign(Object.create(null), obj);
}

export function json(status: number, corpo: unknown) {
  return NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });
}

/** Envolve um handler: converte ErroHttp em resposta e esconde erros internos. */
export function rota(fn: (req: NextRequest) => Promise<NextResponse> | NextResponse) {
  return async (req: NextRequest) => {
    try { return await fn(req); }
    catch (e) {
      if (e instanceof ErroHttp) return json(e.status, { erro: e.message });
      console.error(e);
      return json(500, { erro: "Erro interno." });
    }
  };
}
