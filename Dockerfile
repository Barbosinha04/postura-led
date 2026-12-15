# Postura LED — imagem de produção (Fly.io ou qualquer host com Docker).
# As chaves NÃO ficam na imagem: vêm do ambiente (fly secrets set ...).
# Imagem base fixada na versão exata (build reproduzível; atualize de propósito).

FROM node:24.24.0-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
# --ignore-scripts: nenhum script de instalação de terceiros roda no build (cadeia de suprimentos).
RUN npm ci --ignore-scripts
COPY . .
RUN node scripts/baixar-modelo.mjs \
 && node scripts/copiar-mediapipe.mjs \
 && npm run build \
 && npm prune --omit=dev --ignore-scripts \
 && rm -rf .next/cache

FROM node:24.24.0-slim
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOST=0.0.0.0 \
    PORT=8080 \
    DB_PATH=/data/postura.db
# Código e dependências pertencem ao root e são só leitura para o usuário do app:
# mesmo com execução remota de código, o processo não consegue alterar o próprio site.
COPY --from=build /app/package.json /app/server.mjs /app/next.config.ts ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
# Únicos lugares graváveis: o cache do Next e o volume do banco (/data, só do usuário node).
RUN mkdir -p .next/cache /data \
 && chown node:node .next/cache /data \
 && chmod 700 /data
USER node
EXPOSE 8080
CMD ["node", "--disable-warning=ExperimentalWarning", "server.mjs", "--producao"]
