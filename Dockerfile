# The match server, packed for Google Cloud Run. See server/README.md for what it does and its settings.
# Only package.json, the lock file, tsconfig.json, server/ and the rules in src/sim/ are sent to be built (see
# .gcloudignore): the server uses nothing of the player's game (server/tests/roots.test.ts).

# First the server is made ready, with the packages the project is developed with: the bots' route maps are worked
# out, and the server is packed into one file of JavaScript (server/pack.mjs).
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --include=dev --no-audit --no-fund
COPY tsconfig.json ./
COPY server ./server
COPY src/sim ./src/sim
# The bots' route maps, worked out here once rather than by the running server, where each held up every room for
# seconds (server/bots/bake.ts). The server reads them from ROUTES_FILE when it starts.
RUN node --import tsx server/bots/bake.ts /app/routes.json
RUN node server/pack.mjs /app/main.mjs

# What runs is Node, the packed server and the route maps: none of the packages above, and no TypeScript to turn
# into JavaScript each time the server wakes.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/main.mjs /app/routes.json ./
ENV ROUTES_FILE=/app/routes.json
USER node
# Cloud Run says which port to listen on in PORT.
CMD ["node", "main.mjs"]
