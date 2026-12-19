import { element } from './controls.js';
import { fieldChanged, plainFieldText, registerFieldState, textareaListValue } from './field-state.js';
import { createFormattingToolbar, renderFormattedText, serializeText } from './inline-editor.js';

export function renderRichTextEditor(field, { id }) {
  const bullets = field.format === 'bullets';
  const multiline = field.type === 'textarea';
  let value;
  const label = element('span', field.label, 'field-label');
  label.id = `${id}-label`;
  const editor = element('div', undefined, 'rich-text-editor-input');
  editor.id = id;
  editor.contentEditable = 'true';
  editor.setAttribute('role', 'textbox');
  editor.setAttribute('aria-multiline', String(multiline));
  editor.setAttribute('aria-labelledby', label.id);
  if (field.placeholder) editor.setAttribute('aria-placeholder', field.placeholder);
  if (field.required) editor.setAttribute('aria-required', 'true');

  const { toolbar, update, stop, track } =
    createFormattingToolbar(editor, 'rich-text-editor-toolbar', multiline && !bullets, field.alignable);
  if (!multiline) editor.classList.add('rich-text-editor-single-line');
  const frame = element('div', undefined, 'rich-text-editor');
  frame.append(toolbar, editor);
  const group = element('div', undefined, 'field');
  group.append(label, frame);

  function readBullets() {
    const items = [...editor.childNodes].flatMap((node) =>
      node.nodeName === 'UL' || node.nodeName === 'OL' ? [...node.children] : [node]);
    return textareaListValue(items.flatMap((item) => {
      const text = item.innerText ?? item.textContent;
      if (!text.trim()) return [];
      if (item.nodeType === Node.TEXT_NODE) return [text];
      return [serializeText(item, text.replace(/\s*\n\s*/g, ' '), false)];
    }));
  }

  function write(next) {
    value = next ?? '';
    if (!bullets) {
      renderFormattedText(editor, value, multiline);
      return;
    }
    const lines = Array.isArray(value?.lines) ? value.lines : String(plainFieldText(value) ?? '').split('\n');
    const list = element('ul');
    for (const line of lines.length ? lines : ['']) {
      const item = element('li');
      if (plainFieldText(line)) renderFormattedText(item, line, false);
      else item.append(element('br'));
      list.append(item);
    }
    editor.replaceChildren(list);
  }

  editor.addEventListener('input', () => {
    const text = multiline ? editor.innerText : editor.innerText.replace(/\s*\n\s*/g, ' ');
    value = bullets ? readBullets() : serializeText(editor, text, multiline);
    fieldChanged(group);
  });
  editor.addEventListener('paste', (event) => {
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain');
    document.execCommand('insertText', false, multiline ? text : text.replace(/\s*\n\s*/g, ' '));
  });
  editor.addEventListener('beforeinput', (event) => {
    if (!multiline && ['insertParagraph', 'insertLineBreak'].includes(event.inputType)) event.preventDefault();
  });
  editor.addEventListener('drop', (event) => event.preventDefault());
  frame.addEventListener('focusin', () => {
    track();
    update();
  });
  frame.addEventListener('focusout', (event) => {
    if (frame.contains(event.relatedTarget)) return;
    stop();
    if (bullets) write(value);
  });
  label.addEventListener('click', () => editor.focus());

  write(field.default);
  return registerFieldState(group, { read: () => value, write });
}
