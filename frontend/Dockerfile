# Frontend image: static files served by an unprivileged nginx on port 3000.
#
# NOW: serves public/index.html (placeholder) with Alpine's nginx as a non-root user.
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

# Plain Alpine + Alpine's own nginx package: Alpine backports security fixes
# into its packages, so apk upgrade keeps nginx, openssl and brotli patched.
# (The nginx.org images ship their own nginx build, which apk cannot update.)
FROM alpine:3.23
RUN apk upgrade --no-cache \
 && apk add --no-cache nginx \
 && mkdir -p /usr/share/nginx/html \
 && rm -f /etc/nginx/http.d/default.conf
COPY nginx-main.conf /etc/nginx/nginx.conf
COPY nginx.conf /etc/nginx/http.d/default.conf
COPY public /usr/share/nginx/html
# PLACEHOLDER ends here

# Run as the unprivileged nginx user; all writable paths are under /tmp.
USER nginx
EXPOSE 3000
CMD ["nginx", "-e", "/dev/stderr", "-g", "daemon off;"]
