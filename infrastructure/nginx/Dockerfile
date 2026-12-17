# Builds the SPA and serves it with nginx, which also proxies the API and serves private files via X-Accel.
FROM node:22-alpine AS build
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM nginx:1.27-alpine
COPY infrastructure/nginx/nginx.conf infrastructure/nginx/security-headers.conf /etc/nginx/
COPY --from=build /src/dist /usr/share/nginx/html
