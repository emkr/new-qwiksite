# Module Builder Requirements

## Starter scope

- Set up a Turborepo with one npm workspace app at `apps/module-builder`.
- Serve a minimal HTML page with Vite, CSS, and vanilla JavaScript.
- Run the app in its own Docker image through Docker Compose and make it available at http://localhost:5173.
- Allow local source edits to reach the running Vite dev server through a bind mount.
- Keep the Compose configuration open to additional services as they are needed.

## Planned workflows

- Module authors can create new reusable website modules, add modules to the available collection, and edit existing modules.
- Site builders can browse available modules in a user-facing section of the same app and add modules to their own sites.

Creating and editing module definitions happens in source files. The browser editor manages module instances and their field values. Publishing and site integration are future work.

## Module templates

Add one `*.module.html` file per module in `packages/modules/templates`. A module needs a unique lowercase slug `id` and a `label`. The optional `description` is available in the compiled catalog. Fields need a unique slug `name` within the module and a `label`. Use explicit closing tags.

```html
<module id="intro" label="Introduction">
  <field name="headline" label="Headline" required></field>
  <field name="alignment" type="select" label="Alignment" default="left">
    <choice value="left" label="Left"></choice>
    <choice value="center" label="Center"></choice>
  </field>
</module>
```

The field type defaults to `text`. Use `required` as a bare attribute. Supported field settings include `default`, `placeholder` on text-like controls, and `min`, `max`, and `step` on numeric controls. True/false defaults use `true` or `false`. A select default must match an available choice.

Use `type="checkbox"`, `type="radio"`, or `type="button-group"` with inline `<choice value="…" label="…"></choice>` elements. Radio and button groups save one choice value and take a field-level `default="…"`. Checkboxes save an array. Mark checked defaults with a bare `default` on each selected choice, or use a field-level default for one choice. In preview text, a checkbox binding displays the selected labels. Use `data-if` to hide its preview content when the selection is empty.

A `type="gallery"` field saves an ordered array of media-library image IDs. Bind it to an empty `<div>` or `<section>` with `data-gallery="field-name"`. Use `data-if="field-name"` to hide the container when the gallery is empty. Editors can reorder the selected images by dragging the grip or using its Up and Down arrow keys.

Vite compiles templates in Node when the catalog is requested during development and emits `module-catalog.json` during a production build. Reload the browser after editing templates in development. The browser reads the versioned catalog and creates native controls. The builder displays all modules and their editable fields on one page. The builder autosaves module instances and field values to Redis. Publishing to sites is future work.

Keep field layout in the module definition. The browser's editor renderer composes tabs, accordions, rows, and labeled field groups from the catalog. The module instance owns field values, settings, and preview updates. Workspace history manages edit snapshots independently of rendering and autosave.

## ACF field type review

| ACF category | Supported in the starter | Follow-on work |
| --- | --- | --- |
| Basic | Text, Text Area, Email, URL, Number, Range | Password handling |
| Choice | Select, True / False | Radio, Checkbox groups, Button Group |
| Content | | File, Image, Gallery, oEmbed, WYSIWYG require asset handling, embeds, or a richer editor |
| Picker | Color, Date, Date Time, Time | Google Map and Icon Picker need map or icon sources |
| Layout | Accordion, Tab, Repeater | Group, Flexible Content, and Clone |
| Relational | Link, Relationship | Page Link, Post Object, Taxonomy, and User need access to site data |

Source [Advanced Custom Fields field type documentation](https://www.advancedcustomfields.com/resources/#field-types).

## Module markup

Add a direct `<template>` child to a module to define reusable module HTML. Use `{{ field-name }}` in text or in supported attributes such as `href`, `title`, and `datetime`. Use `data-if="field-name"` to show an element while its true/false field is checked or its repeater, relationship, or date range has a value. A relationship loop uses `data-each="field-name"` and supplies the selected item’s `{{ label }}`.

```html
<template>
  <section class="rounded border p-4">
    <h3 class="text-xl font-semibold">{{ headline }}</h3>
    <p>Alignment: {{ alignment }}</p>
  </section>
</template>
```

The compiler validates bindings and supports common HTML elements for text and layout, plus links and time elements. The eye button replaces that module’s fields with an inline preview using its current values. The pencil button restores editing. Preview All shows the workspace in its current module order with the module headers and actions available. Back to editing restores each module’s previous view. The builder renders the compiled template with DOM nodes, validates the final link URLs, and adds noopener to links that open in a new tab. Publishing the rendered markup to sites is future work.

The shared source lives at `packages/modules/templates`. Docker mounts the same package into the builder container, and the builder imports the compiler as `@qwiksites/modules`. The builder uses the field definitions from the catalog.

## Editor groups and repeatable rows

Preview templates can expose dragging handles for spacing. Set `data-preview-padding="0 64"` on a content column to adjust the same internal padding on all four sides. Use `data-preview-padding="benefits-column 0 64"` for additional columns. Set `data-preview-gap="headline 0 48"` on an element to control the space above it, or `data-preview-layout-gap="columns 0 48"` on a grid to control the spacing between its items. The two numbers are the allowed minimum and maximum in pixels. Keep spacing names unique within each module.

Set device defaults on the `<module>` using space-separated `key=pixels` entries. The unnamed padding control uses the key `padding`. For example, `desktop-spacing="padding=48 headline=16" tablet-spacing="padding=32 headline=12" mobile-spacing="padding=20 headline=8"`. Omitted entries use the preview CSS. Saved overrides apply per instance and device. Reset spacing clears those overrides so the active device uses its template defaults again.

Enable column swapping with `column-swap` on the module and put a unique `data-layout-column="column-name"` on each movable child of the same preview grid. Unmarked children keep their slots. CSS defines the grid tracks and responsive stacking. Markup order is the default, and changes save per module instance and device. Text and image layouts can also use `column-swap="text-first"` or `column-swap="image-first"`.

- Use `<tabs>` with at least two labeled `<tab>` children to switch between groups of fields.
- Use `<accordion label="…">` to put optional fields behind a disclosure.
- Use `<repeater name="…" label="…">` with non-repeater child fields for editable rows. Use `row-title` to name a text child for collapsible row headings, `reorderable` for drag and arrow controls, and `duplicable` for row copying. Each row starts with the child field defaults. Use `data-each="repeater-name"` in the preview and bind the row fields inside that element. Inner row names take precedence over module-level names inside the repeated element.
- Add `<row>` entries inside a repeater to seed multiple starting rows. A row can override a child’s default with `<field name="…" default="…"></field>`. Newly added rows use the base field defaults.

The active catalog loads modules from `packages/modules/templates`. The previous examples are kept in `packages/modules/examples`. The Hero template uses a `data-carousel` container, repeated children marked `data-carousel-slide`, and a sibling marked `data-carousel-controls`. Bind arrows, dots, transition, and duration using the corresponding `data-carousel-*` attributes.

The library includes Announcement, Contact Panel, Event Schedule, FAQ, Pricing Plan, Team Directory, Testimonial, and Theme Settings. The FAQ demonstrates repeatable fields and Contact Panel shows an optional opening-hours accordion.

## Link and relationship fields

- Use `type="link"` with optional `<choice value="https://…" label="…"></choice>` children. Selecting a choice fills the editable title and URL. Templates bind them with `{{ field-name.title }}` and `{{ field-name.url }}`. The link popup also saves the new-tab setting as `{{ field-name.target }}` (`_blank` or `_self`).
- Use `type="relationship" source="modules"` to choose among other catalog modules, or supply inline `<choice>` records. The editor searches display labels and represents selections by their IDs. The Announcement module demonstrates both fields.
- The vanilla renderer accepts a `sources` map (arrays of `{ value, label }` choices) and optional `renderers` keyed by type. A renderer receives the field definition and `{ id, choices, renderField, registerFieldState }`. It returns a DOM node and calls `registerFieldState(node, { read, write })` to support workspace saving and restoration. It can use `renderField` to compose child controls. Link and repeater use this contract.

## Module editing and field rows

Use `<field-row>` around two related scalar or compound `<field>` elements. The builder places them side by side when space allows and stacks them on narrow screens. Event Schedule pairs the event date and time, plus the registration opening and closing date-times. Contact Panel pairs its opening and closing times. The editor provides its own controls for `date`, `date-range`, `time`, `datetime-local`, and `color`. Date ranges store two ISO dates separated by a slash (for example, `2027-02-19/2027-02-22`). Event Schedule uses an optional `date-range` field for additional dates.

Duplicate creates an independent module instance with the current field values. Drag a module by its header or use Move Up and Move Down to change instance order. Remove asks for confirmation and deletes only the selected instance. Removing the final instance keeps that module out of the saved workspace until it is added again. The plus in a module header inserts a new instance above it. Add Module at the bottom appends to the workspace. Both search the catalog and use template defaults. Edits and module arrangement are restored on reload for the same browser workspace.

## Workspace storage

Docker Compose runs a private Redis service with append-only persistence in the `workspace-data` named volume. The builder identifies each anonymous workspace by an opaque HTTP-only cookie. Browser profiles have separate workspaces. Clearing the cookie starts a new workspace. Account sign-in and cross-device sync are future work.

The Vite server owns the Redis connection and exposes a same-origin workspace endpoint. The browser sends snapshots of module order, duplicates, and field values, including repeaters, link settings, and relationships. A newer page save protects the workspace from stale writes from an older tab.

### Preview photography

Declare `type="image"` on a field and bind it with `<img data-image="field-name">`. An optional default points to a local WebP under `apps/module-builder/public/preview-media`. Use `default-title` and `default-alt` for the built-in image’s metadata. Static images can still use a local `src` and an `alt` attribute.

The editor’s media gallery supports JPEG, PNG, WebP, and GIF uploads up to 8 MB each. It stores image files and their title, alt text, caption, and description in the current Redis workspace. Module instances save the selected image ID. Title and alt text are used in the preview. Caption and description are available in the gallery.

The sample photos were generated with the built-in image tool for these fictional studio previews.

- `studio-throwing.webp` uses an editorial close-up of clay-covered hands shaping a pot on a wheel, with an indigo apron, warm clay, and side-window light.
- `studio-worktable.webp` uses an editorial view of a workshop table with vessels, clay tools, test tiles, and a cobalt-glazed bowl in afternoon light.
- `studio-entrance.webp` uses an architectural photograph style with an open cobalt door, pottery shelves, brick, and sunlit plaster.
