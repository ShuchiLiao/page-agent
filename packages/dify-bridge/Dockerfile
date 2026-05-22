# syntax=docker/dockerfile:1.7

ARG NODE_IMAGE=node:24-alpine

FROM ${NODE_IMAGE} AS build
WORKDIR /app

COPY package.json ./
COPY tsconfig.base.json ./
COPY packages ./packages
COPY scripts ./scripts

RUN npm install -g npm@11.6.3
RUN npm install

RUN npm run build:demo --workspace=page-agent

RUN mkdir -p packages/dify-bridge/public \
	&& cp packages/page-agent/dist/iife/page-agent.demo.js \
		packages/dify-bridge/public/page-agent.demo.js

FROM ${NODE_IMAGE} AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787
ENV PAGE_AGENT_STATIC_DIR=/app/public
ENV PAGE_AGENT_RUNTIME_FILE_NAME=page-agent.demo.js
ENV PAGE_AGENT_RUNTIME_ALIAS_FILE_NAME=page-agent.runtime.js
ENV PAGE_AGENT_STATIC_CACHE_SECONDS=0

COPY packages/dify-bridge/package.json ./package.json

RUN npm install -g npm@11.6.3
RUN npm install --omit=dev

COPY packages/dify-bridge/src ./src
COPY --from=build /app/packages/dify-bridge/public ./public

EXPOSE 8787

CMD ["npm", "start"]