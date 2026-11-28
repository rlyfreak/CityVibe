ARG NODE_IMAGE=node:24.18.0-alpine
ARG NGINX_IMAGE=nginx:stable-alpine
FROM ${NODE_IMAGE} AS build
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts ./
COPY frontend/src/ ./src/
COPY frontend/public/brand/ ./public/brand/
ENV VITE_API_MODE=live
RUN npm run build && test ! -e dist/fixtures

FROM ${NGINX_IMAGE}
COPY infra/nginx/cityvibe.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist/ /usr/share/nginx/html/
