import { button } from './controls.js';
import { createIcon } from './icons.js';
import { columnLabel } from './module-layout-value.js';

export function mountColumnLayout(preview, ids, onSwap, onResize) {
  const surface = preview?.querySelector('[data-layout-column]')?.parentElement;
  if (!surface) return;
  const columns = new Map([...surface.children].filter((child) => ids.includes(child.dataset.layoutColumn))
    .map((child) => [child.dataset.layoutColumn, child]));
  if (columns.size !== ids.length) return;
  const isTextImage = ids.length === 2 && columns.has('text') && columns.has('image');
  const orderOf = () => [...surface.children].map(({ dataset }) => dataset.layoutColumn).filter((id) => columns.has(id));
  let drag;
  let landing;

  function swap(source, target) {
    const order = orderOf();
    const from = order.indexOf(source);
    const to = order.indexOf(target);
    [order[from], order[to]] = [order[to], order[from]];
    onSwap(order);
  }

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const timing = { duration: 230, easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)' };
  let width;
  const observer = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === width) return;
    width = entry.contentRect.width;
    onResize();
  });
  observer.observe(surface);

  function lift(column, event) {
    const bounds = column.getBoundingClientRect();
    const canvas = preview.closest('.module-preview-canvas');
    const ghost = canvas.cloneNode(false);
    const backdrop = surface.cloneNode(false);
    const copy = column.cloneNode(true);
    ghost.removeAttribute('aria-label');
    ghost.removeAttribute('id');
    ghost.classList.add('preview-column-ghost');
    ghost.inert = true;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.inlineSize = `${canvas.clientWidth}px`;
    backdrop.style.display = 'block';
    backdrop.style.inlineSize = `${bounds.width}px`;
    backdrop.style.blockSize = `${bounds.height}px`;
    copy.style.blockSize = '100%';
    copy.style.color = getComputedStyle(column).color;
    copy.style.fontFamily = getComputedStyle(column).fontFamily;
    copy.querySelectorAll('button, [id]').forEach((node) => {
      if (node.tagName === 'BUTTON') node.remove();
      else node.removeAttribute('id');
    });
    backdrop.append(copy);
    ghost.append(backdrop);
    document.body.append(ghost);
    const scale = Math.min(0.72, Math.min(360, window.innerWidth * 0.7) / bounds.width);
    drag.ghost = ghost;
    drag.backdrop = backdrop;
    drag.offsetX = (drag.startX - bounds.left) * scale;
    drag.offsetY = (drag.startY - bounds.top) * scale;
    backdrop.style.scale = scale;
    column.setAttribute('data-column-dragging', '');
    moveGhost(event);
    if (!motion.matches) backdrop.animate([{ opacity: 0.65 }, { opacity: 1 }], timing);
  }

  function moveGhost(event) {
    drag.ghost.style.transform = `translate3d(${event.clientX - drag.offsetX}px, ${event.clientY - drag.offsetY}px, 0)`;
  }

  function finish(commit) {
    if (!drag) return;
    const { handle, target, pointerId, role, ghost, backdrop } = drag;
    drag = undefined;
    target?.removeAttribute('data-column-drop');
    columns.get(role).removeAttribute('data-column-dragging');
    if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
    if (commit && target && ghost) {
      landing = { column: columns.get(role), bounds: backdrop.getBoundingClientRect() };
      ghost.remove();
      swap(role, target.dataset.layoutColumn);
      landing = undefined;
      handle.focus({ preventScroll: true });
    } else {
      ghost?.remove();
    }
  }

  for (const [role, column] of columns) {
    const handle = button('', 'preview-column-handle');
    const name = `Move ${columnLabel(role).toLowerCase()} column`;
    handle.setAttribute('aria-label', name);
    handle.title = 'Drag to swap columns';
    handle.setAttribute('aria-description', 'Use arrow keys to swap with an adjacent column');
    handle.append(createIcon('columnGrip'));
    column.append(handle);
    const hint = document.createElement('span');
    hint.className = 'preview-column-drop-hint';
    hint.setAttribute('aria-hidden', 'true');
    const badge = document.createElement('span');
    badge.className = 'drag-drop-hint';
    badge.append(createIcon('swap'), 'Drop to swap');
    hint.append(badge);
    column.append(hint);
    handle.addEventListener('pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0 || drag) return;
      event.preventDefault();
      handle.focus({ preventScroll: true });
      handle.setPointerCapture(event.pointerId);
      drag = { handle, pointerId: event.pointerId, role, startX: event.clientX, startY: event.clientY };
    });
    handle.addEventListener('pointermove', (event) => {
      if (drag?.pointerId !== event.pointerId) return;
      if (!drag.ghost) {
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5) return;
        lift(column, event);
      } else {
        moveGhost(event);
      }
      const target = [...columns.values()].find((candidate) => {
        if (candidate === column) return false;
        const rect = candidate.getBoundingClientRect();
        return event.clientX >= rect.left && event.clientX < rect.right &&
          event.clientY >= rect.top && event.clientY < rect.bottom;
      });
      if (target !== drag.target) {
        drag.target?.removeAttribute('data-column-drop');
        target?.setAttribute('data-column-drop', '');
        drag.target = target;
      }
    });
    handle.addEventListener('pointerup', (event) => {
      if (drag?.pointerId === event.pointerId) finish(true);
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      handle.addEventListener(type, (event) => {
        if (drag?.pointerId === event.pointerId) finish(false);
      });
    }
    handle.addEventListener('click', (event) => {
      if (event.detail === 0 && isTextImage) swap(role, role === 'text' ? 'image' : 'text');
    });
    handle.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && drag) {
        event.preventDefault();
        finish(false);
        return;
      }
      const direction = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (!direction || drag) return;
      const order = orderOf();
      const target = order[order.indexOf(role) + direction];
      if (!target) return;
      event.preventDefault();
      swap(role, target);
      handle.focus({ preventScroll: true });
    });
  }
  return {
    show(open) {
      if (!open) finish(false);
      surface.toggleAttribute('data-column-tools', open);
    },
    apply(order, animate = false) {
      surface.dataset.columnOrder = isTextImage ? `${order[0]}-first` : order.join(' ');
      if (orderOf().every((id, index) => id === order[index])) return;
      const before = animate && !motion.matches
        ? new Map([...columns.values()].map((column) => [column, column.getBoundingClientRect()])) : undefined;
      let index = order.length;
      let next = null;
      for (const slot of [...surface.children].reverse()) {
        if (!columns.has(slot.dataset.layoutColumn)) {
          next = slot;
        } else {
          const column = columns.get(order[--index]);
          if (column.nextElementSibling !== next) surface.insertBefore(column, next);
          next = column;
        }
      }
      if (!before) return;
      for (const column of columns.values()) {
        const old = landing?.column === column ? landing.bounds : before.get(column);
        const bounds = column.getBoundingClientRect();
        if (old.x === bounds.x && old.y === bounds.y) continue;
        const animation = column.animate([
          { transform: `translate(${old.x - bounds.x}px, ${old.y - bounds.y}px)` },
          { transform: 'none' },
        ], timing);
        animation.addEventListener('finish', onResize, { once: true });
      }
    },
    stop() {
      finish(false);
      observer.disconnect();
    },
  };
}
