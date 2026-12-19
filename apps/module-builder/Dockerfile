FROM node:22-alpine

WORKDIR /workspace
COPY package.json package-lock.json .npmrc ./
COPY apps/module-builder/package.json apps/module-builder/package.json
COPY packages/modules/package.json packages/modules/package.json
RUN --mount=type=secret,id=fontawesome_token,required=true \
    FONTAWESOME_PACKAGE_TOKEN="$(cat /run/secrets/fontawesome_token)" npm ci

COPY apps/module-builder/ apps/module-builder/

COPY packages/modules/ packages/modules/

EXPOSE 5173
CMD ["npm", "run", "dev", "--workspace", "module-builder", "--", "--host", "0.0.0.0"]
