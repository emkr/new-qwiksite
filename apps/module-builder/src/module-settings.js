import { button, element } from './controls.js';
import { createIcon } from './icons.js';
import { contrastRatio, isStyleColor, moduleBackgrounds, moduleFonts } from './module-appearance.js';
import { deviceSpacingKey, spacingDefinitions } from './preview-spacing.js';
import { columnLabel, resolveColumnOrder } from './module-layout-value.js';
import { createColorPicker } from './color-picker.js';

const devices = ['Desktop', 'Tablet', 'Mobile'];
const palette = [
  ['White', '#ffffff'], ['Paper', '#fbf5e9'], ['Clay', '#f4d4c4'],
  ['Mist', '#edf0ff'], ['Blue', '#263ec9'], ['Midnight', '#18245d'],
];

export function createModuleSettings(module, id, spacing, appearance, {
  onChange, onReset, onStyleChange, onHighlight, onPreviewValue, previewDevice, availableSpacing, isPreviewGuide,
  getColumnOrder, setColumnOrder, onLayoutOpen, customTabs, hasStyleOverrides, resetStyleOverrides, slideColors,
}) {
  const { styles, backgrounds, spacing: spacingEnabled, hideInactiveSpacing, columnSwap, layoutColumns } = module.settings;
  const definitions = spacingEnabled ? [...spacingDefinitions(module.preview)] : [];
  const styleTabs = customTabs.filter(({ label }) => label === 'Styles');
  const extraTabs = customTabs.filter(({ label }) => label !== 'Styles');
  const hasStyles = styles.length > 0 || backgrounds.length > 0 || styleTabs.length > 0 || Boolean(slideColors);
  const panel = element('div', undefined, 'module-settings');
  panel.id = id;
  panel.popover = 'manual';
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', `${module.label} settings`);

  const title = element('h2', 'Settings', 'module-settings-title');
  const head = element('header', undefined, 'module-settings-top');
  const heading = element('div');
  heading.append(title, element('p', module.label));
  const close = button('', 'module-settings-close');
  close.append(createIcon('close'));
  close.setAttribute('aria-label', 'Close settings');
  close.addEventListener('click', closeFromKeyboard);
  head.append(heading, close);
  const styleFields = element('div', undefined, 'module-style-fields');
  const fonts = element('div', undefined, 'module-font-fields');
  styleFields.append(fonts);
  const warning = element('p', 'Text contrast is low on this background.', 'module-style-warning');
  warning.setAttribute('role', 'status');
  const resetStyles = button('Reset styles', 'module-settings-reset');
  const spacingPanel = element('div');
  const layoutPanel = element('div', undefined, 'module-layout-panel');
  const stylePanel = element('div');
  stylePanel.classList.add('field-stack');
  if (slideColors) {
    stylePanel.append(slideColors, element('h3', 'Whole module', 'module-style-scope'));
  }
  stylePanel.append(...styleTabs.map(({ content }) => content), styleFields, warning);
  const tabs = element('div', undefined, 'media-tabs module-settings-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Module settings');

  const devicesGroup = element('fieldset', undefined, 'module-spacing-devices');
  devicesGroup.append(element('legend', 'Preview device', 'sr-only'));
  let selectedDevice = 'desktop';
  const deviceInputs = devices.map((label) => {
    const item = element('label');
    const input = element('input', undefined, 'sr-only');
    input.type = 'radio';
    input.name = `${id}-device`;
    input.value = label.toLowerCase();
    input.addEventListener('change', () => {
      selectedDevice = input.value;
      sync();
    });
    const caption = element('span', label);
    caption.prepend(createIcon(input.value));
    item.append(input, caption);
    devicesGroup.append(item);
    return input;
  });
  const activeDevice = element('span', undefined, 'module-settings-device');
  const spacingDevice = () => previewDevice() ?? selectedDevice;
  const fields = element('div', undefined, 'module-settings-fields');
  const reset = button('Reset spacing', 'module-settings-reset');
  spacingPanel.append(fields);
  const orderChoices = (columnSwap ? ['text-first', 'image-first'] : []).map((order) => {
    const choice = button(order === 'text-first' ? 'Text first' : 'Image first', 'module-layout-choice');
    const diagram = element('span', undefined, 'module-layout-diagram');
    diagram.setAttribute('aria-hidden', 'true');
    const text = element('span', undefined, 'module-layout-text');
    const image = element('span', undefined, 'module-layout-image');
    image.append(createIcon('gallery'));
    diagram.append(...(order === 'text-first' ? [text, image] : [image, text]));
    choice.prepend(diagram);
    choice.addEventListener('click', () => {
      setColumnOrder(resolveColumnOrder(order, layoutColumns), spacingDevice());
      syncLayout();
    });
    return { order, choice };
  });
  const choices = element('div', undefined, 'module-layout-choices');
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', 'Column order');
  choices.append(...orderChoices.map(({ choice }) => choice));
  if (columnSwap) layoutPanel.append(choices);
  const columnPositions = (!columnSwap ? layoutColumns ?? [] : []).map((key) => {
    const name = columnLabel(key);
    const label = element('label', name, 'module-layout-position');
    const select = element('select');
    select.setAttribute('aria-label', `${name} column position`);
    for (let index = 0; index < layoutColumns.length; index++) {
      const option = element('option', `Position ${index + 1}`);
      option.value = String(index);
      select.append(option);
    }
    select.addEventListener('change', () => {
      const order = getColumnOrder(spacingDevice());
      const from = order.indexOf(key);
      const to = Number(select.value);
      const next = [...order];
      [next[from], next[to]] = [next[to], next[from]];
      setColumnOrder(next, spacingDevice());
    });
    label.append(select);
    layoutPanel.append(label);
    return { key, select };
  });
  function syncLayout() {
    if (!layoutColumns) return;
    const active = getColumnOrder(spacingDevice());
    for (const { order, choice } of orderChoices) choice.setAttribute('aria-pressed', String(`${active[0]}-first` === order));
    for (const { key, select } of columnPositions) select.value = String(active.indexOf(key));
  }
  const body = element('div', undefined, 'module-settings-body');
  body.append(stylePanel, devicesGroup, activeDevice, spacingPanel, layoutPanel, ...extraTabs.map(({ content }) => content));
  const footer = element('footer', undefined, 'module-settings-footer');
  footer.append(resetStyles, reset);
  panel.append(head, tabs, body, footer);

  const sections = [
    { name: 'Styles', content: stylePanel, reset: resetStyles, enabled: hasStyles },
    { name: 'Spacing', content: spacingPanel, reset, enabled: definitions.length > 0 },
    { name: 'Layout', content: layoutPanel, enabled: Boolean(layoutColumns) },
    ...extraTabs.map(({ label, content }) => ({ name: Symbol(label), label, content, enabled: true })),
  ].filter(({ enabled }) => enabled);
  tabs.hidden = sections.length < 2;
  tabs.style.setProperty('--settings-tab-count', sections.length);
  let activeTab;
  for (const [index, section] of sections.entries()) {
    const tab = button(section.label ?? section.name, 'media-tab');
    tab.id = `${id}-tab-${index}`;
    section.content.id = `${id}-panel-${index}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', section.content.id);
    section.content.setAttribute('role', 'tabpanel');
    section.content.setAttribute('aria-labelledby', tab.id);
    tab.addEventListener('click', () => selectTab(index));
    tab.addEventListener('keydown', (event) => {
      const count = sections.length;
      const next = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      selectTab(next);
      sections[next].tab.focus();
    });
    section.tab = tab;
    tabs.append(tab);
  }

  function selectTab(index) {
    onHighlight();
    activeTab = sections[index]?.name;
    tabs.style.setProperty('--settings-tab-index', index);
    for (const [current, section] of sections.entries()) {
      const selected = current === index;
      section.tab.setAttribute('aria-selected', String(selected));
      section.tab.tabIndex = selected ? 0 : -1;
      section.content.hidden = !selected;
    }
    stylePanel.hidden = activeTab !== 'Styles';
    spacingPanel.hidden = reset.hidden = activeTab !== 'Spacing';
    layoutPanel.hidden = activeTab !== 'Layout';
    resetStyles.hidden = activeTab !== 'Styles';
    footer.hidden = !sections[index]?.reset;
    syncDevices();
    onLayoutOpen(activeTab === 'Layout' && panel.matches(':popover-open'));
    body.scrollTop = 0;
  }

  selectTab(0);

  function setStyle(key, value) {
    if (value) appearance[key] = value;
    else delete appearance[key];
    onStyleChange();
    syncStyles();
  }

  function fontField(labelText, key) {
    const label = element('label', labelText);
    const select = element('select');
    select.append(new Option('Use site font', ''));
    for (const [name, font] of Object.entries(moduleFonts)) {
      const option = new Option(font.label, name);
      option.style.fontFamily = font.family;
      select.append(option);
    }
    select.addEventListener('change', () => setStyle(key, select.value));
    const selectWrap = element('span', undefined, 'module-font-select');
    selectWrap.append(select, createIcon('chevron'));
    label.append(selectWrap);
    fonts.append(label);
    return () => {
      select.value = appearance[key] ?? '';
      select.style.fontFamily = moduleFonts[select.value]?.family ?? '';
    };
  }

  function colorField(labelText, key, defaultColor) {
    const showPalette = Boolean(defaultColor);
    const group = element('fieldset');
    group.append(element('legend', labelText));
    const controls = element('div', undefined, 'module-color-controls');
    const defaultButton = button(showPalette ? 'Module default' : 'Auto', 'module-color-default');
    defaultButton.addEventListener('click', () => setStyle(key, ''));
    const swatches = showPalette ? palette.map(([name, value]) => {
      const swatch = button('', 'module-color-swatch');
      swatch.style.setProperty('--swatch', value);
      swatch.setAttribute('aria-label', name);
      swatch.title = name;
      swatch.addEventListener('click', () => setStyle(key, value));
      return { swatch, value };
    }) : [];
    const picker = createColorPicker({
      id: `${id}:${key}:color`, label: `Custom ${labelText.toLowerCase()}`, compact: true,
      onChange: (value) => setStyle(key, value),
    });
    const hex = element('input');
    hex.type = 'text';
    hex.maxLength = 7;
    hex.placeholder = '#RRGGBB';
    hex.setAttribute('aria-label', `${labelText} hex`);
    hex.addEventListener('input', () => hex.setCustomValidity(''));
    hex.addEventListener('change', () => {
      const value = hex.value.trim();
      if (value && !isStyleColor(value)) {
        hex.setCustomValidity('Enter a six-digit hex color, such as #263ec9.');
        hex.reportValidity();
        return;
      }
      setStyle(key, value.toLowerCase());
    });
    const custom = element('div', undefined, 'module-custom-color');
    custom.append(picker.trigger, hex);
    controls.append(defaultButton, custom);
    if (swatches.length) {
      const paletteRow = element('div', undefined, 'module-color-palette');
      paletteRow.append(...swatches.map(({ swatch }) => swatch));
      group.append(paletteRow);
    }
    group.append(controls, picker.dialog);
    styleFields.append(group);
    return () => {
      const value = appearance[key];
      defaultButton.setAttribute('aria-pressed', String(!value));
      for (const { swatch, value: color } of swatches) swatch.setAttribute('aria-pressed', String(value === color));
      hex.setCustomValidity('');
      hex.value = value ?? '';
      picker.write(value ?? defaultColor ?? '#000000');
    };
  }

  const syncStyleFields = [
    ...(styles.includes('heading-font') ? [fontField('Heading font', 'headingFont')] : []),
    ...(styles.includes('body-font') ? [fontField('Body font', 'bodyFont')] : []),
    ...backgrounds.map(({ label, key, default: color }) => colorField(label, key, color)),
    ...(styles.includes('text-color') ? [colorField('Text color', 'textColor')] : []),
  ];

  function syncStyles() {
    for (const syncField of syncStyleFields) syncField();
    warning.hidden = !appearance.textColor ||
      moduleBackgrounds(module.settings, appearance).every((background) => contrastRatio(appearance.textColor, background) >= 4.5);
    resetStyles.disabled = Object.keys(appearance).length === 0 && !hasStyleOverrides();
  }

  resetStyles.addEventListener('click', () => {
    for (const key of Object.keys(appearance)) delete appearance[key];
    resetStyleOverrides();
    onStyleChange();
    syncStyles();
  });
  let anchor;
  let listeners;
  let measuredDevice;
  let measuredSpacing = new Map();
  const triggers = new Set();

  function closeFromKeyboard() {
    panel.hidePopover();
    anchor?.focus({ preventScroll: true });
  }

  const rows = definitions.map((definition) => {
    const { key, kind, min, max } = definition;
    const words = key.replaceAll('-', ' ');
    const name = words[0].toUpperCase() + words.slice(1);
    const label = element('label');
    const caption = element('span', kind === 'padding'
      ? (key === 'padding' ? 'Padding' : `${name} padding`)
      : `${name} gap`);
    caption.id = `${id}-${key}-label`;
    const hint = element('small', 'This content is hidden in the preview.', 'module-spacing-hint');
    hint.id = `${id}-${key}-hint`;
    const input = element('input');
    input.setAttribute('aria-labelledby', caption.id);
    input.type = 'number';
    input.min = min;
    input.max = max;
    input.step = 1;
    input.placeholder = 'Auto';
    const unit = element('span', 'px');
    unit.setAttribute('aria-hidden', 'true');
    const valueField = element('span', undefined, 'module-spacing-value');
    valueField.append(input, unit);
    label.append(caption, valueField, hint);
    fields.append(label);
    input.addEventListener('focus', () => onHighlight(definition.key, spacingDevice()));
    input.addEventListener('blur', () => onHighlight());
    input.addEventListener('input', () => {
      const value = Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : undefined;
      onPreviewValue(key, value, spacingDevice());
    });
    input.addEventListener('change', () => {
      if (input.value === '' || !Number.isFinite(input.valueAsNumber)) {
        sync();
        return;
      }
      const value = Math.min(max, Math.max(min, Math.round(input.valueAsNumber)));
      spacing[deviceSpacingKey(definition, spacingDevice())] = value;
      onChange(spacingDevice());
      sync();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') input.blur();
    });
    return { definition, input, hint, label };
  });

  function syncDevices() {
    const device = previewDevice();
    const visible = activeTab === 'Spacing' || activeTab === 'Layout';
    devicesGroup.hidden = !visible || Boolean(device);
    activeDevice.hidden = !visible || !device;
    for (const input of deviceInputs) input.checked = input.value === selectedDevice;
    activeDevice.textContent = devices.find((name) => name.toLowerCase() === device) ?? '';
  }

  function sync() {
    syncStyles();
    syncDevices();
    syncLayout();
    const available = availableSpacing();
    for (const { definition, input, hint, label } of rows) {
      input.disabled = !available.has(definition.key);
      label.hidden = input.disabled && hideInactiveSpacing.includes(definition.key);
      hint.hidden = !input.disabled;
      if (input.disabled) input.setAttribute('aria-describedby', hint.id);
      else input.removeAttribute('aria-describedby');
      const device = spacingDevice();
      input.value = spacing[deviceSpacingKey(definition, device)] ?? spacing[definition.key] ?? '';
    }
    syncPlaceholders();
  }

  function syncPlaceholders() {
    const device = spacingDevice();
    for (const { definition, input } of rows) {
      const measured = device === measuredDevice ? measuredSpacing.get(definition.key) : undefined;
      const placeholder = String(measured ?? definition.defaults?.[device] ?? 'Auto');
      if (input.placeholder !== placeholder) input.placeholder = placeholder;
    }
  }

  function position() {
    if (!anchor?.getClientRects().length) {
      panel.hidePopover();
      return;
    }
    const bounds = anchor.getBoundingClientRect();
    const center = bounds.left + bounds.width / 2;
    const width = panel.offsetWidth;
    const left = Math.max(8, Math.min(center - width / 2, document.documentElement.clientWidth - width - 8));
    const below = window.innerHeight - bounds.bottom - 16;
    const above = bounds.top - 16;
    const flip = below < 320 && above > below;
    panel.toggleAttribute('data-above', flip);
    panel.style.setProperty('--module-caret-x', `${Math.max(18, Math.min(center - left, width - 18))}px`);
    panel.style.left = `${left}px`;
    panel.style.maxHeight = `${Math.max(0, flip ? above : below)}px`;
    panel.style.top = flip ? 'auto' : `${bounds.bottom + 8}px`;
    panel.style.bottom = flip ? `${window.innerHeight - bounds.top + 8}px` : 'auto';
  }

  reset.addEventListener('click', () => {
    onReset(spacingDevice());
    sync();
  });
  panel.addEventListener('beforetoggle', (event) => {
    if (event.newState === 'open') {
      anchor = event.source ?? anchor;
      sync();
      onLayoutOpen(activeTab === 'Layout');
    } else {
      panel.querySelector('.value-picker-dialog:popover-open')?.hidePopover();
      onLayoutOpen(false);
      onHighlight();
    }
  });
  panel.addEventListener('toggle', () => {
    listeners?.abort();
    if (!panel.matches(':popover-open')) return;
    position();
    listeners = new AbortController();
    const options = { signal: listeners.signal };
    window.addEventListener('resize', position, options);
    window.addEventListener('scroll', position, { ...options, capture: true });
    document.addEventListener('pointerdown', (event) => {
      if (!panel.contains(event.target) && ![...triggers].some((trigger) => trigger.contains(event.target)) &&
          !isPreviewGuide(event.target)) panel.hidePopover();
    }, { ...options, capture: true });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented ||
          panel.querySelector('.value-picker-dialog:popover-open')) return;
      event.preventDefault();
      closeFromKeyboard();
    }, options);
  });

  return {
    panel,
    connect(trigger) {
      trigger.hidden = sections.length === 0;
      trigger.popoverTargetElement = panel;
      triggers.add(trigger);
      trigger.addEventListener('click', () => { anchor = trigger; });
    },
    showDraft(key, value, device) {
      if (!panel.matches(':popover-open') || spacingDevice() !== device) return;
      if (value === undefined) {
        sync();
        return;
      }
      const row = rows.find(({ definition }) => definition.key === key);
      if (row) row.input.value = value;
    },
    showMeasured(device, values) {
      measuredDevice = device;
      measuredSpacing = values;
      if (panel.matches(':popover-open')) syncPlaceholders();
    },
    sync() {
      if (panel.matches(':popover-open')) sync();
    },
  };
}
