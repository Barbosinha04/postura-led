"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";

/** Recarrega os dados do painel (renderizados no servidor) a cada 15 s e sob demanda. */
export function AtualizarPainel() {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  useEffect(() => {
    const t = setInterval(() => iniciar(() => router.refresh()), 15_000);
    return () => clearInterval(t);
  }, [router]);
  return (
    <button className="btn-fantasma !px-4 !py-1.5 !text-[13px]" onClick={() => iniciar(() => router.refresh())} disabled={pendente}>
      {pendente ? "Atualizando…" : "Atualizar"}
    </button>
  );
}

export function BotaoSair() {
  const router = useRouter();
  return (
    <button className="btn-fantasma !px-4 !py-1.5 !text-[13px]"
      onClick={async () => {
        await fetch("/api/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", credentials: "same-origin" }).catch(() => {});
        router.replace("/login");
        router.refresh();
      }}>
      Sair
    </button>
  );
}
