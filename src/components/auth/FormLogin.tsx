"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Cartao, Erro, Etapa2fa, postar, type Dados2fa } from "./comum";

export default function FormLogin() {
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [dois, setDois] = useState<Dados2fa | null>(null);

  const router = useRouter();
  const entrar = () => { router.replace("/app"); router.refresh(); };

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") || "").trim(), senha = String(f.get("senha") || "");
    if (!email || !senha) { setErro("Preencha e-mail e senha."); return; }
    setErro(""); setEnviando(true);
    try {
      const r = await postar<{ ok?: boolean; precisa2fa?: boolean } & Dados2fa>("/api/auth/login", { email, senha });
      if (r.precisa2fa) { setDois(r); setEnviando(false); return; }
      entrar();
    } catch (e) { setErro((e as Error).message); setEnviando(false); }
  }

  if (dois) {
    return (
      <Cartao titulo={dois.segredo ? "Ative a verificação em 2 etapas" : "Verificação em 2 etapas"}
        subtitulo={dois.segredo ? "Contas de administrador precisam de um app autenticador." : "Digite o código do seu app autenticador."}>
        <Etapa2fa dados={dois} aoConcluir={entrar} />
      </Cartao>
    );
  }

  return (
    <Cartao titulo="Entrar" subtitulo="Bem-vindo de volta. Sua coluna sentiu sua falta.">
      <form onSubmit={enviar} noValidate className="flex flex-col gap-5">
        <label className="rotulo">E-mail
          <input className="campo" type="email" name="email" autoComplete="email" required maxLength={254} />
        </label>
        <label className="rotulo">Senha
          <input className="campo" type="password" name="senha" autoComplete="current-password" required maxLength={128} />
        </label>
        <Erro texto={erro} />
        <button className="btn-led w-full" disabled={enviando}>{enviando ? "Entrando…" : "Entrar"}</button>
      </form>
      <p className="mt-7 text-center text-sm text-suave">Não tem conta? <Link href="/cadastro" className="text-led hover:underline">Criar conta</Link></p>
    </Cartao>
  );
}
