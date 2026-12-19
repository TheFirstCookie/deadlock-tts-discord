FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src ./src
ENV BOT_MODE=server
ENV PORT=8080
USER node
EXPOSE 8080
CMD ["node", "src/index.js"]
