const fieldStates = new WeakMap();

export function plainFieldText(value) {
  return value && typeof value === 'object' && typeof value.text === 'string' ? value.text : value;
}

export function textareaListValue(lines) {
  const text = lines.map(plainFieldText).join('\n');
  return lines.some((line) => typeof line?.html === 'string') ? { text, lines } : text;
}

export function readFieldValue(field) {
  return fieldStates.get(field).read();
}

export function writeFieldValue(field, value) {
  fieldStates.get(field).write(value);
}

export function fieldChanged(field) {
  field.dispatchEvent(new Event('field-state-change', { bubbles: true }));
}

export function registerFieldState(field, state) {
  fieldStates.set(field, state);
  return field;
}
