import { button, createEditorDialog, element } from './controls.js';
import { createIcon } from './icons.js';
import './value-pickers.css';

export function createValuePicker({ id, label, icon, kind, onApply }) {
  const trigger = button('', 'value-picker-trigger');
  trigger.id = id;
  const mark = icon ? createIcon(icon) : element('span', undefined, 'value-picker-swatch');
  const summary = element('span', undefined, 'value-picker-summary');
  summary.id = `${id}:value`;
  trigger.setAttribute('aria-describedby', summary.id);
  trigger.append(mark, summary);
  const { dialog, actions, confirm, dismiss } = createEditorDialog({
    id: `${id}:picker`, title: label, closeLabel: `Close ${label.toLowerCase()} picker`, confirmLabel: 'Apply',
    anchored: true,
  });
  dialog.classList.add('value-picker-dialog');
  dialog.dataset.pickerKind = kind;
  const body = element('div', undefined, 'value-picker-body');
  dialog.append(body, actions);
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', dialog.id);
  trigger.setAttribute('aria-expanded', 'false');
  let listeners;
  let frame;
  const observer = new ResizeObserver(schedule);

  function position() {
    const viewport = window.visualViewport;
    const edge = 8;
    const gap = 6;
    const top = (viewport?.offsetTop ?? 0) + edge;
    const left = (viewport?.offsetLeft ?? 0) + edge;
    const right = left + (viewport?.width ?? document.documentElement.clientWidth) - edge * 2;
    const bottom = top + (viewport?.height ?? window.innerHeight) - edge * 2;
    const anchor = trigger.getBoundingClientRect();
    if (!trigger.getClientRects().length || anchor.bottom <= top || anchor.top >= bottom) {
      dismiss();
      return;
    }
    dialog.style.setProperty('--picker-available-width', `${right - left}px`);
    const below = Math.max(0, bottom - anchor.bottom - gap);
    const above = Math.max(0, anchor.top - gap - top);
    const fullHeight = dialog.firstElementChild.offsetHeight + body.scrollHeight + actions.offsetHeight + 2;
    const flip = below < fullHeight && above > below;
    dialog.style.maxBlockSize = `${flip ? above : below}px`;
    dialog.style.left = `${Math.max(left, Math.min(anchor.left, right - dialog.offsetWidth))}px`;
    dialog.style.top = `${flip ? anchor.top - gap - dialog.offsetHeight : anchor.bottom + gap}px`;
    dialog.toggleAttribute('data-above', flip);
  }

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      if (dialog.matches(':popover-open')) position();
    });
  }

  dialog.addEventListener('beforetoggle', (event) => {
    const shown = event.newState === 'open';
    trigger.setAttribute('aria-expanded', String(shown));
    if (!shown) {
      listeners?.abort();
      observer.disconnect();
      cancelAnimationFrame(frame);
      frame = undefined;
    }
  });
  actions.hidden = !onApply;
  if (onApply) {
    confirm.addEventListener('click', () => {
      if (onApply() !== false) dismiss();
    });
  }

  function open() {
    if (dialog.matches(':popover-open')) {
      dismiss();
      return false;
    }
    dialog.showPopover({ source: trigger });
    position();
    if (!dialog.matches(':popover-open')) return false;
    listeners = new AbortController();
    const options = { signal: listeners.signal };
    window.addEventListener('resize', schedule, options);
    window.addEventListener('scroll', schedule, { ...options, capture: true });
    window.visualViewport?.addEventListener('resize', schedule, options);
    window.visualViewport?.addEventListener('scroll', schedule, options);
    observer.observe(trigger);
    observer.observe(dialog);
    return true;
  }

  return { trigger, mark, summary, dialog, body, actions, confirm, dismiss, open };
}
