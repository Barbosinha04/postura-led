import Link from "next/link";

export default function NaoEncontrado() {
  return (
    <main className="grid min-h-[100dvh] place-items-center px-5 text-center">
      <div>
        <div className="font-display text-[clamp(5rem,20vw,12rem)] font-black leading-none contorno-texto">404</div>
        <p className="mt-4 text-suave">Esta página não existe.</p>
        <Link href="/" className="btn-fantasma mt-8">Voltar ao início</Link>
      </div>
    </main>
  );
}
