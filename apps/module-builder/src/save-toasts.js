import { element } from './controls.js';
import { createIcon } from './icons.js';

const stack = document.querySelector('#save-toasts');
const motion = matchMedia('(prefers-reduced-motion: no-preference)');
const visibleLimit = 3;
const holdTime = 2500;
const exitInterval = 450;
let nextExit = 0;
let queuedMessage;

function dismiss(card) {
  function remove() {
    card.remove();
    if (queuedMessage) {
      const message = queuedMessage;
      queuedMessage = undefined;
      showSaveToast(message);
    } else if (!stack.children.length) {
      stack.hidePopover();
      nextExit = 0;
    }
  }

  if (motion.matches) {
    card.animate([
      { opacity: 1, translate: '0 0' },
      { opacity: 0, translate: '0 -0.75rem' },
    ], { duration: 200, easing: 'ease-in', fill: 'forwards' }).finished.then(remove, remove);
  } else {
    remove();
  }
}

export function showSaveToast(message = 'Changes saved') {
  if (stack.children.length >= visibleLimit) {
    queuedMessage = message;
    return;
  }

  const mark = element('span', undefined, 'save-toast-mark');
  mark.append(createIcon('check'));
  const card = element('div', undefined, 'save-toast');
  card.append(mark, element('span', message));
  stack.append(card);
  // Bring fresh feedback above a media dialog opened while the stack was visible.
  if (stack.matches(':popover-open') && document.querySelector('dialog:modal')) stack.hidePopover();
  if (!stack.matches(':popover-open')) stack.showPopover();
  if (motion.matches) {
    card.animate([
      { opacity: 0, translate: '0 0.5rem' },
      { opacity: 1, translate: '0 0' },
    ], { duration: 200, easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)' });
  }

  const now = performance.now();
  const exitAt = Math.max(now + holdTime, nextExit);
  nextExit = exitAt + exitInterval;
  setTimeout(() => dismiss(card), exitAt - now);
}
