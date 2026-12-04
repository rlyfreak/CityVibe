#!/bin/sh
# Render Free Demo has no pre-deploy command. Never start web if migration fails.
set -eu

dotnet /app/CityVibe.Api.dll migrate
exec dotnet /app/CityVibe.Api.dll
