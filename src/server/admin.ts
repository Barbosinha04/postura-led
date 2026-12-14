import "server-only";
import { db } from "./banco";
import { decifrar } from "./cripto";

export type UsuarioAdmin = { id: number; nome: string; email: string; tipo: string; doisFatores: boolean; criadoEm: number; ultimoLogin: number | null; bloqueado: boolean };
export type EventoAdmin = { id: number; em: number; tipo: string; usuarioId: number | null; ip: string };

export function listarUsuarios(): UsuarioAdmin[] {
  const linhas = db().prepare("SELECT id, email_enc, nome_enc, papel, totp_ativo, criado_em, ultimo_login, bloqueado_ate FROM usuarios ORDER BY id").all() as {
    id: number; email_enc: string; nome_enc: string; papel: string; totp_ativo: number; criado_em: number; ultimo_login: number | null; bloqueado_ate: number }[];
  return linhas.map(l => ({
    id: l.id,
    nome: decifrar(l.nome_enc, "usuarios.nome") ?? "",
    email: decifrar(l.email_enc, "usuarios.email") ?? "",
    tipo: l.papel,
    doisFatores: !!l.totp_ativo,
    criadoEm: l.criado_em,
    ultimoLogin: l.ultimo_login,
    bloqueado: l.bloqueado_ate > Date.now(),
  }));
}

export function listarEventos(): EventoAdmin[] {
  const linhas = db().prepare("SELECT id, em, tipo, usuario_id, ip_enc FROM eventos_seguranca ORDER BY id DESC LIMIT 200").all() as {
    id: number; em: number; tipo: string; usuario_id: number | null; ip_enc: string }[];
  return linhas.map(l => ({ id: l.id, em: l.em, tipo: l.tipo, usuarioId: l.usuario_id, ip: decifrar(l.ip_enc, "eventos.ip") ?? "" }));
}
