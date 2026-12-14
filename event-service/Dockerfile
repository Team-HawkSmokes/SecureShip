# event service image.
FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

# Dependencies first, so this layer is cached when only code changes.
# Once package-lock.json is committed, switch to: RUN npm ci --omit=dev
COPY package*.json ./
# The app never needs a package manager at runtime. Removing npm, yarn and
# corepack shrinks the image and removes their CVEs (e.g. cross-spawn in npm).
RUN npm install --omit=dev && npm cache clean --force \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg /root/.npm

COPY src ./src

# The node image ships a non-root "node" user.
USER node
EXPOSE 8080
CMD ["node", "src/server.js"]
