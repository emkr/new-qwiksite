import { button, element } from './controls.js';
import { plainFieldText } from './field-state.js';
import { createIcon } from './icons.js';

const formats = [
  ['bold', 'Bold', 'B'],
  ['italic', 'Italic', 'I'],
  ['underline', 'Underline', 'U'],
];
const listFormats = [
  ['insertUnorderedList', 'Bulleted list', 'bulletList'],
  ['insertOrderedList', 'Numbered list', 'numberedList'],
];
const alignments = [
  ['left', 'Align left', 'alignLeft'],
  ['center', 'Align center', 'alignCenter'],
  ['right', 'Align right', 'alignRight'],
];
const listTags = new Set(['UL', 'OL', 'LI']);
const inlineTags = new Map([
  ['B', 'strong'], ['STRONG', 'strong'], ['I', 'em'], ['EM', 'em'], ['U', 'u'],
]);

function copyFormatting(source, target, multiline) {
  for (const child of source.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      target.append(document.createTextNode(multiline ? child.data : child.data.replace(/\n/g, ' ')));
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const weight = child.tagName === 'SPAN' ? child.style.fontWeight : '';
      const regular = weight === 'normal' || weight === '400';
      const tag = (weight === 'bold' || weight === '700' ? 'strong' : inlineTags.get(child.tagName)) ??
        (multiline && listTags.has(child.tagName) ? child.localName : undefined);
      if (child.tagName === 'BR') {
        target.append(multiline ? element('br') : ' ');
      } else if (tag || (multiline && ['DIV', 'P'].includes(child.tagName))) {
        const node = element(tag ?? 'span');
        if (!tag) node.className = 'preview-text-line';
        copyFormatting(child, node, multiline);
        target.append(node);
      } else if (regular) {
        const node = element('span');
        node.style.fontWeight = 'normal';
        copyFormatting(child, node, multiline);
        target.append(node);
      } else if (child.tagName === 'SPAN' && child.className === 'preview-text-line' && multiline) {
        const line = element('span', undefined, 'preview-text-line');
        copyFormatting(child, line, multiline);
        target.append(line);
      } else {
        copyFormatting(child, target, multiline);
      }
    }
  }
}

export function serializeText(source, value, multiline) {
  const clean = element('span');
  copyFormatting(source, clean, multiline);
  const html = value && clean.querySelector('strong, em, u, ul, ol, span[style]') ? clean.innerHTML : undefined;
  const alignment = source.dataset?.textAlignment;
  if (html || alignment) return { text: value, ...(html && { html }), ...(alignment && { alignment }) };
  return value;
}

export function renderFormattedText(target, value, multiline) {
  target.textContent = plainFieldText(value);
  if (alignments.some(([name]) => name === value?.alignment)) target.dataset.textAlignment = value.alignment;
  else delete target.dataset.textAlignment;
  if (typeof value?.html !== 'string') return;
  const saved = element('template');
  saved.innerHTML = value.html;
  const clean = document.createDocumentFragment();
  copyFormatting(saved.content, clean, multiline);
  target.replaceChildren(clean);
}

export function createFormattingToolbar(text, className, lists = false, alignable = false) {
  const commands = [...formats, ...(lists ? listFormats : []), ...(alignable ? alignments : [])];
  const toolbar = element('span', undefined, className);
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', 'Text formatting');
  let selectionRange;

  function stop() {
    selectionRange = undefined;
    document.removeEventListener('selectionchange', updateToolbar);
  }

  function updateToolbar() {
    if (!text.isConnected) {
      stop();
      return;
    }
    const selection = window.getSelection();
    if (selection.rangeCount && text.contains(selection.getRangeAt(0).commonAncestorContainer)) {
      selectionRange = selection.getRangeAt(0).cloneRange();
    }
    for (const [index, [command]] of commands.entries()) {
      const aligned = alignments.some(([name]) => name === command);
      const pressed = aligned ? command === (text.dataset.textAlignment || 'left') :
        Boolean(selectionRange) && document.queryCommandState(command);
      toolbar.children[index].setAttribute('aria-pressed', String(pressed));
    }
  }

  for (const [command, name, glyph] of commands) {
    const control = button(glyph.length === 1 ? glyph : '', `preview-format-${command}`);
    if (glyph.length > 1) control.append(createIcon(glyph));
    control.setAttribute('aria-label', name);
    control.title = name;
    control.addEventListener('mousedown', (event) => event.preventDefault());
    control.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const range = selectionRange;
      text.focus({ preventScroll: true });
      const selection = window.getSelection();
      if (range && text.contains(range.commonAncestorContainer)) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
      if (alignments.some(([name]) => name === command)) {
        text.dataset.textAlignment = command;
        text.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (selection.isCollapsed && text.textContent && formats.some(([name]) => name === command)) {
        const prefix = document.createRange();
        prefix.selectNodeContents(text);
        if (text.contains(selection.anchorNode)) prefix.setEnd(selection.anchorNode, selection.anchorOffset);
        let caretOffset = prefix.toString().length;
        selection.selectAllChildren(text);
        document.execCommand(command);
        selection.collapse(text, text.childNodes.length);
        const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (caretOffset <= node.length) {
            selection.collapse(node, caretOffset);
            break;
          }
          caretOffset -= node.length;
        }
      } else {
        document.execCommand(command);
      }
      updateToolbar();
    });
    toolbar.append(control);
  }

  return {
    toolbar,
    update: updateToolbar,
    stop,
    track: () => document.addEventListener('selectionchange', updateToolbar),
  };
}

export function editableText(field, savedValue, save, { splitBullet, trigger } = {}) {
  const multiline = field.type === 'textarea' && !splitBullet;
  const tag = multiline ? 'div' : 'span';
  const wrapper = element(tag, undefined, 'preview-inline-field');
  if (field.alignable) wrapper.classList.add('preview-inline-alignable');
  const text = element(tag, undefined, 'preview-editable');
  if (trigger) text.dataset.explicitEdit = '';
  const { toolbar, update: updateToolbar, stop: stopToolbar, track: trackToolbar } =
    createFormattingToolbar(text, 'preview-format-toolbar', multiline, field.alignable);
  wrapper.append(text, toolbar);

  const label = `Edit ${field.label.toLowerCase()}`;
  const placeholder = `Add ${field.label.toLowerCase()}`;
  let value = plainFieldText(savedValue);
  let markup = typeof savedValue?.html === 'string' ? savedValue.html : undefined;
  let alignment = field.alignable ? savedValue?.alignment : undefined;
  let editing = false;

  function showValue() {
    renderFormattedText(text, { text: value, html: markup, alignment }, multiline);
    toolbar.hidden = true;
    if (trigger) {
      text.removeAttribute('role');
      text.removeAttribute('aria-label');
      text.removeAttribute('tabindex');
    } else {
      text.setAttribute('role', text.querySelector('ul, ol') ? 'group' : 'button');
      text.setAttribute('aria-label', `${label}: ${value || placeholder}`);
    }
    text.removeAttribute('aria-multiline');
    text.removeAttribute('contenteditable');
    wrapper.classList.remove('preview-editing');
  }

  function start(point, atStart = false) {
    if (editing) return;
    editing = true;
    toolbar.hidden = false;
    toolbar.style.translate = '';
    const bounds = toolbar.getBoundingClientRect();
    if (bounds.left < 8) toolbar.style.translate = `${8 - bounds.left}px`;
    wrapper.classList.add('preview-editing');
    text.tabIndex = 0;
    text.contentEditable = 'true';
    text.setAttribute('role', 'textbox');
    text.setAttribute('aria-label', label);
    if (multiline) text.setAttribute('aria-multiline', 'true');
    text.focus({ preventScroll: true });
    const selection = window.getSelection();
    const caret = point && document.caretPositionFromPoint?.(point.clientX, point.clientY);
    if (caret && text.contains(caret.offsetNode)) {
      selection.collapse(caret.offsetNode, caret.offset);
    } else {
      selection.collapse(text, atStart ? 0 : text.childNodes.length);
    }
    updateToolbar();
    trackToolbar();
  }

  function finish(commit) {
    if (!editing) return;
    const wasFocused = wrapper.contains(document.activeElement);
    const draft = text.innerText;
    const next = multiline ? draft : draft.replace(/\s*\n\s*/g, ' ');
    const saved = serializeText(text, next, multiline);
    const nextMarkup = saved.html;
    const nextAlignment = saved.alignment;
    const changed = commit && (next !== value || nextMarkup !== markup || nextAlignment !== alignment);
    if (changed) {
      value = next;
      markup = nextMarkup;
      alignment = nextAlignment;
    }
    editing = false;
    stopToolbar();
    showValue();
    if (wasFocused) (trigger ?? text).focus({ preventScroll: true });
    if (changed) save(saved);
  }

  function continueList() {
    const selection = window.getSelection();
    if (!selection.rangeCount || !text.contains(selection.getRangeAt(0).commonAncestorContainer)) return;
    const selected = selection.getRangeAt(0);
    const before = selected.cloneRange();
    const after = selected.cloneRange();
    before.setStart(text, 0);
    before.setEnd(selected.startContainer, selected.startOffset);
    after.setStart(selected.endContainer, selected.endOffset);
    after.setEnd(text, text.childNodes.length);
    const plain = text.innerText.trim();
    const pieces = [before, after].map((range) => {
      const content = range.cloneContents();
      return serializeText(content, content.textContent, false);
    });
    finish(false);
    splitBullet(plain ? pieces : []);
  }

  text.tabIndex = 0;
  text.dataset.placeholder = placeholder;
  showValue();
  text.addEventListener('preview-edit-start', () => start(undefined, true));
  trigger?.addEventListener('click', () => start());
  text.addEventListener('click', (event) => {
    if (trigger && !editing) return;
    event.stopPropagation();
    event.preventDefault();
    start(event);
  });
  text.addEventListener('paste', (event) => {
    event.preventDefault();
    const pasted = event.clipboardData.getData('text/plain');
    document.execCommand('insertText', false, multiline ? pasted : pasted.replace(/\s*\n\s*/g, ' '));
  });
  text.addEventListener('drop', (event) => event.preventDefault());
  wrapper.addEventListener('focusout', (event) => {
    if (!wrapper.contains(event.relatedTarget)) finish(true);
  });
  wrapper.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (editing && multiline && event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      const anchor = window.getSelection()?.anchorNode;
      const item = (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest('li');
      if (item && text.contains(item)) return;
    }
    if (!editing && !trigger && ['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      start();
    } else if (editing && (event.key === 'Escape' ||
      (event.target === text && event.key === 'Enter' && (!multiline || !event.shiftKey)))) {
      event.preventDefault();
      event.stopPropagation();
      if (splitBullet && event.key === 'Enter' && !event.shiftKey) continueList();
      else finish(event.key !== 'Escape');
    }
  });
  return wrapper;
}
