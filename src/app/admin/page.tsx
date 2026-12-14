import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { sessaoDaPagina } from "@/server/pagina";
import { ipAdminPermitido } from "@/server/config";
import { listarEventos, listarUsuarios } from "@/server/admin";
import { AtualizarPainel, BotaoSair } from "@/components/admin/Acoes";

export const metadata: Metadata = { title: "Administração" };

const ALERTAS = new Set(["admin_login_ip_bloqueado", "admin_cadastro_ip_bloqueado", "admin_cadastro_codigo_invalido", "admin_sessao_ip_bloqueado",
  "admin_rota_sem_permissao", "conta_bloqueada", "login_limite_ip", "2fa_codigo_invalido"]);
const data = (ms: number | null) => (ms ? new Date(ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "medium" }) : "–");

export default async function PaginaAdmin() {
  const { sessao, ip } = await sessaoDaPagina();
  // Defesa em profundidade: o server.mjs já barra IPs não autorizados
  if (!ipAdminPermitido(ip)) notFound();
  if (!sessao) redirect("/login");
  if (sessao.usuario.papel !== "admin") notFound();

  const usuarios = listarUsuarios();
  const eventos = listarEventos();

  return (
    <div className="min-h-[100dvh]">
      <header className="flex flex-wrap items-center gap-4 border-b border-linha px-5 py-4 md:px-8">
        <Link href="/" className="font-display text-sm font-semibold tracking-[0.2em]">POSTURA<span className="text-led neon-texto">·</span>LED</Link>
        <span className="rounded-full border border-amb/60 px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-widest text-amb">admin</span>
        <div className="ml-auto flex items-center gap-3">
          <AtualizarPainel />
          <Link href="/app" className="btn-fantasma !px-4 !py-1.5 !text-[13px]">Abrir app</Link>
          <BotaoSair />
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-12 px-5 py-10 md:px-8">
        <section className="grid gap-4 sm:grid-cols-3">
          {[
            ["Usuários", usuarios.length],
            ["Administradores", usuarios.filter(u => u.tipo === "admin").length],
            ["Alertas (últimos 200 eventos)", eventos.filter(e => ALERTAS.has(e.tipo)).length],
          ].map(([t, n]) => (
            <div key={t} className="vidro rounded-2xl p-5">
              <div className="etiqueta">{t}</div>
              <div className="mt-2 font-display text-4xl font-extrabold">{n}</div>
            </div>
          ))}
        </section>

        <Tabela titulo="Usuários" cabecalho={["#", "Nome", "E-mail", "Tipo", "2FA", "Criado em", "Último login", "Status"]}>
          {usuarios.map(u => (
            <tr key={u.id}>
              <Td>{u.id}</Td><Td>{u.nome}</Td><Td>{u.email}</Td>
              <Td><Tag alerta={false} destaque={u.tipo === "admin"}>{u.tipo}</Tag></Td>
              <Td>{u.tipo === "admin" ? (u.doisFatores ? "ativo" : "pendente") : "–"}</Td>
              <Td>{data(u.criadoEm)}</Td><Td>{data(u.ultimoLogin)}</Td>
              <Td>{u.bloqueado ? <Tag alerta>bloqueado</Tag> : "ativo"}</Td>
            </tr>
          ))}
        </Tabela>

        <Tabela titulo="Eventos de segurança (últimos 200)" cabecalho={["Quando", "Evento", "Usuário", "IP"]}>
          {eventos.map(ev => (
            <tr key={ev.id}>
              <Td>{data(ev.em)}</Td>
              <Td><Tag alerta={ALERTAS.has(ev.tipo)}>{ev.tipo}</Tag></Td>
              <Td>{ev.usuarioId ?? "–"}</Td><Td>{ev.ip}</Td>
            </tr>
          ))}
        </Tabela>
      </main>
    </div>
  );
}

function Tabela({ titulo, cabecalho, children }: { titulo: string; cabecalho: string[]; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="etiqueta mb-3">{titulo}</h2>
      <div className="overflow-x-auto rounded-2xl border border-linha">
        <table className="w-full border-collapse text-[13.5px]">
          <thead><tr>{cabecalho.map(c => <th key={c} className="whitespace-nowrap border-b border-linha bg-white/[0.02] px-4 py-2.5 text-left font-semibold text-suave">{c}</th>)}</tr></thead>
          <tbody className="[&_tr:last-child_td]:border-b-0">{children}</tbody>
        </table>
      </div>
    </section>
  );
}
const Td = ({ children }: { children: React.ReactNode }) => <td className="whitespace-nowrap border-b border-linha px-4 py-2.5">{children}</td>;
function Tag({ children, alerta, destaque }: { children: React.ReactNode; alerta?: boolean; destaque?: boolean }) {
  const cls = alerta ? "border-perigo/60 text-[#ffb3c0]" : destaque ? "border-amb/60 text-amb" : "border-linha";
  return <span className={`inline-block rounded-full border px-2 py-0.5 text-xs ${cls}`}>{children}</span>;
}
