import { createIcon } from './icons.js';

export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function button(label, className) {
  const control = element('button', label, className);
  control.type = 'button';
  return control;
}

export function createDialogShell({ id, title, closeLabel, anchored = false }) {
  const dialog = element(anchored ? 'div' : 'dialog', undefined, 'editor-dialog');
  dialog.id = id;
  if (anchored) {
    dialog.popover = 'auto';
    dialog.setAttribute('role', 'dialog');
  }
  const dismiss = () => anchored ? dialog.hidePopover() : dialog.close();
  const header = element('header', undefined, 'editor-dialog-header');
  const heading = element('h3', title, 'editor-dialog-title');
  heading.id = `${id}:title`;
  dialog.setAttribute('aria-labelledby', heading.id);

  const close = button('', 'editor-dialog-close');
  close.setAttribute('aria-label', closeLabel);
  close.title = 'Close';
  close.append(createIcon('close'));
  close.addEventListener('click', dismiss);
  header.append(heading, close);
  dialog.append(header);
  return { dialog, heading, close, dismiss };
}

export function createEditorDialog({ id, title, closeLabel, confirmLabel, anchored }) {
  const { dialog, heading, dismiss } = createDialogShell({ id, title, closeLabel, anchored });
  const actions = element('div', undefined, 'editor-dialog-actions');
  const cancel = button('Cancel', 'editor-dialog-button');
  const confirm = button(confirmLabel, 'editor-dialog-button editor-dialog-confirm');
  cancel.addEventListener('click', dismiss);
  actions.append(cancel, confirm);
  return { dialog, heading, actions, cancel, confirm, dismiss };
}

export function fieldGroup(label, ...children) {
  const group = element('fieldset', undefined, 'field-group');
  group.append(element('legend', label, 'field-label'), ...children);
  return group;
}

export function searchableDropdown({ id, prompt, noun, choices, renderOption }) {
  const dropdown = element('details', undefined, 'relationship-dropdown');
  const trigger = element('summary', prompt, 'relationship-trigger');
  trigger.append(createIcon('chevron'));

  const search = element('input');
  search.type = 'search';
  search.id = `${id}:search`;
  search.placeholder = `Search ${noun}`;
  const label = element('label', `Search ${noun}`, 'sr-only');
  label.htmlFor = search.id;
  const list = element('div', undefined, 'relationship-options');
  const noResults = element('p', `No matching ${noun}.`, 'relationship-empty');
  noResults.setAttribute('role', 'status');

  function close() {
    dropdown.open = false;
    trigger.focus();
  }

  const options = choices.map((choice, index) => {
    const row = renderOption(choice, index, close);
    list.append(row);
    return { row, label: choice.label };
  });

  function filterOptions() {
    const query = search.value.trim().toLocaleLowerCase();
    for (const option of options) {
      option.row.hidden = !option.label.toLocaleLowerCase().includes(query);
    }
    noResults.hidden = options.some(({ row }) => !row.hidden);
  }

  search.addEventListener('input', filterOptions);
  function dismissOutside(event) {
    if (!dropdown.contains(event.target)) dropdown.open = false;
  }
  dropdown.addEventListener('toggle', () => {
    if (dropdown.open) {
      document.addEventListener('pointerdown', dismissOutside);
      if (document.activeElement === trigger) search.focus();
    } else {
      document.removeEventListener('pointerdown', dismissOutside);
      search.value = '';
      filterOptions();
    }
  });
  dropdown.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !dropdown.contains(event.relatedTarget)) dropdown.open = false;
  });
  dropdown.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !dropdown.open) return;
    event.preventDefault();
    close();
  });

  const panel = element('div', undefined, 'field relationship-panel');
  panel.append(label, search, list, noResults);
  dropdown.append(trigger, panel);
  filterOptions();
  return { dropdown, trigger, list, panel };
}
