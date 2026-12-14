import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { sessaoDaPagina } from "@/server/pagina";
import FormLogin from "@/components/auth/FormLogin";

export const metadata: Metadata = { title: "Entrar" };

export default async function PaginaLogin() {
  const { usuario } = await sessaoDaPagina();
  if (usuario) redirect("/app");
  return <FormLogin />;
}
