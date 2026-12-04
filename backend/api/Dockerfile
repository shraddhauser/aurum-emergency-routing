FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
EXPOSE 3001
# Env comes from docker-compose, so skip the --env-file used by `npm start`
CMD ["node", "server.js"]
