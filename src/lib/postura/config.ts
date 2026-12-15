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
  tronco:    { tol: 5,     max: 12    }, // graus de inclinação da coluna vs. referência
  peito:     { tol: 0.05,  max: 0.15  }, // estreitamento relativo ombros÷rosto (ombros curvados para frente)
  pescoco:   { tol: 0.08,  max: 0.22  }, // queda relativa da altura orelha→ombro, medida em larguras de rosto
  projecao:  { tol: 0.025, max: 0.07  }, // metros que a orelha avançou à frente dos ombros (profundidade 3D)
  ombros:    { tol: 2.5,   max: 7     }, // graus de inclinação da linha dos ombros
  cabeca:    { tol: 4,     max: 10    }, // graus de inclinação da linha dos olhos
  centro:    { tol: 0.10,  max: 0.30  }, // deslocamento do nariz em larguras de ombro
  distancia: { tol: 0.08,  max: 0.25  }, // aumento relativo do tamanho do rosto (aproximou da tela)
} as const;

export const PESOS = {
  tronco: .16, peito: .18, pescoco: .16, projecao: .14, ombros: .10, cabeca: .08, centro: .06, distancia: .12,
} as const;
export const LIMIAR_FORA = 0.35;
/** Peso da PIOR métrica na nota: com 0.5, uma única métrica no máximo já derruba a nota para ≤ 50. */
export const PESO_PIOR = 0.5;

/* ---------------------------------------------------------------------
   CHECAGEM ANTES DA FOTO DE REFERÊNCIA
   O app pede peito erguido, cabeça erguida e coluna reta, confere cada item
   e mostra em amarelo o que está errado. A foto só é tirada quando TUDO
   está verde (100%) e a pessoa segura a postura por SEGURAR_MS.
   Os valores "Min/Max" absolutos são estimativas conservadoras: se nunca
   passar (ou passar fácil demais), ajuste-os olhando os números exibidos.
   --------------------------------------------------------------------- */
export const CHECAGEM = {
  ombros: 3,               // graus máx. de desnível dos ombros
  cabeca: 4,               // graus máx. de inclinação da cabeça
  centro: 0.12,            // nariz fora do centro dos ombros (em larguras de ombro)
  lateral: 6,              // graus máx. da cabeça deslocada para o lado (sem quadril visível)
  tronco: 5,               // graus máx. de inclinação da coluna (com quadril visível)
  peitoMin: 1.9,           // ombros ÷ rosto mínimo — ombros curvados estreitam
  peitoDoMelhor: 0.95,     // e ≥ 95% do peito mais aberto já visto nesta checagem
  pescocoMin: 0.6,         // altura orelha→ombro ÷ rosto mínima
  pescocoDoMelhor: 0.93,   // e ≥ 93% da cabeça mais erguida já vista
  projecaoMax: 0.12,       // m máx. da orelha à frente dos ombros
  projecaoDoMelhor: 0.02,  // e no máx. 2 cm além da cabeça mais recolhida já vista
} as const;
/** Tempo segurando 100% antes de começar a foto. */
export const SEGURAR_MS = 2000;
/** Tempo mínimo de checagem (dá tempo de achar o "melhor" peito/cabeça da pessoa). */
export const CHECAGEM_MIN_MS = 3000;
/** Variação máx. (desvio padrão relativo) da largura dos ombros durante a foto. */
export const INSTABILIDADE_MAX = 0.05;

export const ALERTA_APOS_MS = 5000;
export const BIPE_INTERVALO_MS = 8000;
/** De quanto em quanto tempo a voz repete o aviso enquanto a pessoa continua fora de postura. */
export const VOZ_INTERVALO_MS = 15000;
/** Ritmo do loop quando a aba está escondida e a janela flutuante está fechada (via Web Worker). */
export const TICK_OCULTO_MS = 66;
export const FRAMES_CALIBRACAO = 40;
export const SUAVIZACAO_PONTOS = 0.45;
export const SUAVIZACAO_SEVER = 0.18;
export const VIS_MIN = 0.5;
export const SEM_PESSOA_MS = 800;
/** Calibração antiga (persistida). Hoje a calibração é refeita a cada sessão e esta chave é apagada. */
export const STORAGE_CALIB_ANTIGA = "posturaLED.calibracao.v1";
export const STORAGE_PREFS = "posturaLED.prefs.v1";

export const VERDE: Rgb = [0x22, 0xff, 0x88];
export const AMARELO: Rgb = [0xff, 0xd2, 0x1f];

// Servidos pelo próprio site (sem CDN em tempo de execução)
export const WASM_BASE = "/mediapipe";
export const MODELO_URL = "/models/pose_landmarker_lite.task";

export const METRICAS = [
  { id: "tronco", nome: "Coluna / tronco" },
  { id: "peito", nome: "Peito aberto (ombros p/ trás)" },
  { id: "pescoco", nome: "Pescoço alongado" },
  { id: "projecao", nome: "Cabeça sobre os ombros" },
  { id: "ombros", nome: "Ombros nivelados" },
  { id: "cabeca", nome: "Cabeça reta" },
  { id: "centro", nome: "Cabeça centralizada" },
  { id: "distancia", nome: "Distância da tela" },
] as const;

export const DICAS: Record<MetricaId, string> = {
  tronco: "endireite a coluna",
  peito: "abra o peito e leve os ombros para trás",
  pescoco: "alongue o pescoço e solte os ombros",
  projecao: "recolha o queixo — cabeça sobre os ombros",
  ombros: "nivele os ombros",
  cabeca: "endireite a cabeça",
  centro: "centralize a cabeça",
  distancia: "afaste-se um pouco da tela",
};

export type MetricaId = (typeof METRICAS)[number]["id"];
export type Rgb = [number, number, number];
export type Referencia = {
  tronco: number;
  /** largura dos ombros ÷ largura do rosto (orelha a orelha) */
  peito: number;
  /** altura orelha→ombro ÷ largura do rosto */
  pescoco: number;
  /** profundidade (m) da orelha à frente dos ombros, pelos landmarks 3D */
  projecao: number;
  ombros: number; cabeca: number; centro: number;
  /** largura do rosto ÷ largura do quadro */
  rosto: number;
  pescocoLateral: number;
};
export type Calibracao = { ref: Referencia; data: string; quadril: boolean; foto: string | null };
