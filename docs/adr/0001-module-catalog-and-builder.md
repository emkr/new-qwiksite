# ADR 0001: Compile module templates into the builder catalog

Status: Accepted

## Context

QwikSites needs reusable website modules with editable content, live previews, and multiple independently editable instances. The module builder runs in the browser using HTML, CSS, and vanilla JavaScript. Module definitions live in source control.

## Decision

Use declarative `.module.html` definitions as the source for each module's fields, defaults, editor layout, settings, style presets, and preview markup. Compile those definitions in Node and deliver them to the builder as a versioned JSON catalog. Save workspace instances and uploaded media through separate same-origin endpoints backed by Redis.

## Catalog and rendering flow

1. [`loadCatalog()`](../../packages/modules/catalog.js) discovers `.module.html` files at the root of `packages/modules/templates` and one directory below it. It compiles and validates each definition, rejects duplicate IDs, and returns `{ version: 1, modules }`. Each module includes `id`, `label`, `description`, `fields`, `editor`, `preview`, and `settings`, with `settingsTabs` and `moduleStyles` where declared. `preview` is structured markup with validated bindings.
2. The [Vite catalog plugin](../../apps/module-builder/vite.config.js) serves the catalog at `<base>/module-catalog.json` in development and emits that file at build time. Reload the builder after editing a development template. Rebuild to update the production catalog.
3. The [builder](../../apps/module-builder/src/main.js) fetches the catalog and workspace concurrently. It restores saved instances and their order by matching each instance's module ID to a catalog definition. It adds a default instance for each catalog module that has no saved instance and has not been marked removed. Add Module uses the same catalog to create instances.
4. The [editor renderer](../../apps/module-builder/src/module-editor.js) builds controls from the catalog's editor layout and field definitions. The [preview renderer](../../apps/module-builder/src/module-preview.js) creates DOM nodes from compiled markup and current instance values. The builder applies appearance settings and mounts behaviors such as the carousel from markers in the rendered DOM.

## Workspace and media APIs

- `GET <base>/api/workspace` opens or restores the browser's workspace using an HTTP-only cookie and returns `{ generation, modules, removed }`. `POST` saves a snapshot containing the generation, revision, module instances, and removed IDs. Redis checks the generation and revision to guard against stale writes. [Workspace API](../../apps/module-builder/workspace-api.js)
- `<base>/api/media` manages the workspace media library and serves uploaded images. Image fields reference uploaded images by ID. Built-in preview images can ship as static assets. [Media API](../../apps/module-builder/media-api.js)
- Workspace and media endpoints run in Vite development and preview. The built catalog can be served as a static asset. A deployment that needs saved workspaces and uploads also needs the API runtime and Redis.

## Adding or changing a module

Create `packages/modules/templates/<id>/<id>.module.html` and use a unique module ID and stable field names. Add any module-specific CSS in the same directory. The builder automatically discovers the catalog entry and imports CSS from module subdirectories. For supported fields, layout, and markup, see [requirements.md](../../requirements.md). Keep example-only definitions under `packages/modules/examples`.

Build one module at a time. Define its fields and preview bindings, then decide where editors can control spacing and appearance:

- Use `data-preview-padding` for container padding, `data-preview-gap` for space above an element, and `data-preview-layout-gap` for space between items in a layout. Define ranges and unique spacing keys. Use `desktop-spacing`, `tablet-spacing`, and `mobile-spacing` to supply device-specific defaults where needed.
- Define whole-module presets with `<modulestyle>` and a default preset where applicable. For individual elements that need editable styles, declare the relevant fields or settings and bind them to the corresponding preview elements. Hero's arrow and dot styles show how to expose element-level options with `button-group` settings.

[Hero](../../packages/modules/templates/hero/hero.module.html) demonstrates the contract. Its `slides` repeater defines editable rows with text, an image, a link, and colors. The preview expands those rows with `data-each="slides"`. The carousel markers connect the resulting DOM to the shared carousel code, and the module style and settings supply presentation and navigation options.

Module definitions and saved values can evolve independently as long as the builder can map IDs and field names. Review existing workspace compatibility before renaming either. Extend the compiler and browser renderer together when a module needs a new field type or preview behavior. Run `npm test` from the root to check compilation and Vite routing.
