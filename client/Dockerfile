# Build from the repository root: docker build -f client/Dockerfile --target prod .
FROM node:26-trixie AS build
WORKDIR /user/src/app
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ .
RUN npm run build

FROM node:26-trixie AS react-build
WORKDIR /user/src/client-react
RUN npm install -g pnpm@10.30.1
COPY client-react/package.json client-react/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY client-react/ .
RUN pnpm build

FROM build AS dev
RUN npm install -g @angular/cli@22.2.6 pnpm@10.30.1
COPY --from=react-build /user/src/client-react /user/src/client-react
EXPOSE 4200 5173
CMD ["./entrypoint.sh"]

FROM nginx:1.30.7-alpine AS prod
WORKDIR /usr/share/nginx/html
RUN rm -f /etc/nginx/conf.d/*
COPY client/nginx/ /etc/nginx/conf.d/
COPY --from=build /user/src/app/dist ./
COPY --from=react-build /user/src/client-react/dist ./react
EXPOSE 80
