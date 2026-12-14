import "server-only";
import { cookies, headers } from "next/headers";
import { CABECALHO_IP, normalizarIp } from "./config";
import { COOKIE_SESSAO, lerSessao } from "./sessao";
import { decifrar } from "./cripto";

/** Sessão para Server Components (páginas). Sempre dinâmico: lê cookies e cabeçalhos da requisição. */
export async function sessaoDaPagina() {
  const [c, h] = await Promise.all([cookies(), headers()]);
  const ip = normalizarIp(h.get(CABECALHO_IP));
  const sessao = lerSessao(c.get(COOKIE_SESSAO)?.value, ip);
  const usuario = sessao
    ? { nome: decifrar(sessao.usuario.nome_enc, "usuarios.nome") ?? "", tipo: sessao.usuario.papel }
    : null;
  return { sessao, usuario, ip };
}
