# The match server, packed for Google Cloud Run. See server/README.md for what it does and its settings.
# Only package.json, the lock file, tsconfig.json, server/ and the rules in src/sim/ are sent to be built (see
# .gcloudignore): the server uses nothing of the player's game (server/tests/roots.test.ts).
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
# tsx, which runs the TypeScript as it is, is among the development packages, so those are installed too.
RUN npm ci --ignore-scripts --include=dev --no-audit --no-fund && npm cache clean --force
COPY tsconfig.json ./
COPY server ./server
COPY src/sim ./src/sim
# The bots' route maps, worked out here once rather than by the running server, where each held up every room for
# seconds (server/bots/bake.ts). The server reads them from ROUTES_FILE when it starts.
RUN node --import tsx server/bots/bake.ts /app/routes.json
ENV ROUTES_FILE=/app/routes.json
USER node
# Cloud Run says which port to listen on in PORT.
CMD ["node", "--import", "tsx", "server/main.ts"]
