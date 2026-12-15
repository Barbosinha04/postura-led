import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Arquivos do MediaPipe copiados pelo postinstall (código de terceiros, gerado)
    "public/mediapipe/**",
    // Versão antiga (HTML/JS puro), mantida só como referência
    "legado/**",
  ]),
]);

export default eslintConfig;
