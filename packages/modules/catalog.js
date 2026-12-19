import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFragment } from 'parse5';
import { compileMarkup } from './markup.js';
import { isLinkUrl } from './link-url.js';

const keyPattern = /^[a-z][a-z0-9-]*$/;
const fieldTypes = new Set([
  'text', 'textarea', 'email', 'url', 'number', 'range',
  'color', 'date', 'date-range', 'datetime-local', 'time', 'select', 'checkbox', 'radio', 'button-group',
  'true-false', 'relationship', 'link', 'image', 'gallery',
]);
const numericTypes = new Set(['number', 'range']);
const choiceTypes = new Set(['select', 'checkbox', 'radio', 'button-group', 'relationship', 'link']);

function elements(parent) {
  return parent.childNodes.filter((node) =>
    node.nodeName !== '#comment' &&
    (node.nodeName !== '#text' || node.value.trim() !== ''));
}

function readTag(node, tag, allowed, fail) {
  if (node?.tagName !== tag || !node.sourceCodeLocation?.endTag) {
    fail(`Expected <${tag}> with an explicit closing tag.`, node);
  }
  for (const { name } of node.attrs) {
    if (!allowed.includes(name)) fail(`Unknown <${tag}> attribute "${name}".`, node);
  }
  return Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
}

function readField(node, fail, canRepeat = true) {
  if (node.tagName === 'repeater' && canRepeat) {
    const { name, label, 'row-title': rowTitle, 'item-label': itemLabel,
      'single-open': singleOpen, 'row-split': rowSplit, 'hide-label': hideLabel, 'stack-fields': stackFields,
      'row-colors': rowColors, reorderable, duplicable } = readTag(node, 'repeater',
      ['name', 'label', 'row-title', 'item-label', 'single-open', 'row-split', 'hide-label', 'stack-fields',
        'row-colors', 'reorderable', 'duplicable'], fail);
    if (!keyPattern.test(name ?? '') || !label?.trim()) {
      fail('A repeater needs a lowercase slug name and a label.', node);
    }
    const children = elements(node);
    const definitions = children.filter((child) => child.tagName !== 'row');
    const fields = readFields(definitions, fail, false);
    if (!fields.length) fail('A repeater needs at least one field.', node);
    const colorFields = rowColors?.trim().split(/\s+/);
    if (colorFields && (new Set(colorFields).size !== colorFields.length ||
        colorFields.some((name) => !fields.some((field) => field.name === name && field.type === 'color')))) {
      fail('Repeater row-colors must name unique color fields.', node);
    }
    if (rowTitle !== undefined && !fields.some((field) => field.name === rowTitle && ['text', 'textarea'].includes(field.type))) {
      fail('A repeater row-title must name a text or textarea child field.', node);
    }
    if (singleOpen !== undefined && rowTitle === undefined) fail('Use row-title with single-open.', node);
    if (itemLabel !== undefined && !itemLabel.trim()) fail('A repeater item-label must contain text.', node);
    if (stackFields !== undefined && rowSplit !== undefined) fail('Use either stack-fields or row-split.', node);
    const split = Number(rowSplit);
    if (rowSplit !== undefined && (!Number.isInteger(split) || split < 1 || split >= fields.length)) {
      fail('A repeater row-split must identify a position between fields.', node);
    }
    for (const [attribute, value] of Object.entries({ reorderable, duplicable, 'single-open': singleOpen, 'hide-label': hideLabel, 'stack-fields': stackFields })) {
      if (value !== undefined && value !== '') {
        fail(`Use ${attribute} as a bare attribute, or omit it.`, node);
      }
    }
    const defaultRows = children.filter((child) => child.tagName === 'row').map((row) => {
      readTag(row, 'row', [], fail);
      const overrides = new Map();
      for (const override of elements(row)) {
        const attrs = readTag(override, 'field', ['name', 'default', 'default-title', 'default-alt'], fail);
        const index = fields.findIndex(({ name }) => name === attrs.name);
        if (index < 0 || attrs.default === undefined || overrides.has(attrs.name) || elements(override).length) {
          fail('A starting row needs unique field overrides with a default and no child content.', override);
        }
        const base = definitions[index];
        const merged = { ...Object.fromEntries(base.attrs.map(({ name, value }) => [name, value])), ...attrs };
        const field = readField({ ...base, attrs: Object.entries(merged).map(([name, value]) => ({ name, value })) }, fail, false);
        overrides.set(field.name, field.default);
      }
      return Object.fromEntries(overrides);
    });
    return {
      name, label, type: 'repeater', fields,
      ...(defaultRows.length ? { defaultRows } : {}),
      ...(rowTitle === undefined ? {} : { rowTitle }),
      ...(itemLabel === undefined ? {} : { itemLabel: itemLabel.trim() }),
      ...(singleOpen === undefined ? {} : { singleOpen: true }),
      ...(hideLabel === undefined ? {} : { hideLabel: true }),
      ...(stackFields === undefined ? {} : { stackFields: true }),
      ...(rowSplit === undefined ? {} : { rowSplit: split }),
      ...(colorFields && { rowColors: colorFields }),
      ...(reorderable === undefined ? {} : { reorderable: true }),
      ...(duplicable === undefined ? {} : { duplicable: true }),
    };
  }
  const attrs = readTag(node, 'field', [
    'name', 'type', 'label', 'required', 'default', 'placeholder', 'min', 'max', 'step', 'source', 'format',
    'default-alt', 'default-title', 'alignable', 'presentation', 'inherit-color',
  ], fail);
  const { name, label, type = 'text' } = attrs;
  if (!keyPattern.test(name ?? '') || !label?.trim()) {
    fail('A field needs a lowercase slug name and a label.', node);
  }
  if (!fieldTypes.has(type)) fail(`Unsupported field type "${type}".`, node);
  if (attrs.required !== undefined && attrs.required !== '') {
    fail('Use required as a bare attribute, or omit it.', node);
  }

  const field = { name, label, type, required: attrs.required !== undefined };
  if (attrs['inherit-color'] !== undefined) {
    if (type !== 'color' || attrs['inherit-color'] !== '' || field.required) {
      fail('Use inherit-color as a bare attribute on optional color fields.', node);
    }
    field.inheritColor = true;
  }
  if (attrs.presentation !== undefined) {
    if (type !== 'button-group' || attrs.presentation !== 'style-picker') {
      fail('Use presentation="style-picker" on a button-group field.', node);
    }
    field.presentation = 'module-styles';
  }
  if (attrs.alignable !== undefined) {
    if (attrs.alignable !== '' || !['text', 'textarea'].includes(type) || attrs.format === 'bullets') {
      fail('Use alignable as a bare attribute on text or standard textarea fields.', node);
    }
    field.alignable = true;
  }
  if (attrs['default-alt'] !== undefined || attrs['default-title'] !== undefined) {
    if (type !== 'image' || !attrs.default) fail('Image metadata needs an image field with a default.', node);
  }
  if (attrs.format !== undefined) {
    if (type !== 'textarea' || attrs.format !== 'bullets') {
      fail('Use format="bullets" on a textarea field.', node);
    }
    field.format = attrs.format;
  }
  const children = elements(node);
  if (attrs.source !== undefined) {
    if (type !== 'relationship' || attrs.source !== 'modules' || children.length) {
      fail('Use source="modules" on a relationship field with no inline choices.', node);
    }
    field.source = attrs.source;
  }
  if (choiceTypes.has(type)) {
    const values = new Set();
    const checked = [];
    field.options = children.map((option) => {
      const { value, label, default: selected } = readTag(option, 'choice',
        type === 'checkbox' ? ['value', 'label', 'default'] : ['value', 'label'], fail);
      if (!value?.trim() || !label?.trim() || elements(option).length || values.has(value)) {
        fail('A choice needs a unique nonempty value, a label, and an empty body.', option);
      }
      if (type === 'link' && !isLinkUrl(value)) {
        fail('A link choice needs an absolute HTTP, HTTPS, mailto, or tel URL.', option);
      }
      if (selected !== undefined) {
        if (selected !== '') fail('Use default as a bare attribute on a checkbox choice.', option);
        checked.push(value);
      }
      values.add(value);
      return { value, label };
    });
    if (!values.size && type !== 'link' && !field.source) {
      fail(`A ${type} needs at least one choice or a supported source.`, node);
    }
    if (attrs.default !== undefined && !values.has(attrs.default)) {
      fail('Field default must match an inline choice value.', node);
    }
    if (type === 'checkbox') {
      if (checked.length && attrs.default !== undefined) {
        fail('Use either a field default or marked checkbox choices.', node);
      }
      field.default = attrs.default === undefined ? checked : [attrs.default];
    }
  } else if (children.length) {
    fail('Choice tags require a select, checkbox, radio, button-group, relationship, or link field.', children[0]);
  }

  if (attrs.placeholder !== undefined) {
    if (!['text', 'textarea', 'email', 'url', 'number'].includes(type)) {
      fail(`Placeholder is unavailable for "${type}".`, node);
    }
    field.placeholder = attrs.placeholder;
  }

  for (const key of ['min', 'max', 'step']) {
    if (attrs[key] === undefined) continue;
    const value = Number(attrs[key]);
    if (!numericTypes.has(type) || !attrs[key].trim() || !Number.isFinite(value) ||
        (key === 'step' && value <= 0)) {
      fail(`Invalid "${key}" for field type "${type}".`, node);
    }
    field[key] = value;
  }
  if (field.min > field.max) fail('Field min must be at most max.', node);

  if (attrs.default !== undefined && type !== 'checkbox') {
    if (type === 'gallery') fail('Gallery selections start empty. Choose images in the editor.', node);
    field.default = attrs.default;
    if (type === 'image') {
      const match = /^preview-media\/([a-z0-9][a-z0-9-]{0,75})\.webp$/.exec(attrs.default);
      if (!match) fail('Image defaults need a local preview-media WebP source.', node);
      field.default = { id: `stock-${match[1]}`, title: attrs['default-title'] ?? label, alt: attrs['default-alt'] ?? '' };
    }
    if (type === 'true-false') {
      if (!['true', 'false'].includes(attrs.default)) {
        fail('A true-false default must be true or false.', node);
      }
      field.default = attrs.default === 'true';
    }
    if (numericTypes.has(type)) {
      const value = Number(attrs.default);
      const min = field.min ?? (type === 'range' ? 0 : -Infinity);
      const max = field.max ?? (type === 'range' ? 100 : Infinity);
      if (!attrs.default.trim() || !Number.isFinite(value) || value < min || value > max) {
        fail('Numeric default must be a finite number within the field bounds.', node);
      }
      field.default = value;
    }
  }
  return field;
}

function readFields(nodes, fail, canRepeat) {
  const names = new Set();
  return nodes.map((node) => {
    const field = readField(node, fail, canRepeat);
    if (names.has(field.name)) fail(`Duplicate field name "${field.name}".`, node);
    names.add(field.name);
    return field;
  });
}

function readEditor(nodes, fail) {
  const fieldNodes = [];
  function group(node, type) {
    const { label } = readTag(node, type, ['label'], fail);
    if (!label?.trim()) fail(`A ${type} needs a label.`, node);
    const children = elements(node);
    if (!children.length) fail(`A ${type} needs at least one field.`, node);
    return { type, label, children: children.map(readEntry) };
  }

  function fieldReference(node) {
    fieldNodes.push(node);
    return { type: 'field', index: fieldNodes.length - 1 };
  }

  function readEntry(node) {
    if (node.tagName === 'field-row') {
      readTag(node, 'field-row', [], fail);
      const fields = elements(node);
      if (fields.length !== 2 || fields.some((field) => field.tagName !== 'field')) {
        fail('A field-row needs exactly two field children.', node);
      }
      return { type: 'row', children: fields.map(fieldReference) };
    }
    if (node.tagName === 'field-group') return group(node, 'field-group');
    if (node.tagName === 'accordion') return group(node, 'accordion');
    if (node.tagName !== 'tabs') return fieldReference(node);
    readTag(node, 'tabs', [], fail);
    const tabs = elements(node).map((tab) => group(tab, 'tab'));
    if (tabs.length < 2) fail('Tabs need at least two tab panels.', node);
    return { type: 'tabs', tabs };
  }
  const editor = [];
  const settingsTabs = [];
  for (const node of nodes) {
    if (node.tagName === 'settings-tab') settingsTabs.push(group(node, 'settings-tab'));
    else editor.push(readEntry(node));
  }
  return { fields: readFields(fieldNodes, fail, true), editor, settingsTabs };
}

function readSpacingDefaults(attrs, preview, fail, module) {
  const definitions = new Map();
  function collect(nodes) {
    for (const node of nodes) {
      for (const definition of node.spacing ?? []) definitions.set(definition.key, definition);
      if (node.children) collect(node.children);
    }
  }
  collect(preview);
  for (const device of ['desktop', 'tablet', 'mobile']) {
    const attribute = `${device}-spacing`;
    if (attrs[attribute] === undefined) continue;
    for (const entry of attrs[attribute].trim().split(/\s+/)) {
      const match = /^([a-z][a-z0-9-]*)=(\d{1,3})$/.exec(entry);
      const definition = match && definitions.get(match[1]);
      if (!definition) fail(`Use spacing-key=pixels for a declared preview spacing control in ${attribute}.`, module);
      const value = Number(match[2]);
      if (value < definition.min || value > definition.max) {
        fail(`${definition.key} in ${attribute} must be between ${definition.min} and ${definition.max} pixels.`, module);
      }
      const defaults = definition.defaults ??= {};
      if (Object.hasOwn(defaults, device)) fail(`Duplicate ${definition.key} in ${attribute}.`, module);
      defaults[device] = value;
    }
  }
}

export function compileModule(source, filename = 'template') {
  function fail(message, node) {
    const location = node?.sourceCodeLocation;
    const line = location?.startLine ?? 1;
    throw new Error(`${filename}:${line}: ${message}`);
  }

  const document = parseFragment(source, {
    sourceCodeLocationInfo: true,
    onParseError(error) {
      throw new Error(`${filename}:${error.startLine}: ${error.code}`);
    },
  });
  const nodes = elements(document);
  const [module] = nodes;
  if (nodes.length !== 1) fail('Expected exactly one top-level module.', nodes[1]);
  const attrs = readTag(module, 'module', [
    'id', 'label', 'description', 'styles', 'spacing', 'hide-inactive-spacing',
    'background-default', 'background-label', 'secondary-background-default', 'secondary-background-label',
    'desktop-spacing', 'tablet-spacing', 'mobile-spacing',
    'column-swap',
  ], fail);
  const { id, label, description } = attrs;
  if (!keyPattern.test(id ?? '') || !label?.trim()) {
    fail('A module needs a lowercase slug id and a label.', module);
  }

  const children = elements(module);
  const templates = children.filter((node) => node.tagName === 'template');
  if (templates.length > 1) fail('Expected at most one preview template.', templates[1]);
  const styleNodes = children.filter((node) => node.tagName === 'modulestyle');
  const { fields, editor, settingsTabs } = readEditor(children.filter((node) =>
    !['template', 'modulestyle'].includes(node.tagName)), fail);
  const styleIds = new Set();
  let defaultStyle;
  const moduleStyles = styleNodes.map((node) => {
    const style = readTag(node, 'modulestyle', ['id', 'label', 'preview', 'description', 'transition', 'duration', 'default'], fail);
    const { id, label, transition } = style;
    const duration = Number(style.duration);
    if (!keyPattern.test(id ?? '') || !label?.trim() || styleIds.has(id) || elements(node).length) {
      fail('A modulestyle needs a unique lowercase id, a label, and no child elements.', node);
    }
    if (transition !== undefined && (transition === 'style' ||
        !fields.some(({ name, options }) => name === 'transition' && options?.some(({ value }) => value === transition)))) {
      fail('A modulestyle transition must match an explicit transition choice.', node);
    }
    if (style.duration !== undefined && (!Number.isInteger(duration) || duration < 180 || duration > 800)) {
      fail('A modulestyle duration must be between 180 and 800 ms.', node);
    }
    if (style.default !== undefined) {
      if (style.default !== '' || defaultStyle) fail('Mark at most one modulestyle with a bare default attribute.', node);
      defaultStyle = id;
    }
    if (style.preview !== undefined && !['split', 'cover', 'stack', 'image-first', 'poster'].includes(style.preview)) {
      fail('A modulestyle preview must be split, cover, stack, image-first, or poster.', node);
    }
    styleIds.add(id);
    return { id, label: label.trim(), preview: style.preview, description: style.description?.trim(), transition, duration: style.duration === undefined ? undefined : duration };
  });
  if (moduleStyles.length) {
    const name = `${id}-style`;
    if (fields.some((field) => field.name === name)) fail(`Modulestyle declarations generate the ${name} field.`, module);
    let stylesTab = settingsTabs.find(({ label }) => label === 'Styles');
    if (!stylesTab) {
      stylesTab = { type: 'settings-tab', label: 'Styles', children: [] };
      settingsTabs.unshift(stylesTab);
    }
    stylesTab.children.unshift({ type: 'field', index: fields.length });
    fields.push({ name, label: `${label} style`, type: 'button-group', presentation: 'module-styles', default: defaultStyle ?? moduleStyles[0].id,
      options: moduleStyles.map(({ id, label, preview, description }) => ({ value: id, label, preview, description })) });
  }
  const preview = compileMarkup(templates[0], fields, fail);
  readSpacingDefaults(attrs, preview, fail, module);
  const columnSwap = attrs['column-swap'];
  let layoutColumns;
  if (columnSwap !== undefined) {
    const groups = [];
    function findColumns(nodes, dynamic = false) {
      for (const node of nodes) {
        const children = node.children ?? [];
        const conditional = dynamic || Boolean(node.condition || node.repeat);
        const columns = children.flatMap((child) => {
          const id = child.attributes?.find(({ name }) => name === 'data-layout-column')?.parts[0];
          if (!id) return [];
          if (conditional || child.condition || child.repeat) {
            fail('Movable columns must remain present in the preview.', module);
          }
          return [id];
        });
        if (columns.length) groups.push(columns);
        findColumns(children, conditional);
      }
    }
    findColumns(preview);
    [layoutColumns] = groups;
    if (groups.length !== 1 || layoutColumns.length < 2 || new Set(layoutColumns).size !== layoutColumns.length) {
      fail('Column swapping needs at least two uniquely named layout columns with the same parent.', module);
    }
    if (columnSwap && (!['text-first', 'image-first'].includes(columnSwap) ||
        layoutColumns.length !== 2 || !layoutColumns.includes('text') || !layoutColumns.includes('image'))) {
      fail('Use a bare column-swap attribute, or a text-first or image-first default for a text and image pair.', module);
    }
  }
  const styles = attrs.styles?.trim().split(/\s+/) ?? [];
  if (styles.some((style) => !['heading-font', 'body-font', 'text-color'].includes(style))) {
    fail('Use heading-font, body-font, or text-color in module styles.', module);
  }
  if (attrs.spacing !== undefined && attrs.spacing !== '') fail('Use spacing as a bare attribute.', module);
  const backgrounds = [];
  for (const [prefix, key] of [['background', 'background'], ['secondary-background', 'benefitsBackground']]) {
    const color = attrs[`${prefix}-default`];
    const name = attrs[`${prefix}-label`];
    if (color === undefined && name === undefined) continue;
    if (!/^#[\da-f]{6}$/i.test(color ?? '') || (name !== undefined && !name.trim())) {
      fail('A module background needs a six-digit default hex color and an optional label.', module);
    }
    backgrounds.push({ key, label: name ?? 'Background', default: color });
  }
  const surfaces = preview.flatMap((node) => node.children ?? [])
    .flatMap((node) => (node.attributes ?? []).filter(({ name }) => name === 'data-style-surface'))
    .map(({ parts }) => parts[0]);
  if ((backgrounds.some(({ key }) => key === 'benefitsBackground') || surfaces.length) &&
      (backgrounds.length !== 2 || surfaces.length !== 2 || !surfaces.includes('primary') || !surfaces.includes('secondary'))) {
    fail('A split background needs two declarations and primary and secondary preview surfaces.', module);
  }
  const hideInactiveSpacing = attrs['hide-inactive-spacing']?.trim().split(/\s+/) ?? [];
  if (hideInactiveSpacing.length && (attrs.spacing === undefined || hideInactiveSpacing.some((key) => !keyPattern.test(key)))) {
    fail('List spacing keys in hide-inactive-spacing on a module with spacing enabled.', module);
  }
  const settings = { styles, backgrounds, spacing: attrs.spacing !== undefined, hideInactiveSpacing,
    ...(layoutColumns && { layoutColumns }), ...(columnSwap && { columnSwap }) };
  return { id, label, description, fields, editor, preview, settings,
    ...(settingsTabs.length && { settingsTabs }), ...(moduleStyles.length && { moduleStyles }) };
}

export async function loadCatalog(directory = fileURLToPath(new URL('./templates/', import.meta.url))) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.filter((entry) => entry.isDirectory()).map(async ({ name }) => {
    const files = await readdir(join(directory, name), { withFileTypes: true });
    return files.filter((file) => file.isFile() && file.name.endsWith('.module.html')).map((file) => join(name, file.name));
  }));
  const filenames = [
    ...entries.filter((entry) => entry.isFile() && entry.name.endsWith('.module.html')).map((entry) => entry.name),
    ...nested.flat(),
  ].sort();

  const modules = await Promise.all(filenames.map(async (filename) =>
    compileModule(await readFile(join(directory, filename), 'utf8'), filename)));
  const ids = new Set();
  for (const [index, module] of modules.entries()) {
    if (ids.has(module.id)) throw new Error(`${filenames[index]}: Duplicate module id "${module.id}".`);
    ids.add(module.id);
  }
  return { version: 1, modules };
}
