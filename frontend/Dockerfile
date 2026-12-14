# Frontend image: static files served by an unprivileged nginx on port 3000.
#
# NOW: serves public/index.html (placeholder).
# WHEN the React + Vite app exists, UI/UX replaces the lines marked PLACEHOLDER
# with this build stage:
#
#   FROM node:22-alpine AS build
#   WORKDIR /app
#   COPY package*.json ./
#   RUN npm ci
#   COPY . .
#   RUN npm run build            # outputs to /app/dist
#
#   ...and in the final stage:  COPY --from=build /app/dist /usr/share/nginx/html

# stable-alpine always tracks the current stable nginx. apk upgrade pulls in
# security fixes for system libraries (openssl, brotli) released since the
# base image was built; Trivy fails the build on fixable CRITICAL CVEs.
FROM nginxinc/nginx-unprivileged:stable-alpine
USER root
RUN apk upgrade --no-cache
USER 101
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY public /usr/share/nginx/html
# PLACEHOLDER ends here
EXPOSE 3000
