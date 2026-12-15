// Janela flutuante ("picture-in-picture"): um quadradinho sempre por cima de tudo,
// como o mini player do YouTube, para continuar monitorando a postura enquanto a
// pessoa usa outros apps/abas.
//
//  - Chrome/Edge 116+: Document Picture-in-Picture — uma janelinha com HTML de verdade
//    (vídeo + LEDs + nota + aviso). O vídeo da janelinha fica VISÍVEL, então o navegador
//    continua entregando quadros da câmera e o requestAnimationFrame dela continua rodando
//    mesmo com a aba original escondida.
//  - Outros (Safari…): PiP de vídeo comum, alimentado por um canvas composto.
import type { Rgb } from "./config";

export type ResumoPip = {
  nota: number | null;
  bom: boolean;
  pessoa: boolean;
  cor: Rgb;
  /** Linha principal: aviso, instrução da calibração ou estado. */
  texto: string;
  /** Linha pequena de apoio. */
  detalhe: string;
};

type DocPip = { requestWindow(o?: { width?: number; height?: number }): Promise<Window>; window: Window | null };

export const suportaDocPip = () => typeof window !== "undefined" && "documentPictureInPicture" in window;
export const suportaVideoPip = () => typeof document !== "undefined" && !!document.pictureInPictureEnabled;
export const suportaPip = () => suportaDocPip() || suportaVideoPip();

const rgb = (c: Rgb, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export class JanelaFlutuante {
  /** Janela do Document PiP (null no modo vídeo). */
  win: Window | null = null;
  /** Vídeo visível dentro da janelinha: use-o para a detecção enquanto ela estiver aberta. */
  video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private nota: HTMLElement | null = null;
  private texto: HTMLElement | null = null;
  private detalhe: HTMLElement | null = null;
  private barra: HTMLElement | null = null;
  private info: HTMLElement | null = null;
  // modo vídeo
  private composto: HTMLCanvasElement | null = null;
  private videoPip: HTMLVideoElement | null = null;
  private resumo: ResumoPip | null = null;
  private fechada = false;

  private constructor(private aoFechar: () => void) {}

  /** Precisa ser chamada a partir de um clique (ou da ação automática do navegador). */
  static async abrir(stream: MediaStream, proporcao: number, aoFechar: () => void): Promise<JanelaFlutuante> {
    const j = new JanelaFlutuante(aoFechar);
    if (suportaDocPip()) await j.abrirDoc(stream, proporcao);
    else if (suportaVideoPip()) await j.abrirVideo(proporcao);
    else throw new Error("Este navegador não tem janela flutuante. Use o Chrome ou o Edge.");
    return j;
  }

  private async abrirDoc(stream: MediaStream, proporcao: number) {
    const dpip = (window as unknown as { documentPictureInPicture: DocPip }).documentPictureInPicture;
    const largura = 340;
    const win = await dpip.requestWindow({ width: largura, height: Math.round(largura / proporcao) + 64 });
    this.win = win;
    const d = win.document;
    d.title = "Postura LED";
    // Só CSSOM (element.style): a janelinha herda a CSP da página, que bloqueia <style> sem nonce.
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, css: Partial<CSSStyleDeclaration>, pai: HTMLElement) => {
      const e = d.createElement(tag);
      Object.assign(e.style, css);
      pai.append(e);
      return e;
    };
    Object.assign(d.documentElement.style, { height: "100%", background: "#05070a" });
    Object.assign(d.body.style, {
      margin: "0", height: "100%", display: "flex", flexDirection: "column", overflow: "hidden",
      background: "#05070a", color: "#e8eef5", font: '13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif',
    });
    const palco = el("div", { position: "relative", flex: "1", minHeight: "0", background: "#000" }, d.body);
    const cheio: Partial<CSSStyleDeclaration> = { position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "contain", transform: "scaleX(-1)" };
    const video = el("video", { ...cheio, filter: "brightness(.38) saturate(.55) contrast(1.05)" }, palco);
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    this.video = video;
    this.canvas = el("canvas", cheio, palco);
    this.barra = el("div", { height: "3px", background: "#1b2430", transition: "background .3s" }, d.body);
    this.info = el("div", { display: "flex", alignItems: "center", gap: "10px", padding: "8px 10px", transition: "background .3s" }, d.body);
    this.nota = el("div", { font: "800 26px/1 system-ui,sans-serif", minWidth: "58px", textAlign: "center", color: "#3a4555" }, this.info);
    this.nota.textContent = "–";
    const txt = el("div", { flex: "1", minWidth: "0" }, this.info);
    const linha: Partial<CSSStyleDeclaration> = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
    this.texto = el("div", { ...linha, fontWeight: "700" }, txt);
    this.detalhe = el("div", { ...linha, color: "#8a96a8", fontSize: "11.5px" }, txt);
    this.video!.srcObject = stream;
    await this.video!.play().catch(() => {});
    win.addEventListener("pagehide", () => this.encerrar(), { once: true });
  }

  private async abrirVideo(proporcao: number) {
    const w = 480, h = Math.round(w / proporcao) + 70;
    this.composto = Object.assign(document.createElement("canvas"), { width: w, height: h });
    this.desenharComposto(null, null);
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.srcObject = this.composto.captureStream(15);
    this.videoPip = v;
    await v.play();
    await v.requestPictureInPicture();
    v.addEventListener("leavepictureinpicture", () => this.encerrar(), { once: true });
  }

  /** requestAnimationFrame da janelinha (continua rodando com a aba escondida). */
  quadro(cb: () => void): boolean {
    if (!this.win || this.fechada) return false;
    this.win.requestAnimationFrame(() => cb());
    return true;
  }

  /** Copia o desenho dos LEDs e atualiza nota/aviso. Chamado a cada quadro. */
  atualizar(leds: HTMLCanvasElement, videoOrig: HTMLVideoElement, r: ResumoPip) {
    if (this.fechada) return;
    this.resumo = r;
    if (this.win && this.canvas) {
      if (this.canvas.width !== leds.width || this.canvas.height !== leds.height) {
        this.canvas.width = leds.width;
        this.canvas.height = leds.height;
      }
      const g = this.canvas.getContext("2d")!;
      g.clearRect(0, 0, this.canvas.width, this.canvas.height);
      g.drawImage(leds, 0, 0);
      const cor = rgb(r.cor);
      this.nota!.textContent = r.nota === null ? "–" : `${r.nota}`;
      this.nota!.style.color = r.nota === null ? "#3a4555" : cor;
      this.nota!.style.textShadow = r.nota === null ? "none" : `0 0 10px ${cor}`;
      this.texto!.textContent = r.texto;
      this.texto!.style.color = r.pessoa && !r.bom ? "#ffd21f" : "#e8eef5";
      this.detalhe!.textContent = r.detalhe;
      this.barra!.style.background = r.pessoa ? cor : "#1b2430";
      this.barra!.style.boxShadow = r.pessoa ? `0 0 10px ${cor}` : "none";
      // aviso piscando (sem @keyframes, por causa da CSP)
      const piscar = r.pessoa && !r.bom && Math.floor(performance.now() / 600) % 2 === 0;
      this.info!.style.background = piscar ? "rgba(255,210,31,.16)" : "transparent";
    } else if (this.composto) {
      this.desenharComposto(videoOrig, leds);
    }
  }

  private desenharComposto(video: HTMLVideoElement | null, leds: HTMLCanvasElement | null) {
    const c = this.composto!, g = c.getContext("2d")!, W = c.width, H = c.height, hv = H - 70;
    g.fillStyle = "#05070a";
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate(W, 0); g.scale(-1, 1);
    if (video && video.readyState >= 2) { g.filter = "brightness(.38) saturate(.55)"; g.drawImage(video, 0, 0, W, hv); g.filter = "none"; }
    if (leds) g.drawImage(leds, 0, 0, W, hv);
    g.restore();
    const r = this.resumo;
    const cor = r ? rgb(r.cor) : "#3a4555";
    g.fillStyle = r?.pessoa ? cor : "#1b2430";
    g.fillRect(0, hv, W, 4);
    g.fillStyle = r?.pessoa && !r.bom ? "rgba(255,210,31,.12)" : "#05070a";
    g.fillRect(0, hv + 4, W, 66);
    g.fillStyle = r?.nota != null ? cor : "#3a4555";
    g.font = "800 34px system-ui, sans-serif";
    g.textBaseline = "middle";
    g.fillText(r?.nota != null ? `${r.nota}` : "–", 14, hv + 37);
    g.fillStyle = r?.pessoa && !r.bom ? "#ffd21f" : "#e8eef5";
    g.font = "700 16px system-ui, sans-serif";
    g.fillText(r?.texto ?? "Postura LED", 84, hv + 26, W - 96);
    g.fillStyle = "#8a96a8";
    g.font = "13px system-ui, sans-serif";
    g.fillText(r?.detalhe ?? "", 84, hv + 49, W - 96);
  }

  fechar() {
    if (this.win) this.win.close();
    else if (this.videoPip && document.pictureInPictureElement === this.videoPip) document.exitPictureInPicture().catch(() => {});
    this.encerrar();
  }

  private encerrar() {
    if (this.fechada) return;
    this.fechada = true;
    if (this.video) this.video.srcObject = null;
    this.videoPip?.pause();
    this.videoPip = null;
    this.win = null;
    this.aoFechar();
  }
}
