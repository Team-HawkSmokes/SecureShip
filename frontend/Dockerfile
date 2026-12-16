# Frontend image: static files served by an unprivileged nginx on port 3000.
FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm run build

# Plain Alpine + Alpine's own nginx package: Alpine backports security fixes
# into its packages, so apk upgrade keeps nginx, openssl and brotli patched.
FROM alpine:3.23
RUN apk upgrade --no-cache \
 && apk add --no-cache nginx \
 && mkdir -p /usr/share/nginx/html \
 && rm -f /etc/nginx/http.d/default.conf
COPY nginx-main.conf /etc/nginx/nginx.conf
COPY nginx.conf /etc/nginx/http.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

# Run as the unprivileged nginx user; all writable paths are under /tmp.
USER nginx
EXPOSE 3000
CMD ["nginx", "-e", "/dev/stderr", "-g", "daemon off;"]
