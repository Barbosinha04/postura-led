/* =====================================================================
   CONFIGURAÇÃO — ajuste aqui as tolerâncias de cada métrica
   ---------------------------------------------------------------------
   Cada métrica vira uma "severidade" de 0 a 1:
     desvio <= tol  → 0 (verde)
     desvio >= max  → 1 (amarelo)
     entre os dois  → interpolação linear
   A verificação é marcada "fora" quando a severidade >= LIMIAR_FORA.
   ===================================================================== */
export const LIMITES = {
  tronco:    { tol: 6,    max: 15   }, // graus de inclinação da coluna vs. referência
  pescoco:   { tol: 0.12, max: 0.30 }, // queda relativa da distância orelha→ombro (0.12 = 12%)
  ombros:    { tol: 3,    max: 9    }, // graus de inclinação da linha dos ombros
  cabeca:    { tol: 5,    max: 14   }, // graus de inclinação da linha dos olhos
  centro:    { tol: 0.12, max: 0.35 }, // deslocamento do nariz em larguras de ombro
  distancia: { tol: 0.10, max: 0.30 }, // aumento relativo da largura dos ombros
} as const;

export const PESOS = { tronco: .24, pescoco: .24, ombros: .14, cabeca: .12, centro: .10, distancia: .16 } as const;
export const LIMIAR_FORA = 0.4;

/** Referência usada sem calibração. */
export const PADRAO: Referencia = {
  tronco: 0, pescoco: 0.50, ombros: 0, cabeca: 0, centro: 0, larguraOmbros: 0.40, pescocoLateral: 0,
};

export const ALERTA_APOS_MS = 5000;
export const BIPE_INTERVALO_MS = 8000;
export const FRAMES_CALIBRACAO = 40;
export const CONTAGEM_CALIB_S = 3;
export const SUAVIZACAO_PONTOS = 0.45;
export const SUAVIZACAO_SEVER = 0.18;
export const VIS_MIN = 0.5;
export const SEM_PESSOA_MS = 800;
export const STORAGE_CALIB = "posturaLED.calibracao.v1";
export const STORAGE_PREFS = "posturaLED.prefs.v1";

export const VERDE: Rgb = [0x22, 0xff, 0x88];
export const AMARELO: Rgb = [0xff, 0xd2, 0x1f];

// Servidos pelo próprio site (sem CDN em tempo de execução)
export const WASM_BASE = "/mediapipe";
export const MODELO_URL = "/models/pose_landmarker_lite.task";

export const METRICAS = [
  { id: "tronco", nome: "Coluna / tronco" },
  { id: "pescoco", nome: "Pescoço (cabeça projetada)" },
  { id: "ombros", nome: "Ombros nivelados" },
  { id: "cabeca", nome: "Cabeça reta" },
  { id: "centro", nome: "Cabeça centralizada" },
  { id: "distancia", nome: "Distância da tela" },
] as const;

export const DICAS: Record<MetricaId, string> = {
  tronco: "endireite a coluna",
  pescoco: "levante a cabeça e recolha o queixo",
  ombros: "nivele os ombros",
  cabeca: "endireite a cabeça",
  centro: "centralize a cabeça",
  distancia: "afaste-se um pouco da tela",
};

export type MetricaId = (typeof METRICAS)[number]["id"];
export type Rgb = [number, number, number];
export type Referencia = {
  tronco: number; pescoco: number; ombros: number; cabeca: number; centro: number;
  larguraOmbros: number; pescocoLateral: number;
};
export type Calibracao = { ref: Referencia; data: string; quadril: boolean };
