# Stage 1: build the React app into plain HTML, CSS and JavaScript files.
FROM node:26-alpine AS build
WORKDIR /app
# Copy only the package lists first. Docker can then reuse the installed packages
# whenever just our own code has changed.
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --workspace=web --workspace=shared --include-workspace-root
COPY . .
RUN npm run build

# Stage 2: the image that runs. It has no build tools and no source for the web app.
FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --omit=dev --workspace=server --workspace=shared
COPY shared shared
COPY server server
COPY --from=build /app/web/dist web/dist
# Do not run as root inside the container.
USER node
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server/src/index.ts"]
