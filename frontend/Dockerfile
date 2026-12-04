# --- build ---
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Vite bakes VITE_* into the bundle at build time
ARG VITE_API_BASE_URL=http://localhost:3001
ARG VITE_ML_API_BASE_URL=http://localhost:8000
ARG VITE_STADIA_MAPS_API_KEY=
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_ML_API_BASE_URL=$VITE_ML_API_BASE_URL \
    VITE_STADIA_MAPS_API_KEY=$VITE_STADIA_MAPS_API_KEY
RUN npm run build

# --- serve ---
FROM nginx:1.31-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
