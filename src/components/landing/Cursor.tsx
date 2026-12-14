"use client";

import { useEffect, useRef } from "react";

/** Cursor customizado: ponto + anel com atraso, que cresce sobre links/botões. Só em mouse. */
export function Cursor({ curvado }: { curvado: boolean }) {
  const ponto = useRef<HTMLDivElement>(null);
  const anel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    document.documentElement.classList.add("cursor-custom");
    const alvo = { x: -100, y: -100 }, atual = { x: -100, y: -100 };
    let escala = 1, escalaAlvo = 1, raf = 0;
    const mover = (e: PointerEvent) => {
      alvo.x = e.clientX; alvo.y = e.clientY;
      const el = e.target as Element | null;
      escalaAlvo = el?.closest("a,button,input,label,select") ? 2.2 : 1;
    };
    const loop = () => {
      atual.x += (alvo.x - atual.x) * 0.16;
      atual.y += (alvo.y - atual.y) * 0.16;
      escala += (escalaAlvo - escala) * 0.18;
      if (ponto.current) ponto.current.style.transform = `translate3d(${alvo.x}px,${alvo.y}px,0) translate(-50%,-50%)`;
      if (anel.current) anel.current.style.transform = `translate3d(${atual.x}px,${atual.y}px,0) translate(-50%,-50%) scale(${escala})`;
      raf = requestAnimationFrame(loop);
    };
    window.addEventListener("pointermove", mover, { passive: true });
    raf = requestAnimationFrame(loop);
    return () => {
      window.removeEventListener("pointermove", mover);
      cancelAnimationFrame(raf);
      document.documentElement.classList.remove("cursor-custom");
    };
  }, []);

  const cor = curvado ? "var(--color-amb)" : "var(--color-led)";
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[70] hidden [@media(pointer:fine)]:block">
      <div ref={ponto} className="absolute left-0 top-0 h-1.5 w-1.5 rounded-full transition-colors duration-500" style={{ background: cor, boxShadow: `0 0 10px ${cor}` }} />
      <div ref={anel} className="absolute left-0 top-0 h-9 w-9 rounded-full border transition-colors duration-500" style={{ borderColor: cor, opacity: 0.55 }} />
    </div>
  );
}
