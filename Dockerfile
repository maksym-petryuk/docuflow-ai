FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
COPY package*.json ./
RUN npm ci

FROM dependencies AS frontend-build
COPY index.html vite.config.ts tsconfig.json ./
COPY web ./web
COPY server ./server
RUN npm run build

FROM nginx:stable-alpine AS frontend
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=frontend-build /app/dist /usr/share/nginx/html

FROM node:22-bookworm-slim AS backend
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY tsconfig.json ./
ENV HOST=0.0.0.0 PORT=8082
USER node
EXPOSE 8082
CMD ["node", "--import", "tsx", "server/index.ts"]
