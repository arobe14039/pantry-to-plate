# Home Assistant add-on image (also runs as a plain Docker container).
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN npm install -g bun
COPY package.json bun.lock bunfig.toml ./
RUN bun install --frozen-lockfile
COPY . .
RUN ADDON_BUILD=1 bun run build

FROM node:22-bookworm-slim
LABEL io.hass.type="addon" io.hass.arch="amd64" org.opencontainers.image.source="https://github.com/arobe14039/pantry-to-plate"
RUN apt-get update && apt-get install -y --no-install-recommends jq curl ca-certificates tar \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/.output ./.output
COPY ingress-proxy.mjs ./ingress-proxy.mjs
COPY run.sh dd-update.sh /
RUN chmod +x /run.sh /dd-update.sh
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 DATA_DIR=/data
EXPOSE 3000
CMD ["/run.sh"]
