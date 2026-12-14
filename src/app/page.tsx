import Landing from "@/components/landing/Landing";
import { sessaoDaPagina } from "@/server/pagina";

export default async function Inicio() {
  const { usuario } = await sessaoDaPagina();
  return <Landing usuario={usuario} />;
}
