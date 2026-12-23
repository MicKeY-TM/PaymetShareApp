FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=builder /app/dist /usr/share/nginx/html
RUN printf 'server {\n  listen 80;\n  root /usr/share/nginx/html;\n  index index.html;\n  location = /index.html { add_header Cache-Control "no-store, no-cache, must-revalidate"; }\n  location = /sw.js { add_header Cache-Control "no-store, no-cache, must-revalidate"; }\n  location /assets/ { add_header Cache-Control "public, max-age=31536000, immutable"; }\n  location / { try_files $uri $uri/ /index.html; add_header Cache-Control "no-store, no-cache, must-revalidate"; }\n}\n' > /etc/nginx/conf.d/default.conf
EXPOSE 80
