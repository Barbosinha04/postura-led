"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Cartao, Erro, Etapa2fa, postar, type Dados2fa } from "./comum";

/** Estimativa simples de força (só para orientar; quem decide é o servidor). */
function forca(s: string) {
  let p = 0;
  if (s.length >= 10) p++;
  if (s.length >= 14) p++;
  if (s.length >= 20) p++;
  if (/[a-z]/.test(s) && /[A-Z]/.test(s)) p++;
  if (/\d/.test(s) && /[^\w]/.test(s)) p++;
  return Math.min(p, 4);
}
const ROTULOS = ["muito fraca", "fraca", "ok", "boa", "excelente"];

export default function FormCadastro() {
  const router = useRouter();
  const entrar = () => { router.replace("/app"); router.refresh(); };
  const [tipo, setTipo] = useState<"normal" | "admin">("normal");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [dois, setDois] = useState<Dados2fa | null>(null);
  const nivel = useMemo(() => forca(senha), [senha]);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const dados = {
      nome: String(f.get("nome") || "").trim(),
      email: String(f.get("email") || "").trim(),
      senha,
      tipo,
      ...(tipo === "admin" ? { codigoAdmin: String(f.get("codigoAdmin") || "").trim() } : {}),
    };
    if (dados.nome.length < 2) return setErro("Informe seu nome.");
    if (!dados.email.includes("@")) return setErro("Informe um e-mail válido.");
    if (senha.length < 10) return setErro("A senha precisa ter pelo menos 10 caracteres.");
    if (senha !== String(f.get("confirmar") || "")) return setErro("As senhas não conferem.");
    if (tipo === "admin" && !dados.codigoAdmin) return setErro("Informe o código de administrador.");
    setErro(""); setEnviando(true);
    try {
      const r = await postar<{ ok?: boolean; precisa2fa?: boolean } & Dados2fa>("/api/auth/cadastro", dados);
      if (r.precisa2fa) { setDois(r); setEnviando(false); return; }
      entrar();
    } catch (e) { setErro((e as Error).message); setEnviando(false); }
  }

  if (dois) {
    return (
      <Cartao titulo="Ative a verificação em 2 etapas" subtitulo="Último passo: contas de administrador sempre usam um app autenticador.">
        <Etapa2fa dados={dois} aoConcluir={entrar} />
      </Cartao>
    );
  }

  return (
    <Cartao titulo="Criar conta" subtitulo="Leva 20 segundos. Depois é só ligar a câmera.">
      <form onSubmit={enviar} noValidate className="flex flex-col gap-5">
        <label className="rotulo">Nome
          <input className="campo" name="nome" autoComplete="name" required minLength={2} maxLength={80} />
        </label>
        <label className="rotulo">E-mail
          <input className="campo" type="email" name="email" autoComplete="email" required maxLength={254} />
        </label>
        <label className="rotulo">Senha
          <input className="campo" type="password" name="senha" autoComplete="new-password" required minLength={10} maxLength={128}
            value={senha} onChange={e => setSenha(e.target.value)} aria-describedby="forca" />
          <span id="forca" className="flex items-center gap-3">
            <span className="flex flex-1 gap-1">
              {[0, 1, 2, 3].map(i => (
                <span key={i} className="h-1 flex-1 rounded-full transition-colors duration-300"
                  style={{ background: senha && i < nivel ? (nivel >= 3 ? "var(--color-led)" : "var(--color-amb)") : "rgba(255,255,255,.08)" }} />
              ))}
            </span>
            <span className="w-20 text-right text-[11px]">{senha ? ROTULOS[nivel] : "mín. 10"}</span>
          </span>
        </label>
        <label className="rotulo">Confirmar senha
          <input className="campo" type="password" name="confirmar" autoComplete="new-password" required maxLength={128} />
        </label>

        <fieldset className="grid grid-cols-2 gap-2 rounded-2xl border border-linha p-1.5">
          <legend className="sr-only">Tipo de conta</legend>
          {(["normal", "admin"] as const).map(t => (
            <label key={t} className={`relative cursor-pointer rounded-xl px-4 py-2.5 text-center text-sm font-semibold transition ${tipo === t ? "text-fundo" : "text-suave hover:text-texto"}`}>
              <input type="radio" name="tipo" value={t} checked={tipo === t} onChange={() => setTipo(t)} className="sr-only" />
              {tipo === t && <motion.span layoutId="tipo" className={`absolute inset-0 rounded-xl ${t === "admin" ? "bg-amb" : "bg-led"}`} transition={{ type: "spring", bounce: 0.2, duration: 0.5 }} />}
              <span className="relative">{t === "normal" ? "Normal" : "Administrador"}</span>
            </label>
          ))}
        </fieldset>

        <AnimatePresence initial={false}>
          {tipo === "admin" && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <label className="rotulo">Código de administrador
                <input className="campo font-mono" name="codigoAdmin" autoComplete="off" spellCheck={false} maxLength={100} />
              </label>
              <p className="mt-2 text-xs leading-relaxed text-suave">
                Mostrado no terminal ao rodar <code className="text-texto">npm run setup</code>. Contas admin só funcionam no notebook autorizado e exigem app autenticador (2FA).
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        <Erro texto={erro} />
        <button className="btn-led w-full" disabled={enviando}>{enviando ? "Criando…" : "Criar conta"}</button>
      </form>
      <p className="mt-7 text-center text-sm text-suave">Já tem conta? <Link href="/login" className="text-led hover:underline">Entrar</Link></p>
    </Cartao>
  );
}
