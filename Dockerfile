# syntax=docker/dockerfile:1
# Images come from Red Hat's registry (log in first: `podman login registry.redhat.io`).
# The UBI nodejs images already run as the non-root user 1001.

# ---- deps + build -------------------------------------------------------------------------------
FROM registry.redhat.io/ubi9/nodejs-22-minimal:latest AS build
WORKDIR /opt/app-root/src
COPY --chown=1001:0 package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --chown=1001:0 . .
# Build needs no real secrets; DATABASE_URL is only a placeholder for `prisma generate`.
ENV NEXT_TELEMETRY_DISABLED=1 DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build
RUN npm run build

# ---- migrate/seed job (has the Prisma CLI + tsx) -------------------------------------------------
FROM build AS tools
USER 1001
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

# ---- runtime ------------------------------------------------------------------------------------
FROM registry.redhat.io/ubi9/nodejs-22-minimal:latest AS runtime
WORKDIR /opt/app-root/src
# HOSTNAME=0.0.0.0 is the *container* interface only (required for port publishing);
# docker-compose publishes it on the host's 127.0.0.1 exclusively.
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=1001:0 /opt/app-root/src/.next/standalone ./
COPY --from=build --chown=1001:0 /opt/app-root/src/.next/static ./.next/static
COPY --from=build --chown=1001:0 /opt/app-root/src/public ./public
RUN mkdir -p uploads && chown 1001:0 uploads && chmod 770 uploads
USER 1001
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
