// Motor de postura: câmera → MediaPipe PoseLandmarker → métricas → "fitas de LED" no canvas.
// Roda 100% no navegador. A interface React recebe um retrato do estado ~8x por segundo.
import type { PoseLandmarker, PoseLandmarkerResult } from "@mediapipe/tasks-vision";
import {
  ALERTA_APOS_MS, AMARELO, BIPE_INTERVALO_MS, CONTAGEM_CALIB_S, DICAS, FRAMES_CALIBRACAO, LIMIAR_FORA, LIMITES,
  METRICAS, MODELO_URL, PADRAO, PESOS, SEM_PESSOA_MS, STORAGE_CALIB, STORAGE_PREFS, SUAVIZACAO_PONTOS, SUAVIZACAO_SEVER, VERDE,
  VIS_MIN, WASM_BASE, type Calibracao, type MetricaId, type Referencia, type Rgb,
} from "./config";

type Ponto = { x: number; y: number; v: number };
type Medidas = Referencia & { quadrilVisivel: boolean; tronco: number };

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
  calibracao: { fase: "contagem" | "coleta" | "ok"; numero: string; texto: string; progresso: number } | null;
  calibrado: Calibracao | null;
  prefs: Prefs;
  proporcao: number;
};

export type Prefs = { som: boolean; silhueta: boolean };

// ---------- utilidades ----------
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const deg = (r: number) => (r * 180) / Math.PI;
const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const severidade = (d: number, l: { tol: number; max: number }) => clamp((d - l.tol) / (l.max - l.tol), 0, 1);
export const corSev = (s: number): Rgb => VERDE.map((c, i) => Math.round(lerp(c, AMARELO[i], clamp(s, 0, 1)))) as Rgb;
const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

function carregarCalibracao(): Calibracao | null {
  try { return JSON.parse(localStorage.getItem(STORAGE_CALIB) || "null"); } catch { return null; }
}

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
  private calibracao: Calibracao | null = carregarCalibracao();
  private calibrando: { fase: "contagem" | "coleta" | "ok"; inicio: number; amostras: Medidas[] } | null = null;
  private audio: AudioContext | null = null;
  private modeloPromise: Promise<void> | null = null;
  prefs: Prefs = { som: true, silhueta: true };

  constructor(
    private video: HTMLVideoElement,
    private canvas: HTMLCanvasElement,
    private aoAtualizar: (e: EstadoPostura) => void,
  ) {
    this.ctx = canvas.getContext("2d")!;
    try { this.prefs = { ...this.prefs, ...JSON.parse(localStorage.getItem(STORAGE_PREFS) || "{}") }; } catch { /* padrão */ }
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
      if (c.fase === "contagem") {
        const restante = CONTAGEM_CALIB_S - (agora - c.inicio) / 1000;
        calib = { fase: "contagem", numero: String(Math.max(1, Math.ceil(restante))), texto: "Sente-se reto, ombros relaxados, olhando para a tela…", progresso: 0 };
      } else if (c.fase === "coleta") {
        const n = c.amostras.length;
        calib = { fase: "coleta", numero: "●", texto: this.pessoa ? `Fique parado… ${n}/${FRAMES_CALIBRACAO}` : "Não estou vendo você — enquadre cabeça e ombros", progresso: n / FRAMES_CALIBRACAO };
      } else calib = { fase: "ok", numero: "✓", texto: "Calibração salva!", progresso: 1 };
    }
    this.aoAtualizar({
      modelo: this.modelo, delegate: this.delegate, camera: this.camera, pessoa: this.pessoa,
      nota: this.nota, bom: this.bom, sev: { ...this.sev }, valores: { ...this.valores },
      sessaoPct: this.tempoTotal > 0 ? Math.round((100 * this.tempoBom) / this.tempoTotal) : null,
      tempoMs: this.tempoTotal, fps: this.fps, erro: this.erro, alerta: this.alerta,
      calibracao: calib, calibrado: this.calibracao, prefs: { ...this.prefs }, proporcao: this.proporcao,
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
    this.stream.getVideoTracks()[0]?.addEventListener("ended", () => {
      this.rodando = false;
      this.camera = "desligada";
      this.erro = "A câmera foi desconectada.";
      this.emitir(true);
    });
    this.rodando = true;
    this.ultimoFrame = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    this.emitir(true);
    this.carregarModelo().catch(() => {});
  }

  get proporcao() { return this.video.videoWidth && this.video.videoHeight ? this.video.videoWidth / this.video.videoHeight : 16 / 9; }

  destruir() {
    this.rodando = false;
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach(t => t.stop());
    this.landmarker?.close();
    this.audio?.close().catch(() => {});
  }

  // ---------- loop ----------
  private loop = (agora: number) => {
    if (!this.rodando) return;
    this.raf = requestAnimationFrame(this.loop);

    if (this.landmarker && this.video.readyState >= 2 && this.video.currentTime !== this.ultimoTempoVideo) {
      this.ultimoTempoVideo = this.video.currentTime;
      let ts = performance.now();
      if (ts <= this.ultimoTs) ts = this.ultimoTs + 1;
      this.ultimoTs = ts;
      try {
        this.landmarker.detectForVideo(this.video, ts, (r) => this.processar(r));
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
    if (this.pessoa) {
      this.tempoTotal += dt;
      if (this.bom) this.tempoBom += dt;
    }
    if (this.calibrando?.fase === "contagem" && (performance.now() - this.calibrando.inicio) / 1000 >= CONTAGEM_CALIB_S) {
      this.calibrando.fase = "coleta";
    }
    this.atualizarAlerta(agora);
    this.desenhar(agora / 1000);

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
    const quadrilVisivel = P[23].v > VIS_MIN && P[24].v > VIS_MIN && P[23].y < H * 0.98 && P[24].y < H * 0.98;
    const mQ = mid(P[23], P[24]);
    return {
      quadrilVisivel,
      tronco: quadrilVisivel ? deg(Math.atan2(mQ.x - mO.x, mQ.y - mO.y)) : 0,
      pescoco: (mO.y - mOr.y) / larg,
      ombros: deg(Math.atan2(oE.y - oD.y, oE.x - oD.x)),
      cabeca: deg(Math.atan2(P[2].y - P[5].y, P[2].x - P[5].x)),
      centro: (P[0].x - mO.x) / larg,
      larguraOmbros: larg / W,
      pescocoLateral: deg(Math.atan2(mOr.x - mO.x, mO.y - mOr.y)),
    };
  }

  private calcularMetricas() {
    const b = this.medidas(this.pontos!);
    const ref = this.calibracao?.ref ?? PADRAO;

    if (this.calibrando?.fase === "coleta") {
      this.calibrando.amostras.push(b);
      if (this.calibrando.amostras.length >= FRAMES_CALIBRACAO) this.finalizarCalibracao();
    }

    const queda = (ref.pescoco - b.pescoco) / ref.pescoco;
    const razao = b.larguraOmbros / ref.larguraOmbros;
    const d: Record<MetricaId, number> = {
      pescoco: Math.max(0, queda),
      ombros: Math.abs(b.ombros - ref.ombros),
      cabeca: Math.abs(b.cabeca - ref.cabeca),
      centro: Math.abs(b.centro - ref.centro),
      distancia: Math.max(0, razao - 1),
      tronco: 0,
    };
    let estimado = false;
    if (b.quadrilVisivel) d.tronco = Math.abs(b.tronco - (ref.tronco ?? 0));
    else {
      const lateral = Math.abs(b.pescocoLateral - (ref.pescocoLateral ?? 0)) * 0.6;
      const frente = Math.max(0, razao - 1) * 45 + Math.max(0, queda) * 25;
      d.tronco = Math.hypot(lateral, frente);
      estimado = true;
    }
    for (const m of METRICAS) this.sev[m.id] = lerp(this.sev[m.id], severidade(d[m.id], LIMITES[m.id]), SUAVIZACAO_SEVER);

    this.valores = {
      tronco: `${estimado ? "~" : ""}${d.tronco.toFixed(1)}°${estimado ? " (est.)" : ""}`,
      pescoco: queda > 0 ? `−${(queda * 100).toFixed(0)}%` : `+${(-queda * 100).toFixed(0)}%`,
      ombros: `${d.ombros.toFixed(1)}°`,
      cabeca: `${d.cabeca.toFixed(1)}°`,
      centro: `${(d.centro * 100).toFixed(0)}%`,
      distancia: `${razao >= 1 ? "+" : "−"}${(Math.abs(razao - 1) * 100).toFixed(0)}%`,
    };
    let soma = 0, pesos = 0;
    for (const m of METRICAS) { soma += PESOS[m.id] * this.sev[m.id]; pesos += PESOS[m.id]; }
    this.nota = Math.round(100 * (1 - soma / pesos));
    this.bom = METRICAS.every(m => this.sev[m.id] < LIMIAR_FORA);
  }

  // ---------- calibração ----------
  iniciarCalibracao() {
    if (!this.rodando || !this.landmarker) return;
    this.garantirAudio();
    this.calibrando = { fase: "contagem", inicio: performance.now(), amostras: [] };
    this.emitir(true);
  }

  cancelarCalibracao() { this.calibrando = null; this.emitir(true); }

  private finalizarCalibracao() {
    const A = this.calibrando!.amostras;
    const media = (k: keyof Referencia) => A.reduce((s, a) => s + a[k], 0) / A.length;
    const comQ = A.filter(a => a.quadrilVisivel);
    const quadril = comQ.length > A.length / 2;
    const ref: Referencia = {
      tronco: quadril ? comQ.reduce((s, a) => s + a.tronco, 0) / comQ.length : 0,
      pescoco: media("pescoco"), ombros: media("ombros"), cabeca: media("cabeca"), centro: media("centro"),
      larguraOmbros: media("larguraOmbros"), pescocoLateral: media("pescocoLateral"),
    };
    this.calibracao = { ref, data: new Date().toISOString(), quadril };
    localStorage.setItem(STORAGE_CALIB, JSON.stringify(this.calibracao));
    for (const m of METRICAS) this.sev[m.id] = 0;
    this.foraDesde = null;
    this.calibrando!.fase = "ok";
    this.bipe(1320, 0.12);
    this.emitir(true);
    setTimeout(() => { this.calibrando = null; this.emitir(true); }, 900);
  }

  alternarPref(k: keyof Prefs) {
    this.prefs = { ...this.prefs, [k]: !this.prefs[k] };
    localStorage.setItem(STORAGE_PREFS, JSON.stringify(this.prefs));
    this.garantirAudio();
    if (k === "som" && this.prefs.som) this.bipe(990, 0.08);
    this.emitir(true);
  }

  apagarCalibracao() {
    localStorage.removeItem(STORAGE_CALIB);
    this.calibracao = null;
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

  private atualizarAlerta(agora: number) {
    if (!this.pessoa || this.bom || this.calibrando) { this.foraDesde = null; this.alerta = null; return; }
    this.foraDesde ??= agora;
    if (agora - this.foraDesde < ALERTA_APOS_MS) { this.alerta = null; return; }
    const pior = METRICAS.reduce((a, m) => (this.sev[m.id] > this.sev[a.id] ? m : a), METRICAS[0] as (typeof METRICAS)[number]);
    this.alerta = `Fora de postura há ${Math.floor((agora - this.foraDesde) / 1000)} s — ${DICAS[pior.id]}`;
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
    const u = clamp(larg / 220, 0.55, 2.2) * (W / 960 > 0.6 ? 1 : 0.8);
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
