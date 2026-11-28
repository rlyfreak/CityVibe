ARG DOTNET_SDK_IMAGE=mcr.microsoft.com/dotnet/sdk:10.0
ARG DOTNET_RUNTIME_IMAGE=mcr.microsoft.com/dotnet/aspnet:10.0
FROM ${DOTNET_SDK_IMAGE} AS build
WORKDIR /src
COPY global.json ./
COPY backend/CityVibe.Api/CityVibe.Api.csproj backend/CityVibe.Api/packages.lock.json ./backend/CityVibe.Api/
RUN dotnet restore backend/CityVibe.Api/CityVibe.Api.csproj --locked-mode
COPY backend/CityVibe.Api/ ./backend/CityVibe.Api/
RUN dotnet publish backend/CityVibe.Api/CityVibe.Api.csproj -c Release --no-restore -o /out

FROM ${DOTNET_RUNTIME_IMAGE}
WORKDIR /app
COPY --from=build /out/ ./
RUN mkdir -p /home/app/.aspnet/DataProtection-Keys \
    && chown -R app:app /home/app/.aspnet
USER app
ENTRYPOINT ["dotnet", "CityVibe.Api.dll"]
