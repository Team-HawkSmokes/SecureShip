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

FROM nginxinc/nginx-unprivileged:1.28-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY public /usr/share/nginx/html
# PLACEHOLDER ends here
EXPOSE 3000
