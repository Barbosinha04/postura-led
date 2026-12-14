import "server-only";
import QRCode from "qrcode";
import type { NextRequest } from "next/server";
import { db, type LinhaUsuario } from "./banco";
import { cifrar, decifrar } from "./cripto";
import { gerarSegredo, uriOtpauth } from "./totp";
import { ipDe } from "./http";
import { lerSessao, COOKIE_SESSAO, type Sessao } from "./sessao";
import { ipAdminPermitido } from "./config";
import { registrar } from "./auditoria";

export const buscarPorId = (id: number) =>
  db().prepare("SELECT * FROM usuarios WHERE id = ?").get(id) as LinhaUsuario | undefined;

/** Gera (ou regenera, se ainda não ativado) o segredo TOTP do admin e devolve os dados para o app autenticador. */
export async function prepararTotp(usuario: LinhaUsuario) {
  const segredo = gerarSegredo();
  db().prepare("UPDATE usuarios SET totp_enc = ?, totp_ativo = 0, totp_ultimo = 0 WHERE id = ?")
    .run(cifrar(segredo, "usuarios.totp"), usuario.id);
  const email = decifrar(usuario.email_enc, "usuarios.email") || "admin";
  const otpauth = uriOtpauth(segredo, email);
  const svg = await QRCode.toString(otpauth, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#0b0f14", light: "#ffffff" } });
  return { segredo, otpauth, qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` };
}

/** Sessão da requisição (route handlers). */
export function sessaoDe(req: NextRequest): { sessao: Sessao | null; ip: string } {
  const ip = ipDe(req.headers);
  return { sessao: lerSessao(req.cookies.get(COOKIE_SESSAO)?.value, ip), ip };
}

/** Exige admin: sessão válida (a leitura já derruba cookies usados fora do IP), papel admin e IP autorizado. */
export function exigirAdmin(req: NextRequest): Sessao | null {
  const { sessao, ip } = sessaoDe(req);
  if (!sessao || !ipAdminPermitido(ip)) return null;
  if (sessao.usuario.papel !== "admin") {
    registrar("admin_rota_sem_permissao", sessao.usuario.id, ip);
    return null;
  }
  return sessao;
}
