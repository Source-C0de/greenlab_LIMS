# =============================================================================
# GreenLabLIMS KSA — frontend image.
#
# MULTI-STAGE: Node builds the bundle, nginx serves it. The Node toolchain
# never reaches the runtime image, so the served footprint stays small.
#
# VITE ENV VARS ARE BUILD-TIME ARGUMENTS
# ----------------------------------------
# `import.meta.env.VITE_*` is INLINED into the bundle by Vite at build time.
# Changing VITE_API_BASE_URL at `docker compose up` does nothing — the value
# is already frozen in the JavaScript. That is why they are declared as ARGs
# here and passed to the build stage, and why the compose file passes them as
# `build.args`.
#
# The values are public (they are in the served JS either way), so they are
# safe to bake in. Secrets must never be VITE_* — anything prefixed VITE_ is
# shipped to the browser.
#
# PUBLIC ASSETS
# -------------
# `public/` is copied by Vite into `dist/` automatically. Note that
# `public/signatures/` is GITIGNORED (employee signatures are PII), so a
# fresh clone builds WITHOUT those images and any page showing a signature
# renders a broken image. See the note in CLAUDE.md.
# =============================================================================

# ---- Stage 1: build the bundle ------------------------------------------------
FROM node:22-alpine AS build

WORKDIR /app

# Dependencies are installed before the source is copied, so editing source
# does not invalidate the npm layer. This is the difference between a 2-second
# and a 90-second rebuild on a routine change.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Build-time configuration. Defaults match `.env.example`; the compose file
# overrides them. `VITE_API_BASE_URL` is left EMPTY by default so the app
# uses same-origin `/api` requests, which the nginx config proxies to the
# backend. That keeps the browser on one origin — no CORS preflight, and the
# deployment works unchanged on any host, IP, or port.
ARG VITE_USE_API=true
ARG VITE_API_BASE_URL=""
ARG VITE_API_TOKEN=""
ENV VITE_USE_API=$VITE_USE_API \
    VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_API_TOKEN=$VITE_API_TOKEN

# `npm run build` runs `tsc --noEmit` first, so a type error fails the BUILD
# rather than shipping a broken bundle. `npm ci` already installed the dev
# dependencies needed for tsc.
RUN npm run build

# ---- Stage 2: serve -----------------------------------------------------------
FROM nginx:1.27-alpine AS runtime

# Replace the stock config with ours. The stock one serves /usr/share/nginx/html
# with a root-only location block and no SPA fallback, so a deep link like
# /quotations/new would 404 on reload.
RUN rm /etc/nginx/conf.d/default.conf
COPY deploy/nginx/frontend.conf /etc/nginx/conf.d/default.conf

COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -qO- http://localhost/nginx-health || exit 1
