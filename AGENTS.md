# QwikSites

QwikSites is an npm workspaces monorepo with Turborepo for task orchestration. Its first app is the module builder in `apps/module-builder`. Docker Compose runs the app for local development and can host additional services as the project grows.

- Keep the module builder in HTML, CSS, and vanilla JavaScript. Vite handles local development and builds.
- Run `npm run build` from the root to build through Turborepo.
- Run `docker compose up --build -d` from the root to start the app at http://localhost:5173. Run `docker compose down` to stop it.
- For development directly on the host, install dependencies with the Font Awesome token and run `npm run dev` with access to Redis.
- See [requirements.md](requirements.md) for starter scope and planned module workflows.

- Run `npm test` to verify the template compiler and Vite HTTP routing.

## Module architecture

- Author each module in `packages/modules/templates/<id>/<id>.module.html` with a unique lowercase ID. Put module-specific CSS beside the template. The catalog also discovers root-level `.module.html` files, and the builder eagerly imports CSS from module subdirectories. Keep reference-only definitions in `packages/modules/examples`.
- Keep template compilation in `packages/modules`. Vite serves `module-catalog.json` in development and emits it during builds. The vanilla builder uses the catalog to create editor controls and render previews with current instance values.
- Keep definitions in source and instance edits in the workspace API. The builder restores saved instances by module ID. Preserve IDs and field names when editing existing definitions, or handle saved data explicitly when changing them.
- Use [Hero](packages/modules/templates/hero/hero.module.html) as the reference for repeaters, presets, and carousel preview markup. See [ADR 0001](docs/adr/0001-module-catalog-and-builder.md) for the catalog contract, runtime flow, and persistence boundaries.

### Creating a module

1. Work on one module at a time. Create its template and preview markup.
2. Define its editable fields, including types, defaults, and groups or repeaters where needed. Bind those fields in the preview.
3. Identify which containers have editable padding and which elements or layouts have editable gaps. Define their spacing keys, ranges, and desktop, tablet, and mobile defaults where needed.
4. Define the module-wide presets and the style options for individual elements. Set the defaults and connect each editable option to its preview target.

## Font Awesome

The builder installs Font Awesome Pro icons from the private npm registry. Put the package token on a single line in the ignored root file `.fontawesome-token`, with file permissions set to `600`. Compose passes it to npm as a build secret. To verify a replacement token against the registry, run `docker compose build --no-cache module-builder`, then `docker compose up -d`.

For a host-only install, run `FONTAWESOME_PACKAGE_TOKEN="$(cat .fontawesome-token)" npm ci`. The browser loads only the bundled icons.

## Editor storage

Docker Compose starts Redis and preserves workspace data in the `workspace-data` volume across normal stops and restarts. Keep Redis on the Compose network. For host Vite or Vite preview, set `REDIS_URL` to a reachable Redis instance. The local browser workspace uses an HTTP-only cookie.
