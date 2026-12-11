# event service image.
FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

# Dependencies first, so this layer is cached when only code changes.
# Once package-lock.json is committed, switch to: RUN npm ci --omit=dev
COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY src ./src

# The node image ships a non-root "node" user.
USER node
EXPOSE 8080
CMD ["node", "src/server.js"]
