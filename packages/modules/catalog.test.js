import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileModule, loadCatalog } from './catalog.js';

test('compiles a nested group with three movable columns and a fixed slot', () => {
  const source = `<module id="sample" label="Sample" column-swap>
    <template><section class="preview-surface"><div class="grid">
      <div data-layout-column="first">First</div><div>Fixed</div>
      <div data-layout-column="middle">Middle</div><div data-layout-column="last">Last</div>
    </div></section></template></module>`;
  assert.deepEqual(compileModule(source).settings.layoutColumns, ['first', 'middle', 'last']);
  assert.throws(() => compileModule(source.replace('data-layout-column="last"', 'data-layout-column="middle"')), /uniquely named/);
  assert.throws(() => compileModule(source.replace('<div>Fixed</div>', '<div><span data-layout-column="nested">Fixed</span></div>')), /same parent/);
});

const template = (body) => `<module id="hero" label="Hero &amp; intro">${body}</module>`;

test('compiles settings and background surfaces from module markup', () => {
  const source = `<module id="sample" label="Sample" styles="body-font text-color" spacing
    background-default="#ffffff" background-label="Main"
    secondary-background-default="#123456" secondary-background-label="Side">
    <template><section><div data-style-surface="primary"></div><div data-style-surface="secondary"></div></section></template>
  </module>`;
  assert.deepEqual(compileModule(source).settings, {
    styles: ['body-font', 'text-color'],
    spacing: true,
    backgrounds: [
      { key: 'background', label: 'Main', default: '#ffffff' },
      { key: 'benefitsBackground', label: 'Side', default: '#123456' },
    ],
    hideInactiveSpacing: [],
  });
  assert.throws(() => compileModule(source.replace('data-style-surface="secondary"', '')), /split background/);
  assert.throws(() => compileModule(source.replace('#123456', 'invalid')), /default hex color/);
});

test('allows alignment on opted-in text and rich text fields', () => {
  const field = (attributes) => `<field name="message" label="Message" ${attributes}></field>`;
  assert.equal(compileModule(template(field('alignable'))).fields[0].alignable, true);
  assert.equal(compileModule(template(field('type="textarea" alignable'))).fields[0].alignable, true);
  assert.throws(() => compileModule(template(field('type="number" alignable'))), /Use alignable/);
  assert.throws(() => compileModule(template(field('type="textarea" format="bullets" alignable'))), /Use alignable/);
});

test('compiles per-device spacing defaults and validates declared bounds', () => {
  const body = '<template><section data-preview-layout-gap="columns 0 48">' +
    '<div data-preview-padding="0 64"><h2 data-preview-gap="headline 0 48">Heading</h2></div>' +
    '</section></template>';
  const source = template(body).replace('label="Hero &amp; intro"',
    'label="Hero &amp; intro" desktop-spacing="padding=48 columns=24" tablet-spacing="padding=32" mobile-spacing="padding=0 headline=12"');
  const [root] = compileModule(source).preview;
  assert.deepEqual(root.spacing[0].defaults, { desktop: 24 });
  assert.deepEqual(root.children[0].spacing[0].defaults, { desktop: 48, tablet: 32, mobile: 0 });
  assert.deepEqual(root.children[0].children[0].spacing[0].defaults, { mobile: 12 });
  assert.throws(() => compileModule(source.replace('padding=48', 'padding=65')), /between 0 and 64/);
  assert.throws(() => compileModule(source.replace('padding=48', 'unknown=10')), /declared preview spacing/);
  assert.throws(() => compileModule(source.replace('padding=48', 'padding=48 padding=40')), /Duplicate padding/);
});

test('compiles HTML entities, labels, constraints, choices and typed defaults', () => {
  const module = compileModule(template(`
    <field name="count" label="Count" type="number" required min="0" default="0"></field>
    <field name="visible" label="Visible" type="true-false" default="false"></field>
    <field name="size" label="Size" type="select" default="s">
      <choice label="Small" value="s"></choice>
    </field>
  `));
  assert.equal(module.label, 'Hero & intro');
  assert.deepEqual(module.fields, [
    { name: 'count', label: 'Count', type: 'number', required: true, min: 0, default: 0 },
    { name: 'visible', label: 'Visible', type: 'true-false', required: false, default: false },
    { name: 'size', label: 'Size', type: 'select', required: false, default: 's',
      options: [{ label: 'Small', value: 's' }] },
  ]);
});

test('reports invalid definitions with the template name', () => {
  const field = '<field name="hero" label="Hero"></field>';
  for (const [body, expected] of [
    [field + field, /example\.module\.html:1: Duplicate field/],
    ['<field name="hero" label="Hero" type="repeater"></field>', /Unsupported field/],
    ['<field name="hero" label="Hero" type="select"></field>', /at least one choice/],
    ['<field name="hero" label="Hero" type="number" min="2" default="1"></field>', /within the field bounds/],
    ['<field name="hero" label="Hero"/>', /explicit closing tag|trailing-solidus/],
    ['<script></script>', /Expected <field>/],
  ]) {
    assert.throws(() => compileModule(template(body), 'example.module.html'), expected);
  }
});

test('compiles multiple checkbox defaults and single radio and button-group defaults', () => {
  const choices = '<choice label="Small" value="s" default></choice><choice label="Large" value="l" default></choice>';
  const checkbox = `<field name="sizes" label="Sizes" type="checkbox">${choices}</field>`;
  assert.deepEqual(compileModule(template(checkbox)).fields[0].default, ['s', 'l']);
  assert.throws(() => compileModule(template(checkbox.replace('type="checkbox"', 'type="checkbox" default="s"'))), /either a field default or marked checkbox choices/);
  assert.throws(() => compileModule(template(checkbox.replace('value="l"', 'value="s"'))), /unique nonempty value/);
  for (const type of ['radio', 'button-group']) {
    const field = (value) => `<field name="size" label="Size" type="${type}" default="${value}">${choices.replaceAll(' default', '')}</field>`;
    assert.equal(compileModule(template(field('l'))).fields[0].default, 'l');
    assert.throws(() => compileModule(template(field('missing'))), /must match an inline choice/);
  }
});

test('rejects duplicate module IDs across files', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'qwiksites-catalog-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  await Promise.all(['a', 'b'].map((name) =>
    writeFile(join(directory, `${name}.module.html`), template(''))));
  await assert.rejects(loadCatalog(directory), /b\.module\.html: Duplicate module id "hero"/);
});

test('compiles HTML text, attribute and conditional bindings', () => {
  const module = compileModule(template(
    '<field name="link" label="Link" type="url"></field>' +
    '<field name="show" label="Show" type="true-false"></field>' +
    '<template><a class="p-4" href="{{ link }}" data-if="show">Go to {{ link }}</a></template>',
  ));
  assert.deepEqual(module.preview, [{
    tag: 'a',
    attributes: [{ name: 'class', parts: ['p-4'] }, { name: 'href', parts: ['', { field: 'link' }, ''] }],
    condition: 'show',
    children: [{ text: ['Go to ', { field: 'link' }, ''] }],
  }]);
});

test('binds an empty preview list to a textarea only', () => {
  const field = '<field name="benefits" label="Benefits" type="textarea"></field>';
  const list = '<template><ul data-lines="benefits"></ul></template>';
  assert.equal(compileModule(template(field + list)).preview[0].lines, 'benefits');
  assert.throws(() => compileModule(template(field.replace('textarea', 'text') + list)), /textarea field name/);
  assert.throws(() => compileModule(template(field + list.replace('</ul>', '<li>Item</li></ul>'))), /empty <ul>/);
});

test('compiles authored preview spacing limits and rejects invalid ranges', () => {
  const field = '<field name="message" label="Message"></field>';
  const markup = '<template><section data-preview-padding="0 64" data-preview-layout-gap="columns 0 48">' +
    '<h3 data-preview-gap="headline 4 40">{{ message }}</h3></section></template>';
  const [section] = compileModule(template(field + markup)).preview;
  assert.deepEqual(section.spacing, [
    { kind: 'padding', key: 'padding', min: 0, max: 64 },
    { kind: 'layoutGap', key: 'columns', min: 0, max: 48 },
  ]);
  assert.deepEqual(section.children[0].spacing, [{ kind: 'gap', key: 'headline', min: 4, max: 40 }]);
  assert.throws(() => compileModule(template(field + markup.replace('headline 4 40', 'headline 40 4'))), /increasing bounds/);
});

test('the archived examples scope padding to content columns', async () => {
  const { modules } = await loadCatalog(fileURLToPath(new URL('./examples/', import.meta.url)));
  const splitColumns = { faq: 'answers-column', pricing: 'benefits-column', theme: 'swatches-column' };
  for (const { id, preview } of modules) {
    const root = preview.find((node) => node.tag);
    assert.ok(!root.spacing?.some(({ kind }) => kind === 'padding'), id);
    const columns = root.children.filter((child) => child.spacing?.some(({ kind }) => kind === 'padding'));
    const keys = columns.flatMap((child) =>
      child.spacing.filter(({ kind }) => kind === 'padding').map(({ key }) => key));
    assert.deepEqual(keys, splitColumns[id] ? ['padding', splitColumns[id]] : ['padding'], id);
    assert.ok(columns.every((column) => !column.image), id);
  }
});

test('ships only the hero and compiles authored slide defaults and spacing controls', async () => {
  const { modules } = await loadCatalog();
  assert.deepEqual(modules.map(({ id }) => id), ['hero']);
  const [hero] = modules;
  assert.deepEqual(hero.editor.map(({ index }) => hero.fields[index].name), ['slides']);
  const [styles, sliderSettings] = hero.settingsTabs;
  assert.equal(styles.label, 'Styles');
  assert.deepEqual(hero.fields[styles.children[0].index].options.map(({ value }) => value),
    ['split', 'immersive', 'editorial', 'gallery', 'poster']);
  assert.equal(sliderSettings.label, 'Slider settings');
  assert.deepEqual(sliderSettings.children.filter(({ type }) => type === 'field-group').map(({ label }) => label),
    ['Motion', 'Navigation']);
  const fieldEntries = (entries) => entries.flatMap((entry) => entry.children ? fieldEntries(entry.children) : [entry]);
  assert.deepEqual(fieldEntries(sliderSettings.children)
    .map(({ index }) => hero.fields[index].name), ['transition', 'duration', 'gutter', 'arrows', 'dots', 'arrow-style', 'dot-style']);
  const slides = hero.fields.find(({ name }) => name === 'slides');
  assert.equal(slides.defaultRows.length, 3);
  assert.equal(slides.defaultRows[1].photo.id, 'stock-studio-entrance');
  assert.equal(slides.defaultRows[2].action, 'https://example.com/membership');
  const [surface] = hero.preview.filter(({ tag }) => tag);
  const frame = surface.children.find(({ tag }) => tag);
  assert.deepEqual(surface.spacing[0].defaults, { desktop: 28, tablet: 16, mobile: 0 });
  const controls = frame.children.find((node) => node.attributes?.some(({ name }) => name === 'data-carousel-controls'));
  assert.equal(controls.spacing[0].key, 'controls');
  const navigation = controls.children.find(({ tag }) => tag);
  assert.deepEqual(navigation.spacing.map(({ kind, key }) => [kind, key]),
    [['gap', 'divider'], ['layoutGap', 'navigation']]);
  assert.deepEqual(navigation.children.flatMap((child) => child.spacing?.map(({ key }) => key) ?? []), ['dots', 'arrows']);
  const stage = frame.children.find((node) => node.attributes?.some(({ name }) => name === 'data-carousel'));
  const slide = stage.children.find(({ repeat }) => repeat === 'slides');
  const copy = slide.children.find(({ tag }) => tag === 'div');
  assert.deepEqual(copy.children.flatMap((child) => child.spacing?.map(({ key }) => key) ?? []),
    ['headline-to-description', 'description-to-button']);
});

test('compiles image fields and restricts bound sources to image fields', () => {
  const field = '<field name="photo" label="Photo" type="image" default="preview-media/studio.webp" default-alt="The studio"></field>';
  const markup = '<template><img data-image="photo"></template>';
  const module = compileModule(template(field + markup));
  assert.deepEqual(module.fields[0].default, { id: 'stock-studio', title: 'Photo', alt: 'The studio' });
  assert.equal(module.preview[0].image, 'photo');
  assert.throws(() => compileModule(template(field + markup.replace('photo', 'missing'))), /data-image needs/);
  assert.throws(() => compileModule(template(field.replace('preview-media/studio.webp', 'https://example.invalid/a.webp') + markup)), /local preview-media/);
});

test('rejects unknown field bindings and unsupported preview markup', () => {
  for (const [markup, expected] of [
    ['<p>{{ unknown }}</p>', /Unknown field binding/],
    ['<p>{{ unknown</p>', /Unclosed field binding/],
    ['<p data-if="unknown">Text</p>', /needs a true-false, repeater, relationship, date-range, checkbox, or gallery field/],
    ['<script></script>', /Unsupported preview element/],
    ['<a onclick="anything()">Link</a>', /Unsupported preview attribute/],
  ]) {
    assert.throws(() => compileModule(template(`<template>${markup}</template>`)), expected);
  }
});

test('binds a gallery field to an empty preview container', () => {
  const field = '<field name="photos" label="Photos" type="gallery"></field>';
  const markup = '<template><section data-if="photos" data-gallery="photos"></section></template>';
  const module = compileModule(template(field + markup));
  assert.equal(module.fields[0].type, 'gallery');
  assert.equal(module.preview[0].gallery, 'photos');
  assert.throws(() => compileModule(template(field + markup.replace('</section>', '<p>Images</p></section>'))), /data-gallery needs an empty/);
  const withoutCondition = markup.replace(' data-if="photos"', '');
  assert.throws(() => compileModule(template(field.replace('type="gallery"', 'type="text"') + withoutCondition)), /a gallery field name/);
});

test('binds an optional date range in preview markup', () => {
  const module = compileModule(template(
    '<field name="dates" label="Dates" type="date-range"></field>' +
    '<template><p data-if="dates">{{ dates }}</p></template>',
  ));
  assert.equal(module.fields[0].type, 'date-range');
  assert.equal(module.preview[0].condition, 'dates');
});

test('compiles editor tabs and accordion groups with repeatable preview rows', () => {
  const module = compileModule(template(
    '<tabs><tab label="Basics"><field name="title" label="Title"></field></tab>' +
    '<tab label="Options"><field name="visible" label="Visible" type="true-false"></field></tab></tabs>' +
    '<accordion label="Entries"><repeater name="entries" label="Entries">' +
    '<field name="title" label="Entry name"></field></repeater></accordion>' +
    '<template><details data-each="entries"><summary>{{ title }}</summary></details></template>',
  ));
  assert.deepEqual(module.editor.map(({ type }) => type), ['tabs', 'accordion']);
  assert.equal(module.fields[2].fields[0].name, 'title');
  assert.equal(module.preview[0].repeat, 'entries');
  assert.equal(module.preview[0].children[0].children[0].text[1].field, 'title');
});

test('rejects invalid editor grouping and repeater bindings', () => {
  const field = '<field name="title" label="Title"></field>';
  assert.throws(() => compileModule(template(`<tabs><tab label="One">${field}</tab></tabs>`)), /at least two/);
  assert.throws(() => compileModule(template(`<accordion label="Options">${field}</accordion>${field}`)), /Duplicate field/);
  assert.throws(() => compileModule(template(`${field}<template><p data-each="title"></p></template>`)), /needs a repeater/);
});

test('compiles catalog relationships and link choices with structured bindings', () => {
  const module = compileModule(template(
    '<field name="related" label="Related" type="relationship" source="modules"></field>' +
    '<field name="target" label="Target" type="link" default="https://example.com/">' +
    '<choice value="https://example.com/" label="Home"></choice></field>' +
    '<template><a href="{{ target.url }}" target="{{ target.target }}" rel="noopener">{{ target.title }}</a></template>',
  ));
  assert.equal(module.fields[0].source, 'modules');
  assert.deepEqual(module.fields[1].options, [{ value: 'https://example.com/', label: 'Home' }]);
  assert.deepEqual(module.preview[0].attributes[0].parts[1], { field: 'target', property: 'url' });
  assert.deepEqual(module.preview[0].attributes[1].parts[1], { field: 'target', property: 'target' });
  assert.deepEqual(module.preview[0].children[0].text[1], { field: 'target', property: 'title' });
});

test('rejects invalid relationship sources and link references', () => {
  assert.throws(() => compileModule(template(
    '<field name="related" label="Related" type="relationship" source="unknown"></field>',
  )), /source="modules"/);
  assert.throws(() => compileModule(template(
    '<field name="target" label="Target" type="link"><choice value="relative" label="Bad"></choice></field>',
  )), /absolute HTTP/);
  assert.throws(() => compileModule(template(
    '<field name="target" label="Target" type="link"></field><template>{{ target.id }}</template>',
  )), /Unknown field binding/);
});

test('keeps paired fields together inside editor groups', () => {
  const pair = '<field-row><field name="open" label="Open" type="time"></field>' +
    '<field name="close" label="Close" type="time"></field></field-row>';
  const module = compileModule(template(`<accordion label="Hours">${pair}</accordion>`));
  assert.deepEqual(module.editor[0].children, [{
    type: 'row',
    children: [{ type: 'field', index: 0 }, { type: 'field', index: 1 }],
  }]);
  assert.deepEqual(module.fields.map(({ name }) => name), ['open', 'close']);
  assert.throws(() => compileModule(template('<field-row></field-row>')), /exactly two field children/);
});

test('accepts only text child fields as repeater row titles', () => {
  const children = '<field name="question" label="Question"></field><field name="rank" label="Rank" type="number"></field>';
  const make = (name) => template(`<repeater name="questions" label="Questions" row-title="${name}">${children}</repeater>`);
  assert.equal(compileModule(make('question')).fields[0].rowTitle, 'question');
  assert.throws(() => compileModule(make('rank')), /row-title must name a text or textarea child field/);
  assert.throws(() => compileModule(make('missing')), /row-title must name a text or textarea child field/);
});

test('compiles opt-in row duplication alongside reordering', () => {
  const module = compileModule(template(
    '<repeater name="members" label="Members" row-title="person" reorderable duplicable>' +
    '<field name="person" label="Name"></field></repeater>',
  ));
  assert.equal(module.fields[0].reorderable, true);
  assert.equal(module.fields[0].duplicable, true);
});

test('validates literal template URLs while preserving relative links and bindings', () => {
  const preview = (value) => template(`<template><a href="${value}">More</a></template>`);
  assert.doesNotThrow(() => compileModule(preview('/contact')));
  assert.doesNotThrow(() => compileModule(preview('mailto:hello@example.com')));
  assert.throws(() => compileModule(preview('ftp://example.com/contact')), /literal href/);
});

test('compiles relationship labels and optional lists for module previews', () => {
  const module = compileModule(template(
    '<field name="related" label="Related modules" type="relationship" source="modules"></field>' +
    '<template><ul data-if="related"><li data-each="related">{{ label }}</li></ul></template>',
  ));
  const [list] = module.preview;
  assert.equal(list.condition, 'related');
  assert.equal(list.children[0].repeat, 'related');
  assert.deepEqual(list.children[0].children[0].text[1], { field: 'label' });
});

test('compiles preview photos with local assets and authored alternative text', () => {
  const photo = compileModule(template('<template><img src="preview-media/studio.webp" alt="Ceramics studio"></template>'));
  assert.equal(photo.preview[0].tag, 'img');
  assert.deepEqual(photo.preview[0].attributes, [
    { name: 'src', parts: ['preview-media/studio.webp'] },
    { name: 'alt', parts: ['Ceramics studio'] },
  ]);
  for (const image of [
    '<img src="https://example.com/studio.webp" alt="">',
    '<img src="preview-media/../studio.webp" alt="">',
    '<img src="preview-media/studio.webp">',
  ]) {
    assert.throws(() => compileModule(template(`<template>${image}</template>`)), /local preview-media WebP source and an alt attribute/);
  }
});
