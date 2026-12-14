import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { sessaoDaPagina } from "@/server/pagina";
import PosturaApp from "@/components/app/PosturaApp";

export const metadata: Metadata = { title: "App" };

export default async function PaginaApp() {
  const { usuario } = await sessaoDaPagina();
  if (!usuario) redirect("/login");
  return <PosturaApp usuario={usuario} />;
}
