"use client";

import { useState } from "react";
import { motion } from "motion/react";

export type Dados2fa = { segredo?: string; otpauth?: string; qr?: string; ativar?: boolean };

export async function postar<T = Record<string, unknown>>(url: string, corpo: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(corpo) });
  } catch { throw new Error("Sem conexão com o servidor."); }
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((json as { erro?: string }).erro || "Algo deu errado. Tente de novo.");
  return json as T;
}

export function Cartao({ titulo, subtitulo, children }: { titulo: string; subtitulo?: string; children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      className="vidro rounded-3xl p-7 shadow-[0_30px_90px_-20px_rgba(0,0,0,.8)] md:p-9">
      <h1 className="font-display text-2xl font-extrabold tracking-tight md:text-3xl">{titulo}</h1>
      {subtitulo && <p className="mt-2 text-sm leading-relaxed text-suave">{subtitulo}</p>}
      <div className="mt-7">{children}</div>
    </motion.div>
  );
}

export function Erro({ texto }: { texto: string }) {
  return <p role="alert" aria-live="polite" className="min-h-5 text-[13.5px] text-[#ffb3c0]">{texto}</p>;
}

/** Etapa do segundo fator: mostra o QR (na ativação) e pede o código de 6 dígitos. */
export function Etapa2fa({ dados, aoConcluir }: { dados: Dados2fa; aoConcluir: () => void }) {
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const ativando = !!dados.segredo;

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(codigo)) { setErro("Digite os 6 números do app autenticador."); return; }
    setErro(""); setEnviando(true);
    try {
      await postar(ativando ? "/api/auth/2fa/ativar" : "/api/auth/2fa/verificar", { codigo });
      aoConcluir();
    } catch (e) { setErro((e as Error).message); setEnviando(false); setCodigo(""); }
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-5">
      {ativando && (
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-linha bg-black/30 p-5 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={dados.qr} alt="QR code para o app autenticador" width={184} height={184} className="rounded-xl bg-white p-2" />
          <p className="text-[13px] leading-relaxed text-suave">
            Escaneie com Google Authenticator, Microsoft Authenticator, Authy ou 1Password.
            Sem câmera? Digite a chave:
          </p>
          <code className="select-all break-all rounded-lg bg-white/5 px-3 py-2 font-mono text-[13px] tracking-wider text-led">{dados.segredo}</code>
        </div>
      )}
      <label className="rotulo">Código de 6 dígitos
        <input className="campo text-center font-mono text-2xl tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code"
          pattern="\d{6}" maxLength={6} value={codigo} autoFocus
          onChange={e => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))} />
      </label>
      <Erro texto={erro} />
      <button className="btn-led w-full" disabled={enviando}>{enviando ? "Verificando…" : ativando ? "Ativar e entrar" : "Verificar"}</button>
      <p className="text-center text-xs text-suave">O código muda a cada 30 segundos. A verificação expira em 10 minutos.</p>
    </form>
  );
}
