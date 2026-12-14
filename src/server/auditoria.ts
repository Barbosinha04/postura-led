import "server-only";
import { db } from "./banco";
import { cifrar } from "./cripto";
import { LIMITES } from "./config";

type Contador = { inicio: number; n: number };
const g = globalThis as unknown as { __posturaLimites?: Map<string, Contador>; __posturaLogVisto?: Map<string, number> };
const contadores = (g.__posturaLimites ??= new Map());
const vistos = (g.__posturaLogVisto ??= new Map());

/** Conta uma tentativa na janela; retorna true se passou do máximo. */
export function excedeuLimite(chave: string, max: number) {
  const agora = Date.now();
  let c = contadores.get(chave);
  if (!c || agora - c.inicio > LIMITES.janelaMs) c = { inicio: agora, n: 0 };
  c.n++;
  contadores.set(chave, c);
  if (contadores.size > 50_000) for (const [k, v] of contadores) if (agora - v.inicio > LIMITES.janelaMs) contadores.delete(k);
  return c.n > max;
}

/**
 * Registra um evento de segurança (IP cifrado). Eventos repetidos do mesmo tipo/IP/usuário
 * são registrados no máximo 1 vez por minuto, para o log não poder ser inundado.
 */
export function registrar(tipo: string, usuarioId: number | null, ip: string) {
  const chave = `${tipo}|${ip}|${usuarioId ?? ""}`;
  const agora = Date.now();
  if ((vistos.get(chave) ?? 0) > agora - 60_000) return;
  vistos.set(chave, agora);
  if (vistos.size > 10_000) for (const [k, t] of vistos) if (t < agora - 60_000) vistos.delete(k);
  db().prepare("INSERT INTO eventos_seguranca (em, tipo, usuario_id, ip_enc) VALUES (?, ?, ?, ?)")
    .run(agora, tipo, usuarioId, cifrar(ip, "eventos.ip"));
}
