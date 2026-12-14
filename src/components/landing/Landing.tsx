"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { motion, useScroll, useTransform, useReducedMotion } from "motion/react";
import Lenis from "lenis";
import type { Compartilhado } from "./CenaLed";
import { Cursor } from "./Cursor";

const CenaLed = dynamic(() => import("./CenaLed"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,#0f2a1f,transparent_60%)]" />,
});

type Usuario = { nome: string; tipo: "normal" | "admin" } | null;

const PASSOS = [
  { n: "01", titulo: "Ligue a câmera", texto: "Sente-se de frente para o notebook. A imagem fica só no seu navegador — nada é enviado." },
  { n: "02", titulo: "A IA lê seu corpo", texto: "Um modelo de pose roda localmente, 30 vezes por segundo, e mede coluna, pescoço, ombros e cabeça." },
  { n: "03", titulo: "Os LEDs respondem", texto: "Cada parte do corpo acende em verde quando está certa e em amarelo quando sai da postura." },
];
const CHECAGENS = [
  ["Coluna / tronco", "inclinação da linha ombros → quadril"],
  ["Pescoço", "cabeça projetada para a frente"],
  ["Ombros", "nivelamento esquerda × direita"],
  ["Cabeça reta", "ângulo da linha dos olhos"],
  ["Centralizada", "nariz alinhado ao meio dos ombros"],
  ["Distância", "aproximação da tela ao se curvar"],
];
const SEGURANCA = [
  ["Argon2id", "senhas com 64 MiB de memória por hash + pepper secreto"],
  ["AES-256-GCM", "e-mail, nome e IPs cifrados no banco"],
  ["2FA + IP", "administradores só no notebook autorizado, com app autenticador"],
  ["CSP estrita", "nonce por requisição, sem scripts de terceiros"],
];

let webglCache: boolean | null = null;
function suportaWebGL() {
  if (webglCache === null) {
    try {
      const c = document.createElement("canvas");
      webglCache = !!(c.getContext("webgl2") || c.getContext("webgl"));
    } catch { webglCache = false; }
  }
  return webglCache;
}
const semAssinatura = () => () => {};

export default function Landing({ usuario }: { usuario: Usuario }) {
  const comp = useRef<Compartilhado>({ mouse: { x: 0, y: 0, ativo: false }, curvatura: 0 });
  const [curvado, setCurvado] = useState(false);
  const [heroVisivel, setHeroVisivel] = useState(true);
  const webgl = useSyncExternalStore(semAssinatura, suportaWebGL, () => null);
  const hero = useRef<HTMLElement>(null);
  const medidor = useRef<HTMLDivElement>(null);
  const reduzir = useReducedMotion();

  const { scrollYProgress } = useScroll({ target: hero, offset: ["start start", "end start"] });
  const yTitulo = useTransform(scrollYProgress, [0, 1], ["0%", "38%"]);
  const opTitulo = useTransform(scrollYProgress, [0, 0.8], [1, 0]);

  // mouse global → cena 3D
  useEffect(() => {
    const estado = comp.current;
    estado.aoMudarEstado = (c) => setCurvado(c);
    const mover = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      estado.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
      estado.mouse.y = -((e.clientY / window.innerHeight) * 2 - 1);
      estado.mouse.ativo = true;
    };
    window.addEventListener("pointermove", mover, { passive: true });
    let raf = 0;
    const tick = () => {
      if (medidor.current) medidor.current.style.transform = `scaleX(${Math.max(0.04, 1 - estado.curvatura)})`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { window.removeEventListener("pointermove", mover); cancelAnimationFrame(raf); };
  }, [comp]);

  // só renderiza o 3D enquanto o hero está visível
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setHeroVisivel(e.isIntersecting), { threshold: 0.01 });
    if (hero.current) io.observe(hero.current);
    return () => io.disconnect();
  }, []);

  // rolagem suave
  useEffect(() => {
    if (reduzir) return;
    const lenis = new Lenis({ lerp: 0.09, smoothWheel: true });
    let raf = 0;
    const loop = (t: number) => { lenis.raf(t); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); lenis.destroy(); };
  }, [reduzir]);

  const cor = curvado ? "var(--color-amb)" : "var(--color-led)";

  return (
    <main className="relative">
      <Cursor curvado={curvado} />

      {/* ---------------- HERO ---------------- */}
      <section ref={hero} className="relative h-[100svh] min-h-[640px] overflow-hidden">
        <div className="absolute inset-0">
          {webgl === false ? (
            <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(circle_at_50%_45%,#0f2a1f,transparent_60%)] text-suave text-sm">
              Seu navegador não suporta WebGL — a animação 3D foi desativada.
            </div>
          ) : webgl ? (
            <CenaLed estado={comp} ativa={heroVisivel} />
          ) : null}
        </div>
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(5,7,10,.55)_0%,transparent_22%,transparent_60%,rgba(5,7,10,.95)_100%)]" />

        <Navegacao usuario={usuario} />

        {/* status ao vivo da figura */}
        <motion.div
          initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9, duration: 0.8 }}
          className="vidro absolute right-5 top-24 z-10 w-60 rounded-2xl p-4 md:right-10 md:top-28"
        >
          <div className="etiqueta mb-3">Leitura ao vivo</div>
          <div className="flex items-center gap-2.5 font-display text-[13px] font-semibold tracking-wide" style={{ color: cor }}>
            <span className="h-2.5 w-2.5 rounded-full transition-colors duration-500" style={{ background: cor, boxShadow: `0 0 12px ${cor}` }} />
            {curvado ? "FORA DE POSTURA" : "POSTURA CORRETA"}
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div ref={medidor} className="h-full origin-left rounded-full transition-colors duration-500" style={{ background: cor, boxShadow: `0 0 10px ${cor}` }} />
          </div>
          <p className="mt-3 text-xs leading-relaxed text-suave">
            <span className="hidden [@media(pointer:fine)]:inline">Desça o cursor e veja a coluna curvar.</span>
            <span className="[@media(pointer:fine)]:hidden">A figura demonstra a postura sozinha.</span>
          </p>
        </motion.div>

        {/* título gigante */}
        <motion.div style={reduzir ? undefined : { y: yTitulo, opacity: opTitulo }} className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-5 pb-10 md:px-10 md:pb-14">
          <div className="etiqueta mb-4 flex items-center gap-3">
            <span className="h-px w-10 bg-suave/50" /> Correção de postura em tempo real
          </div>
          <h1 className="font-display font-black uppercase leading-[0.86] tracking-[-0.03em] text-[clamp(3.4rem,13.5vw,13rem)]">
            <LinhaAnimada texto="Sente" atraso={0.15} />
            <LinhaAnimada texto="Direito." atraso={0.3} contorno />
          </h1>
          <div className="pointer-events-auto mt-8 flex flex-wrap items-center gap-3">
            <Link href={usuario ? "/app" : "/cadastro"} className="btn-led">{usuario ? "Abrir o app" : "Começar agora"} <Seta /></Link>
            {!usuario && <Link href="/login" className="btn-fantasma">Já tenho conta</Link>}
            <span className="etiqueta ml-2 hidden md:inline">100% no navegador · sem upload de vídeo</span>
          </div>
        </motion.div>
      </section>

      {/* ---------------- FAIXA ---------------- */}
      <div className="relative z-10 overflow-hidden border-y border-linha bg-fundo py-5">
        <div className="marquee flex w-max gap-10 whitespace-nowrap font-display text-2xl font-extrabold uppercase md:text-4xl">
          {Array.from({ length: 2 }).map((_, k) => (
            <div key={k} className="flex gap-10" aria-hidden={k === 1}>
              {["Postura correta", "Fora de postura", "Coluna", "Pescoço", "Ombros", "Cabeça"].map((p, i) => (
                <span key={p} className="flex items-center gap-10">
                  <span className={i % 2 ? "contorno-texto" : i === 1 ? "text-amb" : "text-texto"}>{p}</span>
                  <span className="h-3 w-3 rounded-full" style={{ background: i % 3 === 1 ? "var(--color-amb)" : "var(--color-led)", boxShadow: "0 0 14px currentColor" }} />
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* ---------------- COMO FUNCIONA ---------------- */}
      <section className="relative z-10 mx-auto max-w-7xl px-5 py-28 md:px-10 md:py-40">
        <Titulo etiqueta="Como funciona" texto="Uma fita de LED que vê o seu corpo." />
        <div className="mt-16 grid gap-5 md:grid-cols-3">
          {PASSOS.map((p, i) => (
            <motion.article key={p.n} initial={{ opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-80px" }}
              transition={{ duration: 0.8, delay: i * 0.12, ease: [0.22, 1, 0.36, 1] }}
              className="vidro group relative overflow-hidden rounded-3xl p-7 md:p-9">
              <div className="font-display text-6xl font-black text-transparent [-webkit-text-stroke:1px_var(--color-linha)] transition duration-500 group-hover:[-webkit-text-stroke:1px_var(--color-led)]">{p.n}</div>
              <h3 className="mt-8 font-display text-xl font-semibold">{p.titulo}</h3>
              <p className="mt-3 leading-relaxed text-suave">{p.texto}</p>
              <div className="absolute inset-x-0 bottom-0 h-px origin-left scale-x-0 bg-led shadow-[0_0_14px_var(--color-led)] transition duration-700 ease-suave group-hover:scale-x-100" />
            </motion.article>
          ))}
        </div>
      </section>

      {/* ---------------- VERIFICAÇÕES ---------------- */}
      <section className="relative z-10 border-t border-linha">
        <div className="mx-auto grid max-w-7xl gap-14 px-5 py-28 md:grid-cols-[1fr_1.2fr] md:px-10 md:py-40">
          <div className="md:sticky md:top-28 md:self-start">
            <Titulo etiqueta="Seis verificações" texto="Cada parte acende em verde ou amarelo." />
            <p className="mt-6 max-w-md leading-relaxed text-suave">Calibre uma vez sentado do jeito certo. A partir daí, tudo é comparado com a <em>sua</em> postura ideal — e se você ficar mais de 5 segundos fora, um aviso discreto aparece.</p>
          </div>
          <ul className="divide-y divide-linha border-y border-linha">
            {CHECAGENS.map(([nome, desc], i) => (
              <motion.li key={nome} initial={{ opacity: 0, x: 30 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true, margin: "-60px" }}
                transition={{ duration: 0.7, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}
                className="group flex items-center gap-5 py-6">
                <span className="font-mono text-xs text-suave">0{i + 1}</span>
                <span className="h-3 w-3 shrink-0 rounded-full bg-led shadow-[0_0_12px_var(--color-led)] transition duration-500 group-hover:bg-amb group-hover:shadow-[0_0_12px_var(--color-amb)]" />
                <span className="flex-1 font-display text-lg font-semibold md:text-2xl">{nome}</span>
                <span className="hidden text-right text-sm text-suave sm:block">{desc}</span>
              </motion.li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---------------- PRIVACIDADE ---------------- */}
      <section className="relative z-10 overflow-hidden border-t border-linha">
        <div className="mx-auto max-w-7xl px-5 py-28 md:px-10 md:py-40">
          <motion.p initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
            className="max-w-5xl font-display text-[clamp(2rem,5.4vw,4.8rem)] font-extrabold leading-[1.02] tracking-tight">
            Nenhuma imagem <span className="text-led neon-texto">sai do seu computador.</span>
          </motion.p>
          <div className="mt-16 grid gap-px overflow-hidden rounded-3xl border border-linha bg-linha sm:grid-cols-2 lg:grid-cols-4">
            {SEGURANCA.map(([t, d]) => (
              <div key={t} className="bg-fundo p-7">
                <div className="font-mono text-sm text-led">{t}</div>
                <p className="mt-3 text-sm leading-relaxed text-suave">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------- CTA ---------------- */}
      <section className="relative z-10 border-t border-linha">
        <div className="mx-auto flex max-w-7xl flex-col items-start gap-10 px-5 py-28 md:flex-row md:items-end md:justify-between md:px-10">
          <h2 className="font-display text-[clamp(2.6rem,8vw,7rem)] font-black uppercase leading-[0.9] tracking-tight">
            Sua coluna<br /><span className="contorno-texto">em neon.</span>
          </h2>
          <Link href={usuario ? "/app" : "/cadastro"} className="btn-led text-base">{usuario ? "Abrir o app" : "Criar conta grátis"} <Seta /></Link>
        </div>
        <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 border-t border-linha px-5 py-8 text-xs text-suave md:px-10">
          <span className="font-display font-semibold tracking-wider text-texto">POSTURA<span className="text-led">·</span>LED</span>
          <span>Feito para rodar no seu notebook. Sem rastreadores, sem anúncios.</span>
        </footer>
      </section>
    </main>
  );
}

function Navegacao({ usuario }: { usuario: Usuario }) {
  return (
    <motion.nav initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8 }}
      className="absolute inset-x-0 top-0 z-20 flex items-center justify-between px-5 py-5 md:px-10 md:py-7">
      <Link href="/" className="font-display text-sm font-semibold tracking-[0.2em]">
        POSTURA<span className="text-led neon-texto">·</span>LED
      </Link>
      <div className="flex items-center gap-2">
        {usuario ? (
          <>
            <span className="mr-2 hidden text-sm text-suave sm:inline">Olá, {usuario.nome.split(" ")[0]}</span>
            {usuario.tipo === "admin" && <Link href="/admin" className="btn-fantasma !py-2 !px-4">Admin</Link>}
            <Link href="/app" className="btn-led !py-2 !px-4">Abrir app</Link>
          </>
        ) : (
          <>
            <Link href="/login" className="btn-fantasma !py-2 !px-4">Entrar</Link>
            <Link href="/cadastro" className="btn-led !py-2 !px-4">Criar conta</Link>
          </>
        )}
      </div>
    </motion.nav>
  );
}

function LinhaAnimada({ texto, atraso, contorno }: { texto: string; atraso: number; contorno?: boolean }) {
  return (
    <span className="block overflow-hidden pb-[0.04em]">
      <motion.span className={`block ${contorno ? "contorno-texto" : ""}`}
        initial={{ y: "105%" }} animate={{ y: 0 }} transition={{ duration: 1.1, delay: atraso, ease: [0.22, 1, 0.36, 1] }}>
        {texto}
      </motion.span>
    </span>
  );
}

function Titulo({ etiqueta, texto }: { etiqueta: string; texto: string }) {
  return (
    <div>
      <div className="etiqueta mb-5 flex items-center gap-3"><span className="h-2 w-2 rounded-full bg-led shadow-[0_0_10px_var(--color-led)]" />{etiqueta}</div>
      <motion.h2 initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-80px" }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        className="max-w-3xl font-display text-[clamp(2rem,4.6vw,3.8rem)] font-extrabold leading-[1.02] tracking-tight">
        {texto}
      </motion.h2>
    </div>
  );
}

function Seta() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden><path d="M3 8h10m0 0L8.5 3.5M13 8l-4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
