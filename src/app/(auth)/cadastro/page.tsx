import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { sessaoDaPagina } from "@/server/pagina";
import FormCadastro from "@/components/auth/FormCadastro";

export const metadata: Metadata = { title: "Criar conta" };

export default async function PaginaCadastro() {
  const { usuario } = await sessaoDaPagina();
  if (usuario) redirect("/app");
  return <FormCadastro />;
}
