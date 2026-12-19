# QwikSites

QwikSites is an npm workspaces monorepo with Turborepo for task orchestration. Its first app is the module builder in `apps/module-builder`. Docker Compose runs the app for local development and can host additional services as the project grows.

- Keep the module builder in HTML, CSS, and vanilla JavaScript. Vite handles local development and builds.
- Run `npm run build` from the root to build through Turborepo.
- Run `docker compose up --build -d` from the root to start the app at http://localhost:5173. Run `docker compose down` to stop it.
- For development directly on the host, install dependencies with the Font Awesome token and run `npm run dev` with access to Redis.
- See [requirements.md](requirements.md) for starter scope and planned module workflows.

- Author module definitions in `packages/modules/templates/*.module.html`. Keep the compiler in the Node workspace and consume the versioned JSON catalog from the vanilla builder.
- Run `npm test` to verify the template compiler and Vite HTTP routing.

## Font Awesome

The builder installs Font Awesome Pro icons from the private npm registry. Put the package token on a single line in the ignored root file `.fontawesome-token`, with file permissions set to `600`. Compose passes it to npm as a build secret. To verify a replacement token against the registry, run `docker compose build --no-cache module-builder`, then `docker compose up -d`.

For a host-only install, run `FONTAWESOME_PACKAGE_TOKEN="$(cat .fontawesome-token)" npm ci`. The browser loads only the bundled icons.

## Editor storage

Docker Compose starts Redis and preserves workspace data in the `workspace-data` volume across normal stops and restarts. Keep Redis on the Compose network. For host Vite or Vite preview, set `REDIS_URL` to a reachable Redis instance. The local browser workspace uses an HTTP-only cookie.
