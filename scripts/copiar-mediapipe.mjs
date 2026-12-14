// Copia os arquivos WASM do MediaPipe do node_modules para public/mediapipe,
// para o site não depender de CDN de terceiros (cadeia de suprimentos).
import fs from "node:fs";
import path from "node:path";
const raiz = path.resolve(import.meta.dirname, "..");
const origem = path.join(raiz, "node_modules/@mediapipe/tasks-vision/wasm");
const destino = path.join(raiz, "public/mediapipe");
if (!fs.existsSync(origem)) process.exit(0); // ainda não instalado
fs.mkdirSync(destino, { recursive: true });
for (const f of fs.readdirSync(origem)) if (f.startsWith("vision_wasm_internal")) fs.copyFileSync(path.join(origem, f), path.join(destino, f));
console.log("MediaPipe WASM copiado para public/mediapipe");
