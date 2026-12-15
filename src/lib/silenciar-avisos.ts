// Silencia avisos CONHECIDOS e inofensivos de bibliotecas de terceiros, que só poluem o console
// (e o painel "Issues" do Next em desenvolvimento). Os filtros são estreitos: qualquer outra
// mensagem — inclusive erros reais (linhas "E…"/"F…" do MediaPipe) — continua aparecendo.
//  - @react-three/fiber 9.8.2 (última estável) ainda cria um THREE.Clock, obsoleto no three 0.187.
//  - O WASM do MediaPipe imprime logs internos do glog ("I…"/"W…" + arquivo .cc), como
//    "OpenGL error checking is disabled" e o aviso de NORM_RECT/IMAGE_DIMENSIONS.
const AVISOS = [
  /^THREE\.Clock: This module has been deprecated/,
  /^[IW]\d{4} \d\d:\d\d:\d\d\.\d+ +\d+ \S+\.cc:\d+\]/,
  /^INFO: Created TensorFlow Lite XNNPACK delegate/,
];

type ConsoleMarcado = Console & { __posturaSilenciado?: boolean };

if (typeof window !== "undefined" && !(console as ConsoleMarcado).__posturaSilenciado) {
  (console as ConsoleMarcado).__posturaSilenciado = true;
  for (const metodo of ["warn", "info", "log", "error"] as const) {
    const original = console[metodo].bind(console);
    console[metodo] = (...args: unknown[]) => {
      if (typeof args[0] === "string" && AVISOS.some(r => r.test(args[0] as string))) return;
      original(...args);
    };
  }
}

export {};
