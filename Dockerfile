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
RUN pnpm install --frozen-lockfile --filter @devquest/api... --filter @devquest/worker... --filter @devquest/db...
USER node
EXPOSE 4000
CMD ["pnpm", "--filter", "@devquest/api", "start"]
