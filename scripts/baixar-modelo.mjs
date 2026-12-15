// Baixa o modelo de pose do MediaPipe e confere o SHA-256 (o site não depende de CDN em tempo de execução).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const raiz = path.resolve(import.meta.dirname, "..");
const MODELO_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const MODELO_SHA256 = "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a";
const arqModelo = path.join(raiz, "public/models/pose_landmarker_lite.task");
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

if (fs.existsSync(arqModelo) && sha(fs.readFileSync(arqModelo)) === MODELO_SHA256) {
  console.log("Modelo de pose já presente e íntegro.");
} else {
  console.log("Baixando o modelo de pose…");
  const r = await fetch(MODELO_URL);
  if (!r.ok) throw new Error(`Falha ao baixar o modelo: HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (sha(buf) !== MODELO_SHA256) throw new Error("O SHA-256 do modelo baixado não confere — download recusado.");
  fs.mkdirSync(path.dirname(arqModelo), { recursive: true });
  fs.writeFileSync(arqModelo, buf);
  console.log("Modelo salvo em public/models (SHA-256 conferido).");
}
