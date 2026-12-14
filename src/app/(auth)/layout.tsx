import Link from "next/link";

export default function LayoutAuth({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative grid min-h-[100dvh] place-items-center overflow-hidden px-5 py-16">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(900px_500px_at_15%_-10%,#0f2a1f,transparent_60%),radial-gradient(700px_420px_at_110%_10%,#2a230a,transparent_55%)]" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-[linear-gradient(transparent,#05070a),repeating-linear-gradient(90deg,rgba(34,255,136,.07)_0_1px,transparent_1px_64px),repeating-linear-gradient(0deg,rgba(34,255,136,.07)_0_1px,transparent_1px_64px)] [mask-image:linear-gradient(transparent,black)]" />
      <div className="relative w-full max-w-md">
        <Link href="/" className="mb-8 inline-block font-display text-sm font-semibold tracking-[0.2em]">
          POSTURA<span className="text-led neon-texto">·</span>LED
        </Link>
        {children}
      </div>
    </main>
  );
}
