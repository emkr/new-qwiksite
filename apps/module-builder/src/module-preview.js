import { isLinkUrl } from '@qwiksites/modules/link-url';
import { button, element } from './controls.js';
import { createIcon } from './icons.js';
import { plainFieldText, textareaListValue } from './field-state.js';
import { isMissingUpload, paintMediaImage } from './media-library.js';
import { editableText } from './inline-editor.js';
import { spacingDefinitions } from './preview-spacing.js';
import { enableDragReorder } from './drag-reorder.js';
import { formatPickerValue } from './picker-values.js';
import './module-preview.css';

function interpolate(parts, values) {
  return parts.map((part) => {
    if (typeof part === 'string') return part;
    const value = values.get(part.field);
    return plainFieldText(part.property ? value?.[part.property] : value) ?? '';
  }).join('');
}

function setPreviewAttribute(node, name, value) {
  if (name === 'src') {
    node.src = `${import.meta.env.BASE_URL}${value}`;
  } else if (name === 'target') {
    if (value === '_blank') node.target = '_blank';
  } else if (name === 'data-swatch') {
    if (/^#[0-9a-f]{6}$/i.test(value)) node.style.setProperty('--preview-swatch', value);
  } else if (name === 'data-spacing') {
    const size = Number(value);
    if (value.trim() && Number.isFinite(size)) {
      node.style.setProperty('--preview-spacing', `${Math.max(0, Math.min(80, size))}px`);
    }
  } else {
    node.setAttribute(name, value);
  }
}

function hasValue(value) {
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

const editableTypes = new Set(['text', 'textarea']);

const dateTypes = new Set(['date', 'date-range', 'time', 'datetime-local']);
const choiceList = new Intl.ListFormat();

function renderImagePreview(image, name, values, context) {
  const rowField = context.repeat?.field.fields?.find((field) => field.name === name);
  const field = rowField ? context.repeat.field : context.fields.get(name);
  const row = rowField ? context.repeat.index : undefined;
  const key = JSON.stringify([field.name, row, name]);
  const wrapper = element('div', undefined, image.className);
  wrapper.classList.add('preview-image-field');
  if (image.dataset.layoutColumn) wrapper.dataset.layoutColumn = image.dataset.layoutColumn;
  const change = button('', 'preview-image-change');
  change.setAttribute('aria-haspopup', 'dialog');
  change.append(createIcon('gallery'),
    element('span', 'Change image', 'preview-image-replace-label'),
    element('span', 'Choose image', 'preview-image-empty-label'));
  wrapper.append(image, change);

  const bindings = context.images.get(key) ?? [];
  const update = (id) => {
    image.dataset.mediaImage = id;
    paintMediaImage(image, id);
  };
  bindings.push(update);
  context.images.set(key, bindings);
  update(values.get(name) ?? '');
  change.addEventListener('click', () => {
    context.openImage(field, row, name, change, (id) => {
      for (const paint of bindings) paint(id);
    });
  });
  return wrapper;
}

function renderNode(node, values, target, context) {
  if (node.condition && !hasValue(values.get(node.condition))) return;
  if (node.text) {
    for (const part of node.text) {
      const value = interpolate([part], values);
      const rowField = context.repeat?.field.fields?.find(({ name }) => name === part.field);
      const field = rowField ?? context.fields.get(part.field);
      const isRelationshipLabel = context.repeat?.field.type === 'relationship' && part.field === 'label';
      const canEdit = !isRelationshipLabel && editableTypes.has(field?.type);
      if (!canEdit) {
        let display = value;
        if (dateTypes.has(field?.type)) display = formatPickerValue(field.type, value);
        if (field?.type === 'checkbox') {
          const selected = values.get(part.field);
          const choices = Array.isArray(selected) ? new Set(selected) : new Set();
          display = choiceList.format(field.options.filter(({ value }) => choices.has(value)).map(({ label }) => label));
        }
        target.append(document.createTextNode(display));
        continue;
      }
      target.append(editableText(field, values.get(part.field) ?? '', (next) => {
        saveValue(context, values, part.field, next);
      }));
    }
    return;
  }

  const attributes = node.attributes.map(({ name, parts }) => [name, interpolate(parts, values)]);
  const href = attributes.find(([name]) => name === 'href')?.[1];
  if (href !== undefined && (!isLinkUrl(href, document.baseURI) || /^mailto:\s*$/i.test(href))) return;

  const content = element(node.tag);
  if (content.tagName === 'IMG') content.decoding = 'async';
  for (const [name, value] of attributes) setPreviewAttribute(content, name, value);
  if (content.tagName === 'A' && content.target === '_blank') content.relList.add('noopener');
  if (node.gallery) {
    const ids = values.get(node.gallery);
    for (const id of Array.isArray(ids) ? ids : []) {
      if (isMissingUpload(id)) continue;
      const image = element('img');
      image.dataset.mediaImage = id;
      image.loading = 'lazy';
      paintMediaImage(image, id);
      content.append(image);
    }
  } else if (node.lines) renderTextareaList(content, node.lines, values, context);
  else content.append(renderMarkup(node.children, values, context));
  const boundAttributes = node.attributes.filter(({ parts }) => parts.some((part) => typeof part !== 'string'));
  if (boundAttributes.length) {
    context.updateAttributes.push(() => {
      for (const { name, parts } of boundAttributes) {
        const next = interpolate(parts, values);
        if (name === 'href' && (!isLinkUrl(next, document.baseURI) || /^mailto:\s*$/i.test(next))) {
          content.removeAttribute(name);
        } else {
          setPreviewAttribute(content, name, next);
        }
      }
    });
  }
  if (href && !content.textContent.trim()) content.textContent = href;
  if (node.spacing) context.spacing.push({ target: content, definitions: node.spacing });
  target.append(node.image ? renderImagePreview(content, node.image, values, context) : content);
}

function saveValue(context, values, name, value) {
  const rowField = context.repeat?.field.fields?.find((field) => field.name === name);
  values.set(name, value);
  context.save(rowField ? context.repeat.field : context.fields.get(name), rowField ? context.repeat.index : undefined,
    name, value);
  for (const update of context.updateAttributes) update();
}

function renderTextareaList(list, name, values, context) {
  const field = context.repeat?.field.fields?.find((field) => field.name === name) ?? context.fields.get(name);
  const value = values.get(name) ?? '';
  const storedLines = Array.isArray(value.lines) ? value.lines : plainFieldText(value).split('\n');
  const lines = storedLines.filter((line) => typeof plainFieldText(line) === 'string' && plainFieldText(line).trim());

  function saveLines() {
    saveValue(context, values, name, textareaListValue(lines));
  }

  function renderItems() {
    list.replaceChildren(...(lines.length ? lines : ['']).map((line, index) => {
      const item = element('li');
      item.append(editableText(field, line, (next) => {
        lines[index] = next;
        saveLines();
      }, { splitBullet: (pieces) => {
        lines.splice(index, 1, ...pieces);
        saveLines();
        renderItems();
        const nextIndex = pieces.length ? index + 1 : Math.max(0, Math.min(index, lines.length - 1));
        const next = list.children[nextIndex].querySelector('.preview-editable');
        if (pieces.length) {
          next.dispatchEvent(new Event('preview-edit-start'));
          next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        } else {
          next.focus({ preventScroll: true });
        }
      } }));
      return item;
    }));
  }

  renderItems();
}

function enablePreviewRowReorder(items, field, onReorder) {
  const indices = new Map(items.map(({ item, repeat }) => [item, repeat]));
  for (const { item } of items) {
    const handle = item.querySelector('details > summary') ?? item;
    if (handle === item) handle.tabIndex = 0;
    const move = (before) => {
      const list = item.parentElement;
      list.insertBefore(item, before);
      const order = [...list.children].filter((row) => indices.has(row)).map((row) => indices.get(row));
      onReorder(field, order.map(({ index }) => index));
      order.forEach((repeat, index) => { repeat.index = index; });
    };
    handle.dataset.previewRowReorder = '';
    const canStart = (event) => !item.parentElement.querySelector('.preview-editing') &&
      !event.target.closest('a, button, input, textarea, select, [role="button"], [role="group"].preview-editable, [contenteditable="true"]');
    handle.setAttribute('aria-description', 'Drag to reorder, or use Alt with the Up or Down arrow');
    handle.addEventListener('keydown', (event) => {
      if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key) || !canStart(event)) return;
      const sibling = event.key === 'ArrowUp' ? item.previousElementSibling : item.nextElementSibling;
      if (!indices.has(sibling)) return;
      event.preventDefault();
      move(event.key === 'ArrowUp' ? sibling : sibling.nextElementSibling);
      handle.focus({ preventScroll: true });
    });
    enableDragReorder({ handle: item, disclosure: handle, item,
      getLabel: () => (item.querySelector('summary, h4') ?? handle).innerText.trim(),
      onDrop: move, dropOnRow: true, canStart, touchHold: true });
  }
}

function renderMarkup(nodes, values, context) {
  const fragment = document.createDocumentFragment();
  for (const node of nodes) {
    if (node.repeat) {
      const rows = values.get(node.repeat);
      if (!Array.isArray(rows)) continue;
      const field = context.fields.get(node.repeat);
      const items = [];
      for (const [index, row] of rows.entries()) {
        const repeat = { field, index };
        const previous = fragment.lastElementChild;
        renderNode(node, new Map([...values, ...Object.entries(row)]), fragment, { ...context, repeat });
        if (fragment.lastElementChild !== previous) items.push({ item: fragment.lastElementChild, repeat });
      }
      if (['details', 'li'].includes(node.tag) && field?.reorderable && items.length > 1) {
        enablePreviewRowReorder(items, field, context.onReorder);
      }
    } else {
      renderNode(node, values, fragment, context);
    }
  }
  return fragment;
}

function previewValues(module, fields, modules) {
  const values = new Map(Object.entries(fields));
  for (const field of module.fields) {
    if (field.type !== 'relationship') continue;
    const labels = field.source === 'modules'
      ? new Map(modules.map(({ id, label }) => [id, label]))
      : new Map(field.options.map(({ value, label }) => [value, label]));
    const selected = values.get(field.name) ?? [];
    values.set(field.name, selected.flatMap((value) => labels.has(value) ? [{ label: labels.get(value) }] : []));
  }
  return values;
}

export function availablePreviewSpacing(module, fields, modules) {
  const values = previewValues(module, fields, modules);
  const visible = (node) => !node.condition || hasValue(values.get(node.condition));
  return new Set(Array.from(spacingDefinitions(module.preview, visible), ({ key }) => key));
}

export function renderModulePreview(module, fields, modules, { save, openImage, spacing, onReorder }) {
  const context = { fields: new Map(module.fields.map((field) => [field.name, field])), save, openImage,
    spacing, onReorder, updateAttributes: [], images: new Map() };
  const content = renderMarkup(module.preview, previewValues(module, fields, modules), context);
  if (!content.children.length && !content.textContent.trim()) {
    content.replaceChildren(element('p', 'This module has no preview content.', 'module-preview-empty'));
  }
  return content;
}
