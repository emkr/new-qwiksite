import { button, element } from './controls.js';
import { fieldChanged, registerFieldState } from './field-state.js';
import { createValuePicker } from './value-picker.js';

const clampUnit = (value) => Math.min(1, Math.max(0, value));
const hexColor = /^#[0-9a-f]{6}$/i;
const palette = [
  ['Ink', '#242424'], ['White', '#ffffff'], ['Paper', '#fbf5e9'], ['Clay', '#f4d4c4'],
  ['Moss', '#245f4b'], ['Blue', '#263ec9'], ['Midnight', '#18245d'], ['Mist', '#edf0ff'],
];

function fromHex(hex) {
  const [r, g, b] = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
  const value = Math.max(r, g, b);
  const delta = value - Math.min(r, g, b);
  let sector = 0;
  if (delta) {
    if (value === r) sector = ((g - b) / delta + 6) % 6;
    else if (value === g) sector = (b - r) / delta + 2;
    else sector = (r - g) / delta + 4;
  }
  return { hue: sector * 60, saturation: value ? delta / value : 0, value };
}

function toHex({ hue, saturation, value }) {
  const channel = (offset) => {
    const sector = (offset + hue / 60) % 6;
    const level = value - value * saturation * Math.max(0, Math.min(sector, 4 - sector, 1));
    return Math.round(level * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

export function createColorPicker({ id, label, onChange, compact = false, inheritColor = false }) {
  let saved = '#000000';
  let color;
  const picker = createValuePicker({
    id, label, kind: 'color',
    onApply() {
      if (!hexColor.test(hex.value.trim())) return false;
      const value = hex.value.trim().toLowerCase();
      if (value !== saved) {
        write(value);
        onChange(value);
      }
    },
  });
  const reset = inheritColor ? button('Use default', 'editor-dialog-button') : null;
  if (reset) {
    reset.addEventListener('click', () => {
      write('');
      onChange('');
      picker.dismiss();
    });
    picker.actions.prepend(reset);
  }
  const plane = button('', 'value-color-plane');
  plane.setAttribute('aria-label', 'Saturation and brightness');
  plane.setAttribute('aria-description', 'Use left and right for saturation, and up and down for brightness');
  const target = element('span', undefined, 'value-color-target');
  target.setAttribute('aria-hidden', 'true');
  plane.append(target);
  const hue = element('input', undefined, 'value-hue');
  hue.type = 'range';
  hue.min = '0';
  hue.max = '359';
  hue.setAttribute('aria-label', 'Hue');
  const paletteRow = element('div', undefined, 'value-color-palette');
  const swatches = palette.map(([name, hex]) => {
    const swatch = button('', 'value-color-preset');
    swatch.setAttribute('aria-label', name);
    swatch.title = name;
    swatch.style.setProperty('--picker-color', hex);
    swatch.addEventListener('click', () => { color = fromHex(hex); draw(); });
    paletteRow.append(swatch);
    return { swatch, hex };
  });
  const sample = element('span', undefined, 'value-color-sample');
  const hex = element('input');
  hex.type = 'text';
  hex.maxLength = 7;
  hex.spellcheck = false;
  hex.setAttribute('aria-label', 'Hex color');
  const hexRow = element('div', undefined, 'value-color-hex');
  hexRow.append(sample, hex);

  function draw(updateHex = true) {
    const value = toHex(color);
    if (updateHex) hex.value = value;
    const valid = hexColor.test(hex.value.trim());
    hex.toggleAttribute('aria-invalid', !valid);
    picker.confirm.disabled = !valid;
    plane.style.setProperty('--picker-hue', `${color.hue}deg`);
    plane.style.setProperty('--picker-saturation', `${color.saturation * 100}%`);
    plane.style.setProperty('--picker-brightness', `${(1 - color.value) * 100}%`);
    plane.setAttribute('aria-label', `Saturation and brightness, ${Math.round(color.saturation * 100)} and ${Math.round(color.value * 100)} percent`);
    sample.style.setProperty('--picker-color', value);
    hue.value = String(Math.min(359, Math.round(color.hue)));
    for (const { swatch, hex } of swatches) swatch.setAttribute('aria-pressed', String(hex === value));
  }

  function samplePlane(event) {
    const bounds = plane.getBoundingClientRect();
    color.saturation = clampUnit((event.clientX - bounds.left) / bounds.width);
    color.value = 1 - clampUnit((event.clientY - bounds.top) / bounds.height);
    draw();
  }

  plane.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    plane.setPointerCapture(event.pointerId);
    samplePlane(event);
  });
  plane.addEventListener('pointermove', (event) => {
    if (plane.hasPointerCapture(event.pointerId)) samplePlane(event);
  });
  plane.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 0.1 : 0.01;
    if (event.key === 'ArrowLeft') color.saturation = clampUnit(color.saturation - step);
    else if (event.key === 'ArrowRight') color.saturation = clampUnit(color.saturation + step);
    else if (event.key === 'ArrowDown') color.value = clampUnit(color.value - step);
    else if (event.key === 'ArrowUp') color.value = clampUnit(color.value + step);
    else return;
    event.preventDefault();
    draw();
  });
  hue.addEventListener('input', () => { color.hue = Number(hue.value); draw(); });
  hex.addEventListener('input', () => {
    if (hexColor.test(hex.value.trim())) color = fromHex(hex.value.trim());
    draw(false);
  });
  hex.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !picker.confirm.disabled) picker.confirm.click();
  });

  function write(value) {
    saved = hexColor.test(value) ? value.toLowerCase() : inheritColor ? '' : '#000000';
    picker.mark.style.setProperty('--picker-color', saved || 'transparent');
    picker.trigger.toggleAttribute('data-empty', !saved);
    picker.summary.textContent = saved ? saved.toUpperCase() : 'Use default';
    if (reset) reset.hidden = !saved;
  }
  picker.trigger.addEventListener('click', () => {
    color = fromHex(saved || '#000000');
    draw();
    if (!picker.open()) return;
    hex.focus();
    hex.select();
  });
  if (compact) {
    picker.trigger.classList.add('value-picker-compact');
    picker.trigger.setAttribute('aria-label', label);
    picker.summary.hidden = true;
  }
  picker.mark.setAttribute('aria-hidden', 'true');
  picker.body.append(plane, hue, hexRow, paletteRow);
  write(saved);
  return { trigger: picker.trigger, dialog: picker.dialog, read: () => saved, write };
}

export function renderColorField(field, { id }) {
  const group = element('div', undefined, 'field');
  const label = element('label', field.label, 'field-label');
  label.htmlFor = id;
  const picker = createColorPicker({ id, label: field.label, inheritColor: field.inheritColor,
    onChange: () => fieldChanged(group) });
  picker.write(field.default);
  group.append(label, picker.trigger, picker.dialog);
  return registerFieldState(group, picker);
}
