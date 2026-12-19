import { button, element, fieldGroup } from './controls.js';
import { enableDragReorder } from './drag-reorder.js';
import { fieldChanged, plainFieldText, readFieldValue, registerFieldState, writeFieldValue } from './field-state.js';
import { createIcon } from './icons.js';
import { createValuePicker } from './value-picker.js';

const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const rowControls = new WeakMap();

export function repeaterRowFields(row) {
  return rowControls.get(row);
}

export function renderRepeater(field, { id, renderField }) {
  const rows = element('div', undefined, 'repeater-rows');
  const frame = element('div', undefined, 'repeater-frame');
  const item = field.itemLabel ?? 'Row';
  const noun = item.toLowerCase();
  const empty = element('p', `No ${noun}s yet.`, 'repeater-empty');
  const footer = element('div', undefined, 'repeater-footer');
  const add = button(`Add ${noun}`, 'repeater-add');
  add.prepend(createIcon('add'));
  footer.append(add);
  frame.append(rows, empty, footer);
  const group = fieldGroup(field.label, frame);
  if (field.hideLabel) group.firstElementChild.classList.add('sr-only');
  const titleIndex = field.fields.findIndex(({ name }) => name === field.rowTitle);
  let key = 0;

  function updateTitle(row, index) {
    const titleField = repeaterRowFields(row)[titleIndex];
    const title = titleField ? plainFieldText(readFieldValue(titleField)).trim() : '';
    row.querySelector('.repeater-row-label').textContent = title || `${item} ${index + 1}`;
  }

  function updateRows() {
    empty.hidden = rows.children.length > 0;
    for (const [index, row] of [...rows.children].entries()) {
      const name = `${item} ${index + 1}`;
      updateTitle(row, index);
      row.querySelector('.repeater-colors')?.setAttribute('aria-label', `${name} colors`);
      row.querySelector('.repeater-remove').setAttribute('aria-label', `Remove ${name.toLowerCase()}`);
      if (field.duplicable) {
        row.querySelector('.repeater-duplicate').setAttribute('aria-label', `Duplicate ${name.toLowerCase()}`);
      }
      if (field.reorderable) {
        const up = row.querySelector('.repeater-up');
        const down = row.querySelector('.repeater-down');
        up.disabled = index === 0;
        down.disabled = index === rows.children.length - 1;
        up.setAttribute('aria-label', `Move ${name.toLowerCase()} up`);
        down.setAttribute('aria-label', `Move ${name.toLowerCase()} down`);
      }
    }
  }

  function addRow(after) {
    const row = element('div', undefined, 'repeater-row');
    const rowId = `${id}:${key++}`;
    const label = element('span', undefined, 'repeater-row-label');
    label.id = `${rowId}:label`;
    row.setAttribute('role', 'group');
    row.setAttribute('aria-labelledby', label.id);

    const header = element('div', undefined, 'repeater-row-header');
    const actions = element('div', undefined, 'repeater-actions');
    const remove = button('', 'repeater-remove');
    remove.title = `Remove ${noun}`;
    if (titleIndex !== -1) remove.setAttribute('aria-describedby', label.id);
    remove.append(createIcon('remove'));
    if (field.duplicable) {
      const duplicate = button('', 'repeater-move repeater-duplicate');
      duplicate.title = `Duplicate ${noun}`;
      duplicate.setAttribute('aria-describedby', label.id);
      duplicate.append(createIcon('duplicate'));
      duplicate.addEventListener('click', () => {
        const copy = addRow(row);
        writeRow(copy, readRow(row));
        updateRows();
        fieldChanged(group);
        if (field.singleOpen) openAndFocus(copy);
        else copy.querySelector('.repeater-duplicate').focus();
      });
      actions.append(duplicate);
    }
    if (field.reorderable) {
      const up = button('', 'repeater-move repeater-up');
      const down = button('', 'repeater-move repeater-down');
      for (const [control, direction] of [[up, 'up'], [down, 'down']]) {
        control.title = `Move ${noun} ${direction}`;
        control.setAttribute('aria-describedby', label.id);
        control.append(createIcon(direction));
      }
      up.addEventListener('click', () => {
        const previous = row.previousElementSibling;
        if (!previous) return;
        previous.before(row);
        updateRows();
        fieldChanged(group);
        (up.disabled ? down : up).focus();
      });
      down.addEventListener('click', () => {
        const next = row.nextElementSibling;
        if (!next) return;
        next.after(row);
        updateRows();
        fieldChanged(group);
        (down.disabled ? up : down).focus();
      });
      actions.append(up, down);
    }
    actions.append(remove);

    const fields = element('div', undefined, 'repeater-fields');
    if (field.stackFields) fields.classList.add('repeater-fields-stacked');
    const controls = field.fields.map((child) => renderField(child, `${rowId}:${child.name}`));
    rowControls.set(row, controls);
    const colorControls = new Set(field.rowColors?.map((name) => controls[field.fields.findIndex((child) => child.name === name)]));
    let colorsPanel;
    if (colorControls.size) {
      const colors = createValuePicker({ id: `${rowId}:colors`, label: `${item} colors`, icon: 'palette', kind: 'row-colors' });
      colors.trigger.className = 'repeater-move repeater-colors';
      colors.trigger.title = `${item} colors`;
      colors.trigger.removeAttribute('aria-describedby');
      colors.summary.remove();
      colors.trigger.addEventListener('click', colors.open);
      colors.body.append(...colorControls);
      actions.prepend(colors.trigger);
      colorsPanel = colors.dialog;
    }
    const inline = (group) => group.filter((control) => !colorControls.has(control));
    if (field.rowSplit) {
      fields.classList.add('repeater-fields-split');
      for (const group of [controls.slice(0, field.rowSplit), controls.slice(field.rowSplit)]) {
        const column = element('div', undefined, 'repeater-field-column');
        column.append(...inline(group));
        fields.append(column);
      }
    } else fields.append(...inline(controls));
    if (titleIndex !== -1) {
      const toggle = button('', 'repeater-toggle');
      fields.id = `${rowId}:fields`;
      toggle.setAttribute('aria-controls', fields.id);
      fields.hidden = field.singleOpen ? rows.children.length > 0 :
        after?.querySelector('.repeater-toggle')?.getAttribute('aria-expanded') === 'false';
      fields.inert = fields.hidden;
      toggle.setAttribute('aria-expanded', String(!fields.hidden));
      toggle.append(createIcon('chevron'), label);
      let disclosure;
      toggle.addEventListener('click', () => {
        const opening = toggle.getAttribute('aria-expanded') !== 'true';
        if (opening && field.singleOpen) {
          rows.querySelector('.repeater-toggle[aria-expanded="true"]')?.click();
        }
        const from = fields.getBoundingClientRect().height;
        const fromPadding = fields.hidden ? '0px' : getComputedStyle(fields).paddingBlockStart;
        disclosure?.cancel();
        toggle.setAttribute('aria-expanded', String(opening));
        fields.inert = !opening;
        fields.hidden = !opening && motion.matches;
        if (motion.matches) return;
        const height = fields.getBoundingClientRect().height;
        const padding = getComputedStyle(fields).paddingBlockStart;
        disclosure = fields.animate([
          { height: `${from}px`, paddingBlock: fromPadding, overflow: 'clip' },
          { height: `${opening ? height : 0}px`, paddingBlock: opening ? padding : '0px', overflow: 'clip' },
        ], { duration: 190, easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)' });
        disclosure.addEventListener('finish', () => { fields.hidden = !opening; }, { once: true });
      });
      if (field.reorderable) {
        toggle.classList.add('repeater-drag-handle');
        toggle.title = 'Drag to reorder';
        enableDragReorder({
          handle: toggle,
          item: row,
          dropOnRow: true,
          getLabel: () => label.textContent,
          onDrop(before) {
            rows.insertBefore(row, before);
            updateRows();
            fieldChanged(group);
          },
        });
      }
      controls[titleIndex].addEventListener('input', () => {
        updateTitle(row, [...rows.children].indexOf(row));
      });
      header.append(toggle, actions);
    } else {
      header.append(label, actions);
    }
    row.append(header, fields);
    if (colorsPanel) row.append(colorsPanel);
    if (after) after.after(row);
    else rows.append(row);
    remove.addEventListener('click', () => {
      const next = row.nextElementSibling ?? row.previousElementSibling;
      const wasOpen = row.querySelector('.repeater-toggle')?.getAttribute('aria-expanded') === 'true';
      row.remove();
      if (field.singleOpen && wasOpen) openRow(next);
      updateRows();
      fieldChanged(group);
      (next?.querySelector('.repeater-remove') ?? add).focus();
    });
    return row;
  }

  if (field.defaultRows) {
    for (const defaults of field.defaultRows) {
      const values = {};
      for (const child of field.fields) {
        if (!Object.hasOwn(defaults, child.name)) continue;
        const value = defaults[child.name];
        if (child.type === 'image') values[child.name] = value.id;
        else if (child.type === 'link') {
          const option = child.options.find(({ value: url }) => url === value);
          values[child.name] = { title: option?.label ?? '', url: value, target: '_self' };
        } else if (child.type === 'relationship') values[child.name] = [value];
        else values[child.name] = value;
      }
      writeRow(addRow(), values);
    }
  } else addRow();
  updateRows();
  add.addEventListener('click', () => {
    const row = addRow();
    updateRows();
    fieldChanged(group);
    openAndFocus(row);
  });

  function openRow(row) {
    row?.querySelector('.repeater-toggle[aria-expanded="false"]')?.click();
  }

  function openAndFocus(row) {
    if (field.singleOpen) openRow(row);
    const fields = row.querySelector('.repeater-fields');
    (fields.querySelector(':is(input:not([type="hidden"]), select, [contenteditable="true"])') ??
      fields.querySelector('button'))?.focus();
  }

  function readRow(row) {
    return Object.fromEntries(
      repeaterRowFields(row).map((child, index) => [field.fields[index].name, readFieldValue(child)]),
    );
  }

  function writeRow(row, values) {
    repeaterRowFields(row).forEach((child, index) => {
      const name = field.fields[index].name;
      if (Object.hasOwn(values, name)) writeFieldValue(child, values[name]);
    });
  }

  registerFieldState(group, {
    read: () => [...rows.children].map(readRow),
    write(value) {
      if (!Array.isArray(value)) return;
      if (value.length === rows.children.length && value.every((row) => row && typeof row === 'object' && !Array.isArray(row))) {
        value.forEach((row, index) => writeRow(rows.children[index], row));
        updateRows();
        return;
      }
      rows.replaceChildren();
      for (const rowValues of value) {
        if (!rowValues || typeof rowValues !== 'object' || Array.isArray(rowValues)) continue;
        writeRow(addRow(), rowValues);
      }
      updateRows();
    },
  });
  return group;
}
