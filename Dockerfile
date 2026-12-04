# Single public HTTP listener: React build served by ASP.NET Core.
ARG NODE_IMAGE=node:24.18.0-alpine
ARG DOTNET_SDK_IMAGE=mcr.microsoft.com/dotnet/sdk:10.0
ARG DOTNET_RUNTIME_IMAGE=mcr.microsoft.com/dotnet/aspnet:10.0

FROM ${NODE_IMAGE} AS frontend
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts ./
COPY frontend/src/ ./src/
COPY frontend/public/brand/ ./public/brand/
ENV VITE_API_MODE=live
RUN npm run build \
    && test -f dist/brand/logo-round.png \
    && test ! -e dist/fixtures \
    && ! grep -rq 'cityvibe.mock.db' dist/assets

FROM ${DOTNET_SDK_IMAGE} AS backend
WORKDIR /src
COPY global.json ./
COPY backend/CityVibe.Api/CityVibe.Api.csproj backend/CityVibe.Api/packages.lock.json ./backend/CityVibe.Api/
RUN dotnet restore backend/CityVibe.Api/CityVibe.Api.csproj --locked-mode
COPY backend/CityVibe.Api/ ./backend/CityVibe.Api/
RUN dotnet publish backend/CityVibe.Api/CityVibe.Api.csproj -c Release --no-restore -o /out

FROM ${DOTNET_RUNTIME_IMAGE}
WORKDIR /app
COPY --from=backend /out/ ./
COPY --from=frontend /src/dist/ ./wwwroot/
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /home/app/.aspnet/DataProtection-Keys \
    && chown -R app:app /home/app/.aspnet
COPY --chmod=755 infra/scripts/render-start.sh /app/render-start.sh
ENV Hosting__ServeFrontend=true
EXPOSE 8080
USER app
CMD ["dotnet", "CityVibe.Api.dll"]
