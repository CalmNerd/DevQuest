# Backend image: the API and the worker run from the same image with different commands.
#   docker build -t devquest-backend .
#   docker run devquest-backend                       # API
#   docker run devquest-backend pnpm --filter @devquest/worker start   # worker
#   docker run devquest-backend pnpm --filter @devquest/db migrate     # release step
FROM node:22-slim
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NODE_ENV=production
RUN corepack enable
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY apps/worker ./apps/worker
# GSoC yearly archives for the one-time seed and gsoc.import-year.
COPY data ./data
# The web app is not built here, but pnpm needs its manifest to read the workspace lockfile.
COPY apps/web/package.json ./apps/web/package.json
RUN pnpm install --frozen-lockfile --filter @devquest/api... --filter @devquest/worker... --filter @devquest/db...
USER node
EXPOSE 4000
CMD ["pnpm", "--filter", "@devquest/api", "start"]
