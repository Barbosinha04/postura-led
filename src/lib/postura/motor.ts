// Motor de postura: câmera → MediaPipe PoseLandmarker → métricas → "fitas de LED" no canvas.
// Roda 100% no navegador. A interface React recebe um retrato do estado ~8x por segundo.
import "../silenciar-avisos";
import type { PoseLandmarker, PoseLandmarkerResult } from "@mediapipe/tasks-vision";
import {
  ALERTA_APOS_MS, AMARELO, BIPE_INTERVALO_MS, CHECAGEM, CHECAGEM_MIN_MS, DICAS, FRAMES_CALIBRACAO, LIMIAR_FORA, LIMITES,
  INSTABILIDADE_MAX, METRICAS, MODELO_URL, PESO_PIOR, SEGURAR_MS, TICK_OCULTO_MS, VOZ_INTERVALO_MS, PESOS, SEM_PESSOA_MS, STORAGE_CALIB_ANTIGA, STORAGE_PREFS, SUAVIZACAO_PONTOS, SUAVIZACAO_SEVER, VERDE,
  VIS_MIN, WASM_BASE, type Calibracao, type MetricaId, type Referencia, type Rgb,
} from "./config";
import { JanelaFlutuante, suportaPip } from "./pip";

type Ponto = { x: number; y: number; v: number };
type Medidas = Referencia & { quadrilVisivel: boolean; larguraOmbros: number };

export type EstadoPostura = {
  modelo: "carregando" | "pronto" | "erro";
  delegate: "GPU" | "CPU" | null;
  camera: "desligada" | "ligando" | "ligada";
  pessoa: boolean;
  nota: number | null;
  bom: boolean;
  sev: Record<MetricaId, number>;
  valores: Partial<Record<MetricaId, string>>;
  sessaoPct: number | null;
  tempoMs: number;
  fps: number;
  erro: string | null;
  alerta: string | null;
  calibracao: {
    fase: FaseCalib; numero: string; texto: string; progresso: number;
    /** O que está certo/errado na checagem antes da foto. */
    itens: ItemChecagem[];
  } | null;
  calibrado: Calibracao | null;
  prefs: Prefs;
  proporcao: number;
  /** Janela flutuante (mini player) aberta. */
  pip: boolean;
  suportaPip: boolean;
  /** Aba escondida: o monitoramento continua em segundo plano. */
  oculta: boolean;
};

export type Prefs = { som: boolean; silhueta: boolean; voz: boolean };
export type FaseCalib = "checagem" | "coleta" | "ok" | "erro";
export type ItemChecagem = { id: MetricaId; nome: string; ok: boolean; dica: string; valor: string };
type Melhor = { peito: number; pescoco: number; projecao: number };
type Calibrando = {
  fase: FaseCalib; inicio: number; amostras: Medidas[]; motivo?: string;
  okDesde: number | null; nota: number; itens: ItemChecagem[];
  lento: Melhor | null; melhor: Melhor | null;
};
const novaChecagem = (): Calibrando => ({
  fase: "checagem", inicio: performance.now(), amostras: [], okDesde: null, nota: 0, itens: [], lento: null, melhor: null,
});

// ---------- utilidades ----------
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const deg = (r: number) => (r * 180) / Math.PI;
const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const severidade = (d: number, l: { tol: number; max: number }) => clamp((d - l.tol) / (l.max - l.tol), 0, 1);
export const corSev = (s: number): Rgb => VERDE.map((c, i) => Math.round(lerp(c, AMARELO[i], clamp(s, 0, 1)))) as Rgb;
const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;


export class MotorPostura {
  private ctx: CanvasRenderingContext2D;
  private maskCanvas = document.createElement("canvas");
  private maskCtx = this.maskCanvas.getContext("2d")!;
  private glowCanvas = document.createElement("canvas");
  private glowCtx = this.glowCanvas.getContext("2d")!;
  private maskImg: ImageData | null = null;

  private landmarker: PoseLandmarker | null = null;
  private visao: typeof import("@mediapipe/tasks-vision") | null = null;
  private stream: MediaStream | null = null;
  private rodando = false;
  private raf = 0;
  private ultimoTempoVideo = -1;
  private ultimoTs = 0;
  private errosDeteccao = 0;

  private pontos: Ponto[] | null = null;
  private ultimaDeteccao = 0;
  private maskInfo: { data: Float32Array; w: number; h: number } | null = null;
  private sev = Object.fromEntries(METRICAS.map(m => [m.id, 0])) as Record<MetricaId, number>;
  private valores: Partial<Record<MetricaId, string>> = {};
  private nota: number | null = null;
  private bom = true;
  private pessoa = false;
  private foraDesde: number | null = null;
  private ultimoBipe = 0;
  private tempoBom = 0;
  private tempoTotal = 0;
  private ultimoFrame = performance.now();
  private fpsFrames = 0;
  private fpsT0 = performance.now();
  private fps = 0;
  private ultimoEmitido = 0;
  private alerta: string | null = null;
  private erro: string | null = null;
  private modelo: EstadoPostura["modelo"] = "carregando";
  private delegate: EstadoPostura["delegate"] = null;
  private camera: EstadoPostura["camera"] = "desligada";
  /** Calibração da sessão atual: refeita (com foto de referência) toda vez que a câmera liga. */
  private calibracao: Calibracao | null = null;
  private calibrando: Calibrando | null = null;
  private autoCalibrar = false;
  /** Profundidade suavizada (m) da orelha à frente dos ombros, dos landmarks 3D. */
  private projecaoZ: number | null = null;
  private audio: AudioContext | null = null;
  private modeloPromise: Promise<void> | null = null;
  prefs: Prefs = { som: true, silhueta: true, voz: true };
  // ---- segundo plano ----
  private pip: JanelaFlutuante | null = null;
  private abrindoPip = false;
  /** Cada troca de "relógio" (rAF da aba / rAF da janelinha / worker) invalida os callbacks antigos. */
  private geracao = 0;
  private ticker: Worker | null = null;
  private aoTick: (() => void) | null = null;
  private ultimaVoz = 0;
  private falouAviso = false;
  private tituloOriginal = typeof document !== "undefined" ? document.title : "";

  constructor(
    private video: HTMLVideoElement,
    private canvas: HTMLCanvasElement,
    private aoAtualizar: (e: EstadoPostura) => void,
  ) {
    this.ctx = canvas.getContext("2d")!;
    try { this.prefs = { ...this.prefs, ...JSON.parse(localStorage.getItem(STORAGE_PREFS) || "{}") }; } catch { /* padrão */ }
    try { localStorage.removeItem(STORAGE_CALIB_ANTIGA); } catch { /* sem storage */ }
    document.addEventListener("visibilitychange", this.aoMudarVisibilidade);
    // Chrome: abre a janela flutuante sozinho quando a pessoa troca de aba (sites com câmera ativa).
    try { navigator.mediaSession?.setActionHandler("enterpictureinpicture" as MediaSessionAction, () => { this.abrirPip(); }); }
    catch { /* ação não suportada neste navegador */ }
    this.carregarModelo().catch(() => {});
  }

  // ---------- estado para a UI ----------
  private emitir(forcar = false) {
    const agora = performance.now();
    if (!forcar && agora - this.ultimoEmitido < 120) return;
    this.ultimoEmitido = agora;
    let calib: EstadoPostura["calibracao"] = null;
    if (this.calibrando) {
      const c = this.calibrando;
      const itens = c.itens;
      if (c.fase === "checagem") {
        const segurando = c.okDesde !== null;
        calib = {
          fase: "checagem", numero: `${c.nota}%`, itens,
          progresso: segurando ? Math.min(1, (agora - c.okDesde!) / SEGURAR_MS) : 0,
          texto: !this.pessoa ? "Não estou vendo você — enquadre cabeça e ombros"
            : segurando ? "Perfeito! Segure assim…"
            : "Peito erguido, cabeça erguida e coluna reta. Corrija o que está em amarelo.",
        };
      } else if (c.fase === "coleta") {
        const n = c.amostras.length;
        calib = { fase: "coleta", numero: "100%", itens, texto: `Segure — tirando a foto… ${n}/${FRAMES_CALIBRACAO}`, progresso: n / FRAMES_CALIBRACAO };
      } else if (c.fase === "erro") calib = { fase: "erro", numero: "↺", itens, texto: `${c.motivo} — vamos de novo.`, progresso: 0 };
      else calib = { fase: "ok", numero: "✓", itens, texto: "Postura 100%! Foto de referência tirada.", progresso: 1 };
    }
    this.aoAtualizar({
      modelo: this.modelo, delegate: this.delegate, camera: this.camera, pessoa: this.pessoa,
      nota: this.nota, bom: this.bom, sev: { ...this.sev }, valores: { ...this.valores },
      sessaoPct: this.tempoTotal > 0 ? Math.round((100 * this.tempoBom) / this.tempoTotal) : null,
      tempoMs: this.tempoTotal, fps: this.fps, erro: this.erro, alerta: this.alerta,
      calibracao: calib, calibrado: this.calibracao, prefs: { ...this.prefs }, proporcao: this.proporcao,
      pip: !!this.pip, suportaPip: suportaPip(), oculta: document.hidden,
    });
  }

  // ---------- modelo ----------
  private async criar(delegate: "GPU" | "CPU") {
    const fileset = await this.visao!.FilesetResolver.forVisionTasks(WASM_BASE);
    return this.visao!.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODELO_URL, delegate },
      runningMode: "VIDEO",
      numPoses: 1,
      outputSegmentationMasks: true,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  }

  carregarModelo() {
    if (this.modeloPromise) return this.modeloPromise;
    this.modelo = "carregando";
    this.emitir(true);
    this.modeloPromise = (async () => {
      try { this.visao = await import("@mediapipe/tasks-vision"); }
      catch { throw new Error("Não foi possível carregar a biblioteca de detecção de pose."); }
      try { this.landmarker = await this.criar("GPU"); this.delegate = "GPU"; }
      catch (eGpu) {
        console.warn("GPU indisponível, usando CPU:", eGpu);
        try { this.landmarker = await this.criar("CPU"); this.delegate = "CPU"; }
        catch (eCpu) { console.error(eCpu); throw new Error("O modelo de pose não carregou. Recarregue a página."); }
      }
      this.modelo = "pronto";
      if (this.erro?.includes("modelo")) this.erro = null;
      this.emitir(true);
    })().catch((e: Error) => {
      this.modelo = "erro";
      this.erro = e.message;
      this.modeloPromise = null;
      this.emitir(true);
      throw e;
    });
    return this.modeloPromise;
  }

  private async fallbackCPU() {
    if (this.delegate !== "GPU" || !this.visao) return;
    try { this.landmarker?.close(); this.landmarker = await this.criar("CPU"); this.delegate = "CPU"; this.emitir(true); }
    catch { /* mantém o estado */ }
  }

  // ---------- câmera ----------
  async ligarCamera() {
    this.garantirAudio();
    if (this.rodando || this.camera === "ligando") return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      this.erro = "A câmera só funciona em localhost ou https.";
      this.emitir(true);
      return;
    }
    this.camera = "ligando";
    this.erro = null;
    this.emitir(true);
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 960 }, height: { ideal: 540 } }, audio: false,
      });
    } catch (e) {
      const msgs: Record<string, string> = {
        NotAllowedError: "Permissão da câmera negada. Libere o acesso no ícone de cadeado da barra de endereço e tente de novo.",
        SecurityError: "Permissão da câmera negada pelo navegador.",
        NotFoundError: "Nenhuma câmera encontrada neste dispositivo.",
        NotReadableError: "A câmera está em uso por outro aplicativo (Zoom, Meet, Teams…). Feche-o e tente de novo.",
        OverconstrainedError: "A câmera não suporta a resolução pedida.",
      };
      const err = e as DOMException;
      this.erro = msgs[err.name] || `Erro ao abrir a câmera: ${err.message}`;
      this.camera = "desligada";
      this.emitir(true);
      return;
    }
    this.video.srcObject = this.stream;
    await this.video.play();
    if (this.video.readyState < 2) await new Promise(r => this.video.addEventListener("loadeddata", r, { once: true }));
    const w = this.video.videoWidth, h = this.video.videoHeight;
    this.canvas.width = this.glowCanvas.width = w;
    this.canvas.height = this.glowCanvas.height = h;
    this.camera = "ligada";
    this.calibracao = null;
    this.autoCalibrar = true;
    this.stream.getVideoTracks()[0]?.addEventListener("ended", () => {
      this.rodando = false;
      this.camera = "desligada";
      this.erro = "A câmera foi desconectada.";
      this.emitir(true);
    });
    this.rodando = true;
    this.ultimoFrame = performance.now();
    this.reagendar();
    this.emitir(true);
    this.carregarModelo().catch(() => {});
  }

  get proporcao() { return this.video.videoWidth && this.video.videoHeight ? this.video.videoWidth / this.video.videoHeight : 16 / 9; }

  destruir() {
    this.rodando = false;
    this.geracao++;
    cancelAnimationFrame(this.raf);
    document.removeEventListener("visibilitychange", this.aoMudarVisibilidade);
    try { navigator.mediaSession?.setActionHandler("enterpictureinpicture" as MediaSessionAction, null); } catch { /* ok */ }
    this.pip?.fechar();
    this.ticker?.terminate();
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    document.title = this.tituloOriginal;
    this.stream?.getTracks().forEach(t => t.stop());
    this.landmarker?.close();
    this.audio?.close().catch(() => {});
  }

  // ---------- segundo plano / janela flutuante ----------
  /**
   * Escolhe o "relógio" do loop:
   *  - janela flutuante aberta → requestAnimationFrame DELA (continua com a aba escondida);
   *  - aba escondida sem janela → Web Worker (rAF da aba para quando ela some);
   *  - aba visível → requestAnimationFrame normal.
   */
  private agendar() {
    const g = this.geracao;
    const cb = () => { if (g === this.geracao) this.loop(); };
    if (this.pip?.quadro(cb)) return;
    if (document.hidden) {
      if (!this.ticker) {
        const src = "let t;onmessage=e=>{clearTimeout(t);if(e.data>0)t=setTimeout(()=>postMessage(0),e.data)}";
        this.ticker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
        this.ticker.onmessage = () => { const f = this.aoTick; this.aoTick = null; f?.(); };
      }
      this.aoTick = cb;
      this.ticker.postMessage(TICK_OCULTO_MS);
      return;
    }
    this.raf = requestAnimationFrame(cb);
  }

  private reagendar() {
    this.geracao++;
    cancelAnimationFrame(this.raf);
    this.ticker?.postMessage(0);
    if (this.rodando) this.agendar();
  }

  private aoMudarVisibilidade = () => { this.reagendar(); this.emitir(true); };

  /** Vídeo usado na detecção: o da janelinha quando ela está aberta (ele continua visível). */
  private get fonte() { return this.pip?.video ?? this.video; }

  /** Abre o mini player flutuante. Precisa vir de um clique (ou da ação automática do navegador). */
  async abrirPip() {
    if (this.pip || this.abrindoPip || !this.stream || !this.rodando) return;
    this.abrindoPip = true;
    this.garantirAudio();
    try {
      this.pip = await JanelaFlutuante.abrir(this.stream, this.proporcao, () => {
        this.pip = null;
        this.ultimoTempoVideo = -1;
        this.reagendar();
        this.emitir(true);
      });
      this.ultimoTempoVideo = -1;
      this.reagendar();
    } catch (e) {
      this.erro = (e as Error).message || "Não foi possível abrir a janela flutuante.";
      setTimeout(() => { if (this.erro?.includes("flutuante")) { this.erro = null; this.emitir(true); } }, 6000);
    } finally {
      this.abrindoPip = false;
      this.emitir(true);
    }
  }

  fecharPip() { this.pip?.fechar(); }

  /** Texto curto para a janelinha e para o título da aba. */
  private atualizarResumo() {
    const c = this.calibrando;
    const n = this.nota;
    let texto: string, detalhe: string;
    if (!this.pessoa) { texto = "Ninguém na câmera"; detalhe = "enquadre cabeça e ombros"; }
    else if (c?.fase === "checagem" || c?.fase === "coleta") {
      const errado = c.itens.find(i => !i.ok);
      texto = c.fase === "coleta" ? "Segure — tirando a foto…" : errado ? `→ ${errado.dica}` : "Perfeito! Segure assim…";
      detalhe = `teste antes da foto: ${c.nota}%`;
    } else if (!this.calibracao) { texto = "Falta a foto de referência"; detalhe = "volte à aba do Postura LED"; }
    else if (this.alerta) { texto = this.alerta.split(" — ")[1] ?? this.alerta; detalhe = this.alerta.split(" — ")[0]; }
    else if (this.bom) { texto = "Postura correta"; detalhe = `boa postura na sessão: ${this.tempoTotal ? Math.round((100 * this.tempoBom) / this.tempoTotal) : 100}%`; }
    else { texto = "Ajeite a postura"; detalhe = DICAS[this.piorMetrica()]; }
    const notaPip = c && (c.fase === "checagem" || c.fase === "coleta") ? c.nota : n;
    const cor = corSev(notaPip === null ? 0 : 1 - notaPip / 100);
    this.pip?.atualizar(this.canvas, this.video, { nota: notaPip, bom: c ? c.nota === 100 : this.bom, pessoa: this.pessoa, cor, texto, detalhe });
    const titulo = !this.pessoa || notaPip === null ? "Postura LED" : `${(c ? c.nota === 100 : this.bom) ? "✓" : "⚠"} ${notaPip}% · Postura LED`;
    if (document.title !== titulo) document.title = titulo;
  }

  private piorMetrica(): MetricaId {
    return METRICAS.reduce((a, m) => (this.sev[m.id] > this.sev[a.id] ? m : a), METRICAS[0] as (typeof METRICAS)[number]).id;
  }

  // ---------- loop ----------
  private loop = () => {
    if (!this.rodando) return;
    const agora = performance.now(); // relógio único (o rAF da janelinha tem outra origem de tempo)
    this.agendar();

    const fonte = this.fonte;
    if (this.landmarker && fonte.readyState >= 2 && fonte.currentTime !== this.ultimoTempoVideo) {
      this.ultimoTempoVideo = fonte.currentTime;
      let ts = performance.now();
      if (ts <= this.ultimoTs) ts = this.ultimoTs + 1;
      this.ultimoTs = ts;
      try {
        this.landmarker.detectForVideo(fonte, ts, (r) => this.processar(r));
        this.errosDeteccao = 0;
      } catch (e) {
        console.error(e);
        if (++this.errosDeteccao === 3) this.fallbackCPU();
      }
      this.fpsFrames++;
    }

    const dt = Math.min(agora - this.ultimoFrame, 250);
    this.ultimoFrame = agora;
    this.pessoa = !!this.pontos && performance.now() - this.ultimaDeteccao < SEM_PESSOA_MS;
    if (this.autoCalibrar && this.pessoa && this.landmarker && !this.calibrando) this.iniciarCalibracao();
    if (this.pessoa && this.calibracao && !this.calibrando) {
      this.tempoTotal += dt;
      if (this.bom) this.tempoBom += dt;
    }
    const cal = this.calibrando;
    if (cal && !this.pessoa && (cal.fase === "checagem" || cal.fase === "coleta")) {
      cal.okDesde = null;
      if (cal.fase === "coleta") { cal.fase = "checagem"; cal.amostras = []; }
    }
    this.atualizarAlerta(agora);
    // Aba escondida e sem janelinha: ninguém vê o desenho, só mede (economiza CPU).
    if (!document.hidden || this.pip) this.desenhar(agora / 1000);
    this.atualizarResumo();

    if (agora - this.fpsT0 > 1000) {
      this.fps = Math.round((this.fpsFrames * 1000) / (agora - this.fpsT0));
      this.fpsFrames = 0;
      this.fpsT0 = agora;
    }
    this.emitir();
  };

  private processar(res: PoseLandmarkerResult) {
    const W = this.canvas.width, H = this.canvas.height;
    const lm = res.landmarks?.[0];
    const m = res.segmentationMasks?.[0];
    if (m && lm) {
      try { this.maskInfo = { data: new Float32Array(m.getAsFloat32Array()), w: m.width, h: m.height }; }
      catch { this.maskInfo = null; }
    } else this.maskInfo = null;

    if (!lm) {
      if (performance.now() - this.ultimaDeteccao > SEM_PESSOA_MS) this.pontos = null;
      return;
    }
    const ok = (lm[11].visibility ?? 0) > VIS_MIN && (lm[12].visibility ?? 0) > VIS_MIN && (lm[0].visibility ?? 0) > VIS_MIN;
    if (!ok) { this.maskInfo = null; return; }

    const novos = lm.map(p => ({ x: p.x * W, y: p.y * H, v: p.visibility ?? 0 }));
    if (!this.pontos || performance.now() - this.ultimaDeteccao > SEM_PESSOA_MS) this.pontos = novos;
    else {
      const a = SUAVIZACAO_PONTOS;
      this.pontos = this.pontos.map((p, i) => ({ x: lerp(p.x, novos[i].x, a), y: lerp(p.y, novos[i].y, a), v: lerp(p.v, novos[i].v, a) }));
    }
    const w = res.worldLandmarks?.[0];
    if (w) {
      // z menor = mais perto da câmera. Positivo = orelhas à frente dos ombros.
      const z = (w[11].z + w[12].z) / 2 - (w[7].z + w[8].z) / 2;
      this.projecaoZ = this.projecaoZ === null || performance.now() - this.ultimaDeteccao > SEM_PESSOA_MS ? z : lerp(this.projecaoZ, z, SUAVIZACAO_PONTOS);
    }
    this.ultimaDeteccao = performance.now();
    this.calcularMetricas();
  }

  // ---------- métricas ----------
  private medidas(P: Ponto[]): Medidas {
    const W = this.canvas.width, H = this.canvas.height;
    const oE = P[11], oD = P[12];
    const mO = mid(oE, oD);
    const larg = Math.max(dist(oE, oD), 1);
    const mOr = mid(P[7], P[8]);
    // Escala independente dos ombros: largura do rosto (orelha a orelha). Ao curvar os ombros
    // para frente a largura aparente dos ombros diminui — normalizar pelo rosto revela isso.
    const rosto = Math.max(dist(P[7], P[8]), dist(P[3], P[6]) * 1.5, 1);
    const quadrilVisivel = P[23].v > VIS_MIN && P[24].v > VIS_MIN && P[23].y < H * 0.98 && P[24].y < H * 0.98;
    const mQ = mid(P[23], P[24]);
    return {
      quadrilVisivel,
      tronco: quadrilVisivel ? deg(Math.atan2(mQ.x - mO.x, mQ.y - mO.y)) : 0,
      peito: larg / rosto,
      pescoco: (mO.y - mOr.y) / rosto,
      projecao: this.projecaoZ ?? 0,
      ombros: deg(Math.atan2(oE.y - oD.y, oE.x - oD.x)),
      cabeca: deg(Math.atan2(P[2].y - P[5].y, P[2].x - P[5].x)),
      centro: (P[0].x - mO.x) / larg,
      rosto: rosto / W,
      larguraOmbros: larg / W,
      pescocoLateral: deg(Math.atan2(mOr.x - mO.x, mO.y - mOr.y)),
    };
  }

  private calcularMetricas() {
    const b = this.medidas(this.pontos!);

    if (this.calibrando?.fase === "checagem" || this.calibrando?.fase === "coleta") { this.checar(b); return; }
    // Sem a foto de referência da sessão não há como saber se a postura está certa: não pontua.
    if (!this.calibracao) { this.nota = null; this.bom = true; this.valores = {}; return; }
    const ref = this.calibracao.ref;

    const queda = (ref.pescoco - b.pescoco) / ref.pescoco;
    const fechamento = (ref.peito - b.peito) / ref.peito;
    const avanco = b.projecao - ref.projecao;
    const razaoRosto = b.rosto / ref.rosto;
    const d: Record<MetricaId, number> = {
      peito: Math.max(0, fechamento),
      pescoco: Math.max(0, queda),
      projecao: Math.max(0, avanco),
      ombros: Math.abs(b.ombros - ref.ombros),
      cabeca: Math.abs(b.cabeca - ref.cabeca),
      centro: Math.abs(b.centro - ref.centro),
      distancia: Math.max(0, razaoRosto - 1),
      tronco: 0,
    };
    let estimado = false;
    if (b.quadrilVisivel && this.calibracao.quadril) d.tronco = Math.abs(b.tronco - ref.tronco);
    else {
      // Sem quadril: estima a curvatura da coluna pelo que ela causa em cima.
      const lateral = Math.abs(b.pescocoLateral - ref.pescocoLateral) * 0.6;
      const frente = d.distancia * 40 + d.pescoco * 25 + d.peito * 45 + d.projecao * 90;
      d.tronco = Math.hypot(lateral, frente);
      estimado = true;
    }
    for (const m of METRICAS) this.sev[m.id] = lerp(this.sev[m.id], severidade(d[m.id], LIMITES[m.id]), SUAVIZACAO_SEVER);

    const pct = (v: number) => `${v > 0 ? "−" : "+"}${Math.abs(v * 100).toFixed(0)}%`;
    this.valores = {
      tronco: `${estimado ? "~" : ""}${d.tronco.toFixed(1)}°${estimado ? " (est.)" : ""}`,
      peito: pct(fechamento),
      pescoco: pct(queda),
      projecao: `${avanco >= 0 ? "+" : "−"}${Math.abs(avanco * 100).toFixed(1)} cm`,
      ombros: `${d.ombros.toFixed(1)}°`,
      cabeca: `${d.cabeca.toFixed(1)}°`,
      centro: `${(d.centro * 100).toFixed(0)}%`,
      distancia: `${razaoRosto >= 1 ? "+" : "−"}${(Math.abs(razaoRosto - 1) * 100).toFixed(0)}%`,
    };
    // Nota: média ponderada + a pior métrica. 100 só quando TODAS estão dentro da tolerância.
    let soma = 0, pesos = 0, pior = 0;
    for (const m of METRICAS) { soma += PESOS[m.id] * this.sev[m.id]; pesos += PESOS[m.id]; pior = Math.max(pior, this.sev[m.id]); }
    const penal = (1 - PESO_PIOR) * (soma / pesos) + PESO_PIOR * pior;
    this.nota = Math.round(100 * (1 - penal));
    if (this.nota === 100 && pior > 0.005) this.nota = 99;
    this.bom = METRICAS.every(m => this.sev[m.id] < LIMIAR_FORA);
  }

  // ---------- calibração ----------
  iniciarCalibracao() {
    if (!this.rodando || !this.landmarker) return;
    this.autoCalibrar = false;
    this.garantirAudio();
    this.calibrando = novaChecagem();
    for (const m of METRICAS) this.sev[m.id] = 0;
    this.emitir(true);
  }

  cancelarCalibracao() { this.autoCalibrar = false; this.calibrando = null; this.emitir(true); }

  /**
   * Checagem antes da foto: confere peito, cabeça e coluna com limites absolutos e
   * com o melhor que a própria pessoa já mostrou. Pinta de amarelo (LEDs + lista)
   * o que está errado; só com tudo certo por SEGURAR_MS começa a tirar a foto.
   */
  private checar(b: Medidas) {
    const c = this.calibrando!;
    const K = CHECAGEM;
    const agora = performance.now();

    // "Melhor" postura vista, a partir de uma média lenta (um frame ruidoso não vira referência).
    const l: Melhor = c.lento
      ? { peito: lerp(c.lento.peito, b.peito, 0.15), pescoco: lerp(c.lento.pescoco, b.pescoco, 0.15), projecao: lerp(c.lento.projecao, b.projecao, 0.15) }
      : { peito: b.peito, pescoco: b.pescoco, projecao: b.projecao };
    c.lento = l;
    const m: Melhor = c.melhor
      ? { peito: Math.max(c.melhor.peito, l.peito), pescoco: Math.max(c.melhor.pescoco, l.pescoco), projecao: Math.min(c.melhor.projecao, l.projecao) }
      : { ...l };
    c.melhor = m;
    const alvoPeito = Math.max(K.peitoMin, m.peito * K.peitoDoMelhor);
    const alvoPescoco = Math.max(K.pescocoMin, m.pescoco * K.pescocoDoMelhor);
    const alvoProjecao = Math.min(K.projecaoMax, m.projecao + K.projecaoDoMelhor);

    const sevs: Partial<Record<MetricaId, number>> = {};
    const itens: ItemChecagem[] = [];
    const item = (id: MetricaId, nome: string, excesso: number, escala: number, dica: string, valor: string) => {
      const ok = excesso <= 0;
      // Item errado já começa amarelo (≥ LIMIAR_FORA) e fica mais forte quanto pior.
      sevs[id] = ok ? 0 : clamp(0.45 + 0.55 * (excesso / escala), 0, 1);
      itens.push({ id, nome, ok, dica: ok ? "ok" : dica, valor });
    };
    const lado = (v: number, pos: string, neg: string) => (v > 0 ? pos : neg);

    item("peito", "Peito erguido / ombros para trás", (alvoPeito - b.peito) / alvoPeito, 0.08,
      "abra o peito e leve os ombros para trás", `${Math.round((100 * b.peito) / Math.max(m.peito, 1e-6))}% do seu máx.`);
    item("pescoco", "Cabeça erguida", (alvoPescoco - b.pescoco) / alvoPescoco, 0.15,
      "erga a cabeça e solte os ombros para baixo", `${Math.round((100 * b.pescoco) / Math.max(m.pescoco, 1e-6))}% do seu máx.`);
    if (this.projecaoZ !== null) {
      item("projecao", "Cabeça sobre os ombros", b.projecao - alvoProjecao, 0.04,
        "recolha o queixo, leve a cabeça para trás", `${(b.projecao * 100).toFixed(1)} cm à frente`);
    }
    if (b.quadrilVisivel) {
      item("tronco", "Coluna reta", Math.abs(b.tronco) - K.tronco, 6,
        `tronco inclinado para a ${lado(b.tronco, "direita", "esquerda")} — endireite a coluna`, `${Math.abs(b.tronco).toFixed(1)}°`);
    } else {
      item("tronco", "Coluna reta", Math.abs(b.pescocoLateral) - K.lateral, 8,
        `corpo inclinado para a ${lado(b.pescocoLateral, "esquerda", "direita")} — endireite a coluna`, `${Math.abs(b.pescocoLateral).toFixed(1)}°`);
    }
    item("ombros", "Ombros nivelados", Math.abs(b.ombros) - K.ombros, 5,
      `ombro ${lado(b.ombros, "direito", "esquerdo")} mais alto — abaixe-o`, `${Math.abs(b.ombros).toFixed(1)}°`);
    item("cabeca", "Cabeça reta", Math.abs(b.cabeca) - K.cabeca, 6,
      `cabeça inclinada para a ${lado(b.cabeca, "esquerda", "direita")} — endireite`, `${Math.abs(b.cabeca).toFixed(1)}°`);
    item("centro", "Olhando de frente", Math.abs(b.centro) - K.centro, 0.15,
      `rosto virado para a ${lado(b.centro, "esquerda", "direita")} — olhe para a tela`, `${Math.round(Math.abs(b.centro) * 100)}%`);

    // LEDs mostram no corpo o que está errado.
    for (const mt of METRICAS) this.sev[mt.id] = lerp(this.sev[mt.id], sevs[mt.id] ?? 0, 0.35);

    const vals = Object.values(sevs) as number[];
    const pior = Math.max(...vals), media = vals.reduce((s, v) => s + v, 0) / vals.length;
    const tudoOk = itens.every(i => i.ok);
    c.nota = tudoOk ? 100 : Math.min(99, Math.round(100 * (1 - (1 - PESO_PIOR) * media - PESO_PIOR * pior)));
    c.itens = itens;

    if (!tudoOk) {
      c.okDesde = null;
      if (c.fase === "coleta") { c.fase = "checagem"; c.amostras = []; this.emitir(true); }
      return;
    }
    if (c.fase === "checagem") {
      c.okDesde ??= agora;
      if (agora - c.okDesde >= SEGURAR_MS && agora - c.inicio >= CHECAGEM_MIN_MS) {
        c.fase = "coleta";
        c.amostras = [];
        this.bipe(990, 0.08);
        this.emitir(true);
      }
      return;
    }
    c.amostras.push(b);
    if (c.amostras.length >= FRAMES_CALIBRACAO) this.finalizarCalibracao();
  }

  /** A pessoa precisa ficar parada durante a foto. */
  private instavel(A: Medidas[]) {
    const v = A.map(a => a.peito);
    const m = v.reduce((s, x) => s + x, 0) / v.length;
    const dp = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length);
    return dp / m > INSTABILIDADE_MAX;
  }

  private tirarFoto(): string | null {
    try {
      const w = 320, h = Math.round(w / this.proporcao);
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const g = c.getContext("2d")!;
      g.translate(w, 0); g.scale(-1, 1); // espelhada, igual à tela
      g.drawImage(this.video, 0, 0, w, h);
      g.drawImage(this.canvas, 0, 0, w, h);
      return c.toDataURL("image/jpeg", 0.8);
    } catch { return null; }
  }

  private finalizarCalibracao() {
    const c = this.calibrando!;
    const A = c.amostras;
    const media = (k: keyof Referencia) => A.reduce((s, a) => s + a[k], 0) / A.length;
    const comQ = A.filter(a => a.quadrilVisivel);
    const quadril = comQ.length > A.length / 2;
    const ref: Referencia = {
      tronco: quadril ? comQ.reduce((s, a) => s + a.tronco, 0) / comQ.length : 0,
      peito: media("peito"), pescoco: media("pescoco"), projecao: media("projecao"),
      ombros: media("ombros"), cabeca: media("cabeca"), centro: media("centro"),
      rosto: media("rosto"), pescocoLateral: media("pescocoLateral"),
    };
    if (this.instavel(A)) {
      c.fase = "erro";
      c.motivo = "Você se mexeu durante a foto";
      this.bipe(440, 0.2);
      this.emitir(true);
      setTimeout(() => {
        if (this.calibrando === c) { this.calibrando = novaChecagem(); this.emitir(true); }
      }, 2200);
      return;
    }
    this.calibracao = { ref, data: new Date().toISOString(), quadril, foto: this.tirarFoto() };
    for (const m of METRICAS) this.sev[m.id] = 0;
    this.foraDesde = null;
    this.tempoBom = this.tempoTotal = 0;
    c.fase = "ok";
    this.bipe(1320, 0.12);
    this.emitir(true);
    setTimeout(() => { if (this.calibrando === c) { this.calibrando = null; this.emitir(true); } }, 900);
  }

  alternarPref(k: keyof Prefs) {
    this.prefs = { ...this.prefs, [k]: !this.prefs[k] };
    localStorage.setItem(STORAGE_PREFS, JSON.stringify(this.prefs));
    this.garantirAudio();
    if (k === "som" && this.prefs.som) this.bipe(990, 0.08);
    if (k === "voz" && this.prefs.voz) this.falar("Voz ligada.");
    this.emitir(true);
  }

  // ---------- alerta e som ----------
  garantirAudio() {
    if (!this.audio) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) this.audio = new AC();
    }
    if (this.audio?.state === "suspended") this.audio.resume();
  }

  bipe(freq = 880, dur = 0.16) {
    if (!this.prefs.som || !this.audio) return;
    const t = this.audio.currentTime;
    const osc = this.audio.createOscillator(), g = this.audio.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.audio.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /** Fala em voz alta (pt-BR). Funciona com a aba em segundo plano. */
  falar(texto: string) {
    if (!this.prefs.voz || typeof speechSynthesis === "undefined") return;
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = "pt-BR";
    const voz = speechSynthesis.getVoices().find(v => v.lang.replace("_", "-").toLowerCase().startsWith("pt-br"))
      ?? speechSynthesis.getVoices().find(v => v.lang.toLowerCase().startsWith("pt"));
    if (voz) u.voice = voz;
    u.rate = 1.05;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  private atualizarAlerta(agora: number) {
    if (!this.pessoa || this.bom || this.calibrando || !this.calibracao) {
      if (this.falouAviso && this.pessoa && this.bom && this.calibracao) this.falar("Isso! Postura correta.");
      this.falouAviso = false;
      this.foraDesde = null;
      this.alerta = null;
      return;
    }
    this.foraDesde ??= agora;
    if (agora - this.foraDesde < ALERTA_APOS_MS) { this.alerta = null; return; }
    const pior = this.piorMetrica();
    this.alerta = `Fora de postura há ${Math.floor((agora - this.foraDesde) / 1000)} s — ${DICAS[pior]}`;
    if (this.prefs.voz && agora - this.ultimaVoz >= VOZ_INTERVALO_MS) {
      this.ultimaVoz = agora;
      this.falouAviso = true;
      this.falar(`Ajeite a postura: ${DICAS[pior]}.`);
    }
    if (agora - this.ultimoBipe >= BIPE_INTERVALO_MS) {
      this.ultimoBipe = agora;
      this.bipe(880, 0.14);
      setTimeout(() => this.bipe(660, 0.18), 170);
    }
  }

  // ---------- desenho ----------
  private desenhar(t: number) {
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    if (!this.pessoa || !this.pontos) return;
    const P = this.pontos;
    const geral = Math.max(...METRICAS.map(m => this.sev[m.id]));
    if (this.prefs.silhueta && this.maskInfo) this.desenharSilhueta(corSev(geral));

    const oE = P[11], oD = P[12];
    const larg = dist(oE, oD);
    // 0.7: deixa as fitas de LED mais finas/discretas sobre o vídeo.
    const u = clamp(larg / 220, 0.55, 2.2) * (W / 960 > 0.6 ? 1 : 0.8) * 0.7;
    const mO = mid(oE, oD);
    const mOr = mid(P[7], P[8]);
    const pescoco = { x: lerp(mO.x, mOr.x, 0.4), y: lerp(mO.y, mOr.y, 0.4) };
    const vis = (i: number) => P[i].v > VIS_MIN;
    const quadrilOk = vis(23) && vis(24) && P[23].y < H * 0.98 && P[24].y < H * 0.98;
    const s = this.sev;
    const cTronco = corSev(s.tronco), cPesc = corSev(s.pescoco), cOmbros = corSev(s.ombros);
    const cCabeca = corSev(s.cabeca), cHalo = corSev(Math.max(s.centro, s.distancia));

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    let base;
    if (quadrilOk) base = mid(P[23], P[24]);
    else {
      const dx = mO.x - mOr.x, dy = mO.y - mOr.y, n = Math.hypot(dx, dy) || 1, comp = larg * 1.3;
      base = { x: mO.x + (dx / n) * comp, y: Math.min(H + 20, mO.y + (dy / n) * comp) };
    }
    this.fita([mOr, pescoco, mO], cPesc, u, t, 0);
    this.fita([mO, base], cTronco, u, t, dist(mOr, mO));
    this.fita([oD, mO, oE], cOmbros, u, t, 0);
    for (const [a, b, c] of [[11, 13, 15], [12, 14, 16]]) {
      const pts = [P[a]];
      if (vis(b)) { pts.push(P[b]); if (vis(c)) pts.push(P[c]); }
      if (pts.length > 1) this.fita(pts, cOmbros, u * 0.85, t, 0);
    }
    if (quadrilOk) {
      this.fita([P[24], P[23]], cTronco, u, t, 0);
      for (const [a, b, c] of [[23, 25, 27], [24, 26, 28]]) {
        const pts = [P[a]];
        if (vis(b)) { pts.push(P[b]); if (vis(c)) pts.push(P[c]); }
        if (pts.length > 1) this.fita(pts, cTronco, u * 0.85, t, 0);
      }
    }
    this.fita([P[8], P[5], P[2], P[7]], cCabeca, u * 0.7, t, 0);

    const dOr = Math.max(dist(P[7], P[8]), larg * 0.3);
    const cx = mOr.x, cy = mOr.y - dOr * 0.18, rx = dOr * 0.82, ry = dOr * 1.05;
    const ang = Math.atan2(P[7].y - P[8].y, P[7].x - P[8].x);
    const halo = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2, ex = Math.cos(a) * rx, ey = Math.sin(a) * ry;
      halo.push({ x: cx + ex * Math.cos(ang) - ey * Math.sin(ang), y: cy + ex * Math.sin(ang) + ey * Math.cos(ang) });
    }
    this.fita(halo, cHalo, u * 0.8, t, 0);
    ctx.restore();
  }

  /** "Fita de LED": linha de fundo com glow + LEDs com brilho pulsando em onda. */
  private fita(pts: { x: number; y: number }[], cor: Rgb, u: number, t: number, offset: number) {
    const { ctx } = this;
    if (pts.length < 2) return;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.shadowColor = rgba(cor, 0.9);
    ctx.shadowBlur = 22 * u;
    ctx.strokeStyle = rgba(cor, 0.22);
    ctx.lineWidth = 11 * u;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = rgba(cor, 0.45);
    ctx.lineWidth = 2.5 * u;
    ctx.stroke();

    const passo = 15 * u, r = 3.1 * u, k = (2 * Math.PI) / (passo * 9);
    let acumulado = 0, proximo = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], seg = dist(a, b);
      while (proximo <= acumulado + seg) {
        const f = seg ? (proximo - acumulado) / seg : 0;
        const x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f);
        const onda = 0.5 + 0.5 * Math.sin((proximo + offset) * k - t * 5.5);
        const brilho = 0.22 + 0.78 * onda * onda * onda;
        ctx.fillStyle = rgba(cor, 0.16 * brilho);
        ctx.beginPath(); ctx.arc(x, y, r * 3.4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = rgba(cor, 0.45 + 0.55 * brilho);
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgba(255,255,255,${0.75 * brilho})`;
        ctx.beginPath(); ctx.arc(x, y, r * 0.45, 0, Math.PI * 2); ctx.fill();
        proximo += passo;
      }
      acumulado += seg;
    }
  }

  /** Contorno brilhante do corpo a partir da máscara de segmentação. */
  private desenharSilhueta(cor: Rgb) {
    const { data, w, h } = this.maskInfo!;
    if (this.maskCanvas.width !== w || this.maskCanvas.height !== h || !this.maskImg) {
      this.maskCanvas.width = w;
      this.maskCanvas.height = h;
      this.maskImg = this.maskCtx.createImageData(w, h);
    }
    const px = this.maskImg.data;
    for (let i = 0, j = 0; i < data.length; i++, j += 4) {
      const m = data[i];
      px[j] = cor[0]; px[j + 1] = cor[1]; px[j + 2] = cor[2];
      px[j + 3] = m > 0.5 ? 255 : m > 0.2 ? (m - 0.2) * 850 : 0;
    }
    this.maskCtx.putImageData(this.maskImg, 0, 0);
    const W = this.canvas.width, H = this.canvas.height, g = this.glowCtx;
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over";
    g.shadowColor = rgba(cor, 1);
    g.shadowBlur = 28 * (W / 960);
    g.drawImage(this.maskCanvas, 0, 0, W, H);
    g.shadowBlur = 10 * (W / 960);
    g.drawImage(this.maskCanvas, 0, 0, W, H);
    g.shadowBlur = 0;
    g.globalCompositeOperation = "destination-out";
    g.drawImage(this.maskCanvas, 0, 0, W, H);
    g.globalCompositeOperation = "source-over";
    const { ctx } = this;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.07;
    ctx.drawImage(this.maskCanvas, 0, 0, W, H);
    ctx.globalAlpha = 0.95;
    ctx.drawImage(this.glowCanvas, 0, 0);
    ctx.restore();
  }
}
