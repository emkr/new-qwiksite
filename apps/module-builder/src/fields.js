import { isLinkUrl } from '@qwiksites/modules/link-url';
import { button, createEditorDialog, element, fieldGroup, searchableDropdown } from './controls.js';
import { fieldChanged, plainFieldText, registerFieldState } from './field-state.js';
import { createIcon } from './icons.js';
import { renderRepeater } from './repeater.js';
import { renderImageField } from './image-field.js';
import { renderRichTextEditor } from './rich-text-editor.js';
import { renderDateTimeField } from './date-time-picker.js';
import { renderColorField } from './color-picker.js';

export function createFieldRenderer({ sources = {}, renderers = {} } = {}) {
  const components = {
    date: renderDateTimeField,
    'date-range': renderDateTimeField,
    'datetime-local': renderDateTimeField,
    time: renderDateTimeField,
    color: renderColorField,
    checkbox: renderChoiceField,
    radio: renderChoiceField,
    'button-group': renderChoiceField,
    repeater: renderRepeater,
    relationship: renderRelationship,
    link: renderLink,
    textarea: renderRichTextEditor,
    image: renderImageField,
    gallery: renderImageField,
    ...renderers,
  };

  function renderField(field, id) {
    const type = field.type;
    const component = field.alignable && !Object.hasOwn(renderers, type) ? renderRichTextEditor :
      Object.hasOwn(components, type) ? components[type] : renderInput;
    return component(field, {
      id,
      renderField,
      registerFieldState,
      choices: field.source ? sources[field.source] ?? [] : field.options ?? [],
    });
  }
  return renderField;
}

function renderInput(field, { id }) {
  const group = element('div', undefined, 'field');
  const label = element('label', field.label, 'field-label');
  label.htmlFor = id;
  const tag = field.type === 'select' ? 'select' : 'input';
  const control = element(tag);
  control.id = id;
  if (field.name) control.name = field.name;
  control.required = field.required;
  if (tag === 'input') control.type = field.type === 'true-false' ? 'checkbox' : field.type;
  if (field.options) {
    control.append(new Option('Choose an option', ''));
    for (const option of field.options) control.append(new Option(option.label, option.value));
  }
  for (const attribute of ['min', 'max', 'step', 'placeholder']) {
    if (field[attribute] !== undefined) control.setAttribute(attribute, field[attribute]);
  }
  if (field.type === 'true-false') {
    control.checked = field.default ?? false;
    group.classList.add('field-toggle');
    control.classList.add('editor-checkbox');
  } else if (field.default !== undefined) {
    control.value = field.default;
  }

  group.append(label);
  if (tag === 'select') {
    const select = element('div', undefined, 'field-select');
    select.append(control, createIcon('chevron'));
    group.append(select);
  } else {
    group.append(control);
  }
  const rangeValue = field.type === 'range' ? element('output', undefined, 'range-value') : null;
  if (rangeValue) {
    rangeValue.htmlFor.add(id);
    group.append(rangeValue);
  }
  if (rangeValue) {
    rangeValue.value = control.value;
    control.addEventListener('input', () => {
      rangeValue.value = control.value;
    });
  }
  const isCheckbox = control.type === 'checkbox';
  const acceptsFormatting = field.type === 'text';
  const isNumber = field.type === 'number';
  let validNumber = control.value;
  const numberError = isNumber ? element('p', undefined, 'field-error') : null;
  if (numberError) {
    numberError.id = `${id}:error`;
    numberError.setAttribute('role', 'status');
    numberError.hidden = true;
    control.setAttribute('aria-describedby', numberError.id);
    group.append(numberError);
  }

  function validateNumber() {
    const valid = control.validity.valid;
    numberError.textContent = valid ? '' : control.validationMessage;
    numberError.hidden = valid;
    if (valid) control.removeAttribute('aria-invalid');
    else control.setAttribute('aria-invalid', 'true');
    return valid;
  }

  let formatted;
  registerFieldState(group, {
    read: () => isNumber ? validNumber : isCheckbox ? control.checked : formatted ?? control.value,
    write(value) {
      if (isNumber) {
        if (typeof value === 'string' || typeof value === 'number') {
          control.value = value;
          if (control.validity.valid && (control.value || value === '')) validNumber = control.value;
          else control.value = validNumber;
          validateNumber();
        }
        return;
      }
      if (isCheckbox && typeof value === 'boolean') control.checked = value;
      if (!isCheckbox && typeof value === 'string') control.value = value;
      if (acceptsFormatting) {
        const hasFormatting = typeof value?.html === 'string';
        formatted = hasFormatting && typeof value.text === 'string' ? value : undefined;
        if (formatted) control.value = plainFieldText(formatted);
      }
      if (rangeValue) rangeValue.value = control.value;
    },
  });
  if (field.name) control.addEventListener('input', () => {
    if (isNumber) {
      if (!validateNumber()) return;
      validNumber = control.value;
    }
    formatted = undefined;
    fieldChanged(group);
  });
  return group;
}

function renderChoiceField(field, { id, choices }) {
  const multiple = field.type === 'checkbox';
  const segmented = field.type === 'button-group';
  const stylePicker = field.presentation === 'module-styles';
  const options = element('div', undefined, stylePicker ? 'module-style-picker' : segmented ? 'choice-segments' : 'choice-options');
  if (stylePicker) options.dataset.field = field.name;
  const group = fieldGroup(field.label, options);
  const controls = choices.map(({ value, label, preview, description }, index) => {
    const input = element('input');
    input.type = multiple ? 'checkbox' : 'radio';
    input.name = id;
    input.id = `${id}:choice:${index}`;
    input.value = value;
    if (multiple) input.classList.add('editor-checkbox');
    else input.required = field.required;
    const option = element('label', undefined, 'choice-option');
    if (stylePicker) {
      input.classList.add('sr-only');
      const caption = element('span', undefined, 'module-style-option');
      const diagram = element('span', undefined, 'module-style-diagram');
      diagram.setAttribute('aria-hidden', 'true');
      diagram.dataset.value = value;
      if (preview) diagram.dataset.layout = preview;
      const name = element('strong', label);
      name.id = `${input.id}:label`;
      input.setAttribute('aria-labelledby', name.id);
      const text = element('span', undefined, 'module-style-option-copy');
      text.append(name);
      if (description) {
        const detail = element('span', description);
        detail.id = `${input.id}:description`;
        input.setAttribute('aria-describedby', detail.id);
        text.append(detail);
      }
      caption.append(diagram, text);
      option.append(input, caption);
    } else option.append(input, element('span', label));
    options.append(option);
    return input;
  });
  const error = element('p', '', 'field-error');
  error.setAttribute('role', 'status');
  if (multiple && field.required) group.append(error);

  function read() {
    return multiple ? controls.filter((input) => input.checked).map(({ value }) => value) :
      controls.find((input) => input.checked)?.value ?? '';
  }

  function write(value) {
    if (multiple ? !Array.isArray(value) : typeof value !== 'string') return;
    if (stylePicker && !choices.some((choice) => choice.value === value)) value = field.default;
    const selected = new Set(multiple ? value : [value]);
    for (const input of controls) input.checked = selected.has(input.value);
    error.textContent = '';
  }

  write(field.default);
  options.addEventListener('change', (event) => {
    if (multiple && field.required && read().length === 0) {
      event.target.checked = true;
      error.textContent = 'Keep at least one option selected.';
      return;
    }
    error.textContent = '';
    fieldChanged(group);
  });
  return registerFieldState(group, { read, write });
}

function renderRelationship(field, { id, choices }) {
  const options = [];
  const { dropdown, trigger, list } = searchableDropdown({
    id,
    prompt: 'Select modules',
    noun: 'modules',
    choices,
    renderOption(choice, index) {
      const input = element('input');
      input.type = 'checkbox';
      input.classList.add('editor-checkbox');
      input.id = `${id}:${index}`;
      input.name = field.name;
      input.value = choice.value;
      input.checked = field.default === choice.value;
      const row = element('label', undefined, 'relationship-option');
      row.append(input, element('span', choice.label));
      options.push({ input, label: choice.label });
      return row;
    },
  });

  const tags = element('div', undefined, 'relationship-tags');

  function updateTags() {
    const selected = options.filter(({ input }) => input.checked);
    tags.replaceChildren(...selected.map(({ input, label }) => {
      const tag = element('span', undefined, 'relationship-tag');
      const remove = button('', 'relationship-tag-remove');
      remove.setAttribute('aria-label', `Remove ${label}`);
      remove.append(createIcon('close'));
      remove.addEventListener('click', () => {
        input.checked = false;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        trigger.focus();
      });
      tag.append(element('span', label), remove);
      return tag;
    }));
    tags.hidden = selected.length === 0;
  }

  const group = fieldGroup(field.label, tags, dropdown);
  list.addEventListener('change', () => {
    updateTags();
    fieldChanged(group);
  });
  updateTags();
  registerFieldState(group, {
    read: () => options.filter(({ input }) => input.checked).map(({ input }) => input.value),
    write(value) {
      if (!Array.isArray(value)) return;
      const selected = new Set(value);
      for (const { input } of options) input.checked = selected.has(input.value);
      updateTags();
    },
  });
  return group;
}

function renderLink(field, { id, choices, renderField }) {
  const preset = choices.find(({ value }) => value === field.default);
  const title = renderField({ label: 'Link title', type: 'text' }, `${id}:title`);
  const url = renderField({
    label: 'Link URL', type: 'url', required: field.required,
  }, `${id}:url`);
  const target = renderField({
    label: 'Open in a new tab', type: 'true-false',
  }, `${id}:target`);
  target.classList.add('link-target');
  const targetInput = target.querySelector('input');
  const titleInput = title.querySelector('input');
  const urlInput = url.querySelector('input');

  const savedTitle = element('input');
  const savedUrl = element('input');
  const savedTarget = element('input');
  savedTitle.type = savedUrl.type = savedTarget.type = 'hidden';
  savedTitle.name = `${field.name}[title]`;
  savedUrl.name = `${field.name}[url]`;
  savedTitle.value = preset?.label ?? '';
  savedUrl.value = preset?.value ?? '';
  savedTarget.name = `${field.name}[target]`;
  savedTarget.value = preset ? '_self' : '';

  const group = element('div', undefined, 'link-field');
  const summary = element('div', undefined, 'link-summary');
  const summaryTitle = element('span', undefined, 'link-summary-title');
  const summaryUrl = element('span', undefined, 'link-summary-url');
  const edit = button('', 'link-edit-button');
  const remove = button('', 'link-remove-button');
  summaryTitle.id = `${id}:summary-title`;
  summaryUrl.id = `${id}:summary-url`;
  remove.setAttribute('aria-label', `Remove ${field.label}`);
  remove.title = 'Remove link';
  remove.append(createIcon('remove'));
  const { dialog, heading, actions, confirm: save } = createEditorDialog({
    id: `${id}:editor`,
    title: `Edit ${field.label.toLowerCase()}`,
    closeLabel: 'Close link editor',
    confirmLabel: 'Save',
  });
  edit.setAttribute('aria-controls', dialog.id);
  edit.setAttribute('aria-haspopup', 'dialog');
  const summaryIcon = createIcon('link');
  edit.append(summaryIcon, summaryTitle, summaryUrl);
  summary.append(edit, remove);
  group.append(summary, savedTitle, savedUrl, savedTarget, dialog);

  function updateSummary() {
    const hasLink = Boolean(savedUrl.value);
    summaryTitle.textContent = hasLink ? savedTitle.value || 'Untitled link' : 'Select Link';
    summaryUrl.textContent = savedUrl.value;
    summaryTitle.title = summaryTitle.textContent;
    summaryUrl.title = summaryUrl.textContent;
    summaryUrl.hidden = remove.hidden = !hasLink;
    summaryIcon.toggleAttribute('hidden', !hasLink);
    if (hasLink) {
      edit.setAttribute('aria-label', `Edit ${field.label}`);
      edit.setAttribute('aria-describedby', `${summaryTitle.id} ${summaryUrl.id}`);
    } else {
      edit.removeAttribute('aria-label');
      edit.removeAttribute('aria-describedby');
    }
    heading.textContent = hasLink ? `Edit ${field.label.toLowerCase()}` : `Select ${field.label.toLowerCase()}`;
  }

  function clearLink() {
    savedTitle.value = savedUrl.value = savedTarget.value = '';
    updateSummary();
  }
  updateSummary();

  let firstControl = titleInput;
  const options = new Map();
  function updateSelection() {
    for (const [value, option] of options) {
      option.setAttribute('aria-pressed', String(value === urlInput.value));
    }
  }

  if (choices.length) {
    const { dropdown, trigger } = searchableDropdown({
      id: `${id}:choice`,
      prompt: 'Choose a link',
      noun: 'links',
      choices,
      renderOption(choice, _index, close) {
        const option = button(choice.label, 'relationship-option link-option');
        options.set(choice.value, option);
        option.addEventListener('click', () => {
          titleInput.value = choice.label;
          urlInput.value = choice.value;
          updateSelection();
          close();
        });
        return option;
      },
    });
    urlInput.addEventListener('input', updateSelection);
    const picker = element('div', undefined, 'link-picker');
    firstControl = trigger;
    picker.append(dropdown);
    dialog.append(picker);
    dialog.addEventListener('close', () => { dropdown.open = false; });
  }

  const details = element('div', undefined, 'link-details');
  details.append(title, url, target);
  dialog.append(details, actions);

  edit.addEventListener('click', () => {
    titleInput.value = savedTitle.value;
    urlInput.value = savedUrl.value;
    urlInput.setCustomValidity('');
    targetInput.checked = savedTarget.value === '_blank';
    updateSelection();
    dialog.showModal();
    firstControl.focus();
  });
  remove.addEventListener('click', () => {
    clearLink();
    fieldChanged(group);
    edit.focus();
  });
  dialog.addEventListener('close', () => edit.focus());
  urlInput.addEventListener('input', () => urlInput.setCustomValidity(''));
  save.addEventListener('click', () => {
    urlInput.setCustomValidity(urlInput.value && !isLinkUrl(urlInput.value)
      ? 'Use an HTTP, HTTPS, mailto, or tel URL.'
      : '');
    if (!urlInput.reportValidity()) return;
    if (urlInput.value) {
      savedTitle.value = titleInput.value.trim();
      savedUrl.value = urlInput.value;
      savedTarget.value = targetInput.checked ? '_blank' : '_self';
      updateSummary();
    } else {
      clearLink();
    }
    fieldChanged(group);
    dialog.close();
  });
  details.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      save.click();
    }
  });
  const fieldset = fieldGroup(field.label, group);
  registerFieldState(fieldset, {
    read: () => ({ title: savedTitle.value, url: savedUrl.value, target: savedTarget.value }),
    write(value) {
      if (!value || typeof value !== 'object' || typeof value.url !== 'string') return;
      savedTitle.value = typeof value.title === 'string' ? value.title : '';
      savedUrl.value = value.url;
      savedTarget.value = value.url ? (value.target === '_blank' ? '_blank' : '_self') : '';
      updateSummary();
    },
  });
  return fieldset;
}
