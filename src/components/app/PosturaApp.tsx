"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { MotorPostura, corSev, type EstadoPostura } from "@/lib/postura/motor";
import { LIMIAR_FORA, METRICAS } from "@/lib/postura/config";

type Usuario = { nome: string; tipo: "normal" | "admin" };
const C = 2 * Math.PI * 52;

const fmtTempo = (ms: number) => {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
};

export default function PosturaApp({ usuario }: { usuario: Usuario }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const motor = useRef<MotorPostura | null>(null);
  const router = useRouter();
  const [e, setE] = useState<EstadoPostura | null>(null);
  const prefs = e?.prefs ?? { som: true, silhueta: true, voz: true };

  useEffect(() => {
    const m = new MotorPostura(video.current!, canvas.current!, setE);
    motor.current = m;
    const esc = (ev: KeyboardEvent) => { if (ev.key === "Escape") m.cancelarCalibracao(); };
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("keydown", esc); m.destruir(); };
  }, []);

  const mudarPref = (k: "som" | "silhueta" | "voz") => motor.current?.alternarPref(k);

  async function sair() {
    await fetch("/api/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", credentials: "same-origin" }).catch(() => {});
    router.replace("/login");
    router.refresh();
  }

  const ligada = e?.camera === "ligada";
  const proporcao = e?.proporcao ?? 16 / 9;
  const pessoa = !!e?.pessoa && e.nota !== null;
  const nota = pessoa ? e!.nota! : null;
  const corNota = nota === null ? "#3a4555" : (() => { const s = 1 - nota / 100; const c = corSev(e!.bom ? Math.min(0.3, s) : Math.max(0.6, s)); return `rgb(${c.join(",")})`; })();
  const geral = e ? Math.max(...METRICAS.map(m => e.sev[m.id])) : 0;
  const corGeral = `rgb(${corSev(geral).join(",")})`;

  let mensagem: { texto: string; erro?: boolean } | null = null;
  if (e?.erro) mensagem = { texto: e.erro, erro: true };
  else if (ligada && e?.modelo === "carregando") mensagem = { texto: "Carregando o modelo de pose…" };
  else if (ligada && e?.modelo === "pronto" && !e.pessoa) mensagem = { texto: "Ninguém na câmera — sente-se de frente, com cabeça e ombros visíveis" };
  else if (ligada && e?.modelo === "pronto" && !e.calibrado && !e.calibracao) mensagem = { texto: "Sem foto de referência — clique em Tirar foto de referência para começar" };

  return (
    <div className="min-h-[100dvh]">
      <header className="flex flex-wrap items-center gap-4 border-b border-linha px-5 py-4 md:px-8">
        <Link href="/" className="font-display text-sm font-semibold tracking-[0.2em]">POSTURA<span className="text-led neon-texto">·</span>LED</Link>
        <span className="hidden text-[13px] text-suave lg:inline">Tudo roda no seu navegador — nenhuma imagem sai do seu computador.</span>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <span className="text-suave">Olá, <span className="text-texto">{usuario.nome.split(" ")[0]}</span></span>
          {usuario.tipo === "admin" && <Link href="/admin" className="text-amb hover:underline">Painel admin</Link>}
          <button onClick={sair} className="btn-fantasma !px-4 !py-1.5 !text-[13px]">Sair</button>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1500px] gap-5 p-4 md:p-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* ---------- palco ---------- */}
        <section className="flex min-w-0 flex-col gap-2.5">
          <div className="relative w-full overflow-hidden rounded-3xl border border-linha bg-black shadow-[0_0_0_1px_rgba(34,255,136,.05),0_24px_70px_rgba(0,0,0,.65)]"
            style={{ aspectRatio: String(proporcao) }}>
            <video ref={video} playsInline muted className="absolute inset-0 h-full w-full -scale-x-100 object-contain [filter:brightness(.38)_saturate(.55)_contrast(1.05)]" />
            <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100 object-contain" />

            <AnimatePresence>
              {!ligada && (
                <motion.div exit={{ opacity: 0 }} className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-[radial-gradient(circle_at_center,rgba(34,255,136,.09),rgba(0,0,0,.88)_70%)] p-6 text-center">
                  <div className="font-display text-xl font-bold md:text-2xl">Ligue a câmera para começar</div>
                  <p className="max-w-md text-sm leading-relaxed text-suave">Sente-se de frente para o notebook, com a cabeça e os ombros aparecendo. Os LEDs ficam <b className="text-led">verdes</b> na postura correta e <b className="text-amb">amarelos</b> fora dela.</p>
                  <button className="btn-led" onClick={() => motor.current?.ligarCamera()} disabled={e?.camera === "ligando"}>
                    {e?.camera === "ligando" ? "Ligando…" : "Ligar câmera"}
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {(e?.calibracao?.fase === "checagem" || e?.calibracao?.fase === "coleta") && (
                <motion.div key="checagem" initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }}
                  className="absolute bottom-3 left-3 top-3 flex w-[min(320px,calc(100%-24px))] flex-col gap-3 overflow-y-auto rounded-2xl border border-linha bg-black/75 p-4 backdrop-blur">
                  <div className="etiqueta">Teste antes da foto</div>
                  <div className="flex items-baseline gap-3">
                    <span className={`font-display text-5xl font-black ${e.calibracao.numero === "100%" ? "text-led neon-texto" : "text-amb"}`}>{e.calibracao.numero}</span>
                    <span className="text-[12.5px] text-suave">{e.calibracao.fase === "coleta" ? "tirando a foto" : "precisa chegar a 100%"}</span>
                  </div>
                  <div className="text-[13.5px] leading-snug">{e.calibracao.texto}</div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full bg-led shadow-[0_0_12px_var(--color-led)] transition-[width] duration-100" style={{ width: `${e.calibracao.progresso * 100}%` }} />
                  </div>
                  <ul className="flex flex-col gap-1.5">
                    {e.calibracao.itens.map(i => (
                      <li key={i.id} className={`rounded-xl px-3 py-2 text-[13px] ${i.ok ? "bg-white/[0.03]" : "border border-amb/50 bg-amb/10"}`}>
                        <div className="flex items-center gap-2">
                          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${i.ok ? "bg-led shadow-[0_0_10px_var(--color-led)]" : "bg-amb shadow-[0_0_10px_var(--color-amb)]"}`} />
                          <span className="flex-1">{i.nome}</span>
                          <span className="font-mono text-[11.5px] text-suave">{i.valor}</span>
                        </div>
                        {!i.ok && <div className="mt-1 pl-[18px] font-semibold text-amb">→ {i.dica}</div>}
                      </li>
                    ))}
                  </ul>
                  <div className="etiqueta mt-auto">Esc para cancelar</div>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {(e?.calibracao?.fase === "ok" || e?.calibracao?.fase === "erro") && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/45 p-6 text-center">
                  <div className={`font-display text-7xl font-black md:text-8xl ${e.calibracao.fase === "erro" ? "text-amb" : "text-led neon-texto"}`}>{e.calibracao.numero}</div>
                  <div className="max-w-xl text-base md:text-lg">{e.calibracao.texto}</div>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {e?.alerta && (
                <motion.div initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} role="alert"
                  className="alerta-pulso absolute left-1/2 top-4 max-w-[calc(100%-24px)] -translate-x-1/2 rounded-xl border border-amb/70 bg-amb/15 px-4 py-2.5 text-center text-sm font-semibold text-amb md:text-[15px]">
                  ⚠ {e.alerta}
                </motion.div>
              )}
            </AnimatePresence>

            {mensagem && (
              <div role={mensagem.erro ? "alert" : "status"}
                className={`absolute bottom-4 left-1/2 max-w-[calc(100%-24px)] -translate-x-1/2 rounded-2xl border bg-black/80 px-4 py-2.5 text-center text-[13.5px] backdrop-blur ${mensagem.erro ? "border-perigo text-[#ffd0d8]" : "border-linha"}`}>
                {mensagem.texto}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[12px] text-suave">
            <span>modelo: <b className="font-semibold text-texto">{e?.modelo === "pronto" ? `pronto (${e.delegate})` : e?.modelo ?? "carregando"}</b></span>
            <span>fps: <b className="font-semibold text-texto">{ligada ? e?.fps : "–"}</b></span>
            <span>referência: <b className="font-semibold text-texto">{e?.calibrado ? "ok" : "pendente"}</b></span>
            <span>mini player: <b className="font-semibold text-texto">{e?.pip ? "aberto" : e?.suportaPip === false ? "não suportado" : "fechado"}</b></span>
          </div>
        </section>

        {/* ---------- painel ---------- */}
        <aside className="flex min-w-0 flex-col gap-4">
          <Card titulo="Nota da postura">
            <div className="flex items-center gap-5">
              <div className="relative h-28 w-28 shrink-0">
                <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
                  <circle cx="60" cy="60" r="52" fill="none" stroke="#1b2430" strokeWidth="10" />
                  <circle cx="60" cy="60" r="52" fill="none" strokeWidth="10" strokeLinecap="round" stroke={corNota}
                    strokeDasharray={C} strokeDashoffset={C * (1 - (nota ?? 0) / 100)}
                    style={{ transition: "stroke-dashoffset .35s ease, stroke .35s", filter: `drop-shadow(0 0 6px ${corNota})` }} />
                </svg>
                <div className="absolute inset-0 grid place-items-center font-display text-3xl font-extrabold">{nota ?? "–"}</div>
              </div>
              <div>
                <div className={`font-display text-lg font-bold ${!pessoa ? "text-suave" : e!.bom ? "text-led neon-texto" : "text-amb"}`}>
                  {!ligada ? "Aguardando" : !e?.pessoa ? "Ninguém na câmera" : !e.calibrado ? "Aguardando referência" : e.bom ? "Postura correta" : "Fora de postura"}
                </div>
                <div className="mt-2 text-[13px] text-suave">Boa postura: <b className="text-texto">{e?.sessaoPct != null ? `${e.sessaoPct}%` : "–"}</b></div>
                <div className="text-[13px] text-suave">Tempo monitorado: <b className="font-mono text-texto">{fmtTempo(e?.tempoMs ?? 0)}</b></div>
              </div>
            </div>
          </Card>

          <Card titulo="Verificações">
            <ul className="flex flex-col gap-1">
              {METRICAS.map(m => {
                const s = e?.sev[m.id] ?? 0;
                const estado = !pessoa ? "" : s >= LIMIAR_FORA ? "fora" : "ok";
                return (
                  <li key={m.id} className="flex items-center gap-3 rounded-xl bg-white/[0.02] px-3 py-2.5 text-sm">
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full transition ${estado === "ok" ? "bg-led shadow-[0_0_10px_var(--color-led)]" : estado === "fora" ? "bg-amb shadow-[0_0_10px_var(--color-amb)]" : "bg-[#3a4555]"}`} />
                    <span className="flex-1">{m.nome}</span>
                    <span className="font-mono text-[12.5px] text-suave">{pessoa ? e?.valores[m.id] ?? "–" : "–"}</span>
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card titulo="Controles">
            <div className="grid grid-cols-2 gap-2">
              <button className="btn-led col-span-2 !rounded-xl" onClick={() => motor.current?.ligarCamera()} disabled={ligada || e?.camera === "ligando"}>
                {ligada ? "Câmera ligada" : e?.camera === "ligando" ? "Ligando…" : "Ligar câmera"}
              </button>
              <button className="btn-fantasma col-span-2 !rounded-xl" onClick={() => motor.current?.iniciarCalibracao()} disabled={!ligada || e?.modelo !== "pronto" || !!e?.calibracao}>{e?.calibrado ? "Tirar nova foto de referência" : "Tirar foto de referência"}</button>
              <button className={`${e?.pip ? "btn-fantasma" : "btn-led"} col-span-2 !rounded-xl`} disabled={!ligada || !e?.suportaPip}
                onClick={() => (e?.pip ? motor.current?.fecharPip() : motor.current?.abrirPip())}
                title={e?.suportaPip ? "Abre um quadradinho sempre por cima das outras janelas" : "Seu navegador não suporta janela flutuante — use o Chrome ou o Edge"}>
                {e?.pip ? "Fechar mini player" : "⧉ Abrir mini player flutuante"}
              </button>
              <button className="btn-fantasma col-span-2 !rounded-xl !px-3" aria-pressed={prefs.voz} onClick={() => mudarPref("voz")}>{prefs.voz ? "🗣 Voz avisando: on" : "🤐 Voz avisando: off"}</button>
              <button className="btn-fantasma !rounded-xl !px-3" aria-pressed={prefs.som} onClick={() => mudarPref("som")}>{prefs.som ? "🔊 Som: on" : "🔇 Som: off"}</button>
              <button className="btn-fantasma !rounded-xl !px-3" aria-pressed={prefs.silhueta} onClick={() => mudarPref("silhueta")}>{prefs.silhueta ? "✦ Silhueta: on" : "✧ Silhueta: off"}</button>
            </div>
            {e?.calibrado?.foto && (
              <figure className="mt-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- data URL local, gerada no navegador */}
                <img src={e.calibrado.foto} alt="Foto de referência da postura correta" className="w-full rounded-xl border border-linha" />
                <figcaption className="mt-1.5 text-[12px] text-suave">Sua postura de referência — a nota só fica em 100 quando você está igual a ela.</figcaption>
              </figure>
            )}
            <p className="mt-3 text-[12.5px] text-suave">
              {e?.calibrado
                ? `Referência tirada às ${new Date(e.calibrado.data).toLocaleTimeString("pt-BR", { timeStyle: "short" })}${e.calibrado.quadril ? " (com quadril)" : ""}. Ela vale só para esta sessão.`
                : "A cada sessão o app tira uma foto de referência da sua postura correta antes de começar a medir."}
            </p>
          </Card>

          <Card titulo="Legenda e uso">
            <div className="mb-3 flex gap-5 text-[13.5px]">
              <span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full bg-led shadow-[0_0_10px_var(--color-led)]" /> Postura correta</span>
              <span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full bg-amb shadow-[0_0_10px_var(--color-amb)]" /> Fora de postura</span>
            </div>
            <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-suave">
              <li>Clique em <b className="text-texto">Ligar câmera</b> e permita o acesso.</li>
              <li>Enquadre cabeça e ombros (o quadril é opcional).</li>
              <li>No teste, fique de <b className="text-texto">peito erguido, cabeça erguida e coluna reta</b>. O que estiver errado aparece em amarelo; ao chegar a 100% e segurar 2 s, a foto de referência é tirada.</li>
              <li>Mais de 5 s fora de postura: aviso, bipe e <b className="text-texto">voz</b> dizendo o que ajeitar.</li>
              <li>Clique em <b className="text-texto">Abrir mini player</b> e use o computador normalmente: o quadradinho fica por cima de tudo e continua monitorando. No Chrome ele também abre sozinho ao trocar de aba.</li>
            </ol>
          </Card>
          <div className="h-1 rounded-full" style={{ background: corGeral, boxShadow: `0 0 18px ${corGeral}`, opacity: pessoa ? 1 : 0.15 }} />
        </aside>
      </main>
    </div>
  );
}

function Card({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="vidro rounded-2xl p-4">
      <h2 className="etiqueta mb-3">{titulo}</h2>
      {children}
    </div>
  );
}
