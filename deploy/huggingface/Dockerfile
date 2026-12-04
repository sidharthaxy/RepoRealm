# RepoRealm game server on a Hugging Face Space (Docker, free CPU). Paste this file and README.md
# into a new Docker Space. The Space builds it on Hugging Face's machines: it downloads the public
# GitHub repository, installs only the server and what it uses, and starts it on port 7860.
# Settings (database, sign-in, GitHub App) go in the Space's "Variables and secrets", never here.
# New code on GitHub: Space → Settings → "Factory rebuild".
FROM node:24-slim

RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable

# Spaces run the container as user 1000: the image's "node" user.
USER node
ENV HOME=/home/node \
    NODE_ENV=production \
    PORT=7860 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    LOG_LEVEL=info
WORKDIR /home/node

ARG REPO=https://github.com/sidharthaxy/RepoRealm.git
ARG REF=main
RUN git clone --depth 1 --branch "$REF" "$REPO" app
WORKDIR /home/node/app

RUN pnpm install --frozen-lockfile --filter @reporealm/server... \
  && pnpm --filter @reporealm/server db:generate

EXPOSE 7860
WORKDIR /home/node/app/packages/server
# Create or update the database tables (does nothing when they are current), then start.
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && exec ./node_modules/.bin/tsx src/index.ts"]
