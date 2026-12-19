import { createIcon } from './icons.js';

const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const easing = 'cubic-bezier(0.2, 0.75, 0.25, 1)';
const shifts = new WeakMap();

export function enableDragReorder({ handle, item, getLabel, onDrop, dropOnRow = false, disclosure, canStart, touchHold = false }) {
  let drag;
  let frame = 0;
  let suppressClick = false;

  function insideDropArea(bounds, x, y) {
    return x >= bounds.left && x <= bounds.right && y >= 0 && y <= window.innerHeight &&
      (!dropOnRow || (y >= bounds.top && y <= bounds.bottom));
  }

  function placePlaceholder() {
    const { list, placeholder, x, y } = drag;
    const bounds = list.getBoundingClientRect();
    if (!insideDropArea(bounds, x, y)) {
      placeholder.removeAttribute('data-drop-active');
      return;
    }
    placeholder.setAttribute('data-drop-active', '');

    const slot = placeholder.getBoundingClientRect();
    if (y >= slot.top && y <= slot.bottom) return;
    const siblings = [...list.children].filter((child) => child !== item && child !== placeholder);
    const before = siblings.find((sibling) => {
      const box = sibling.getBoundingClientRect();
      const shift = shifts.has(sibling) ? parseFloat(getComputedStyle(sibling).translate.split(' ')[1]) || 0 : 0;
      return y < box.top - shift + box.height / 2;
    }) ?? null;
    const next = placeholder.nextElementSibling === item ? item.nextElementSibling : placeholder.nextElementSibling;
    if (before === next) return;

    const visible = motion.matches ? [] : siblings.filter((sibling) => {
      const box = sibling.getBoundingClientRect();
      return box.bottom >= 0 && box.top <= window.innerHeight;
    });
    const positions = visible.map((sibling) => sibling.getBoundingClientRect().top);
    for (const sibling of visible) shifts.get(sibling)?.cancel();
    list.insertBefore(placeholder, before);
    visible.forEach((sibling, index) => {
      const offset = positions[index] - sibling.getBoundingClientRect().top;
      if (Math.abs(offset) < 1) return;
      const animation = sibling.animate([{ translate: `0 ${offset}px` }, { translate: '0 0' }],
        { duration: 190, easing });
      shifts.set(sibling, animation);
      const cleanup = () => { if (shifts.get(sibling) === animation) shifts.delete(sibling); };
      animation.finished.then(cleanup, cleanup);
    });
  }

  function positionGhost() {
    const { x, y, offsetX, offsetY, ghost, width } = drag;
    const scale = motion.matches ? 1 : 0.95;
    const inset = offsetX * (1 - scale);
    const left = Math.max(-inset, Math.min(x - offsetX, window.innerWidth - width * scale - inset));
    ghost.style.transform = `translate3d(${left}px, ${y - offsetY}px, 0)`;
  }

  function updateDrag(now) {
    frame = 0;
    if (!drag?.ghost) return;

    const scroller = document.scrollingElement;
    const edge = 56;
    const speed = drag.y < edge
      ? -Math.min(18, (edge - drag.y) / 4)
      : Math.max(0, Math.min(18, (drag.y - window.innerHeight + edge) / 4));
    if (!speed) drag.edgeSince = undefined;
    else drag.edgeSince ??= now;
    const canScroll = speed < 0 ? scroller.scrollTop > 0
      : scroller.scrollTop < scroller.scrollHeight - scroller.clientHeight - 1;
    if (speed && now - drag.edgeSince >= 120) scroller.scrollTop += speed;

    placePlaceholder();
    positionGhost();
    if (speed && canScroll) requestUpdate();
  }

  function requestUpdate() {
    if (!frame && drag?.ghost) frame = requestAnimationFrame(updateDrag);
  }

  function lift() {
    const bounds = item.getBoundingClientRect();
    const { startX, startY, list } = drag;
    drag.offsetX = startX - bounds.left;
    drag.offsetY = startY - bounds.top;
    drag.width = bounds.width;
    const [ghost, placeholder] = [document.createElement('div'), document.createElement('div')];
    const copy = item.cloneNode(true);
    const style = getComputedStyle(item);
    // The copy is outside the preview's responsive container during the drag.
    if (style.display === 'grid') {
      copy.style.gridTemplateColumns = style.gridTemplateColumns;
      copy.style.gridTemplateRows = style.gridTemplateRows;
    }
    copy.style.fontFamily = style.fontFamily;
    copy.style.color = style.color;
    for (const node of [copy, ...copy.querySelectorAll('[id], [name]')]) {
      node.removeAttribute('id');
      node.removeAttribute('name');
    }
    ghost.className = 'drag-reorder-ghost';
    ghost.style.inlineSize = `${bounds.width}px`;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    ghost.append(copy);
    copy.style.transformOrigin = `${drag.offsetX}px ${drag.offsetY}px`;
    placeholder.className = 'drag-reorder-placeholder';
    placeholder.style.blockSize = `${bounds.height}px`;
    placeholder.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = getLabel();
    const hint = document.createElement('span');
    hint.className = 'drag-drop-hint';
    hint.append(createIcon('drop'), label);
    placeholder.append(hint);
    drag.ghost = ghost;
    drag.placeholder = placeholder;
    positionGhost();

    list.insertBefore(placeholder, item);
    list.setAttribute('data-reorder-list', '');
    item.setAttribute('data-dragging', '');
    document.body.append(ghost);
    document.body.classList.add('drag-reorder-active');
    if (!motion.matches) {
      copy.animate([{ scale: 1, opacity: 1 }, { scale: 0.95, opacity: 0.92 }],
        { duration: 160, easing, fill: 'both' });
    }
    window.addEventListener('scroll', requestUpdate, { passive: true });
  }

  function settle(ghost) {
    if (motion.matches || !item.isConnected) {
      ghost.remove();
      return;
    }
    const copy = ghost.firstElementChild;
    const current = ghost.getBoundingClientRect();
    const target = item.getBoundingClientRect();
    const scale = getComputedStyle(copy).scale;
    for (const animation of copy.getAnimations()) animation.cancel();
    item.setAttribute('data-drag-settling', '');
    copy.animate([{ scale, opacity: 0.92 }, { scale: 1, opacity: 1 }],
      { duration: 230, easing, fill: 'both' });
    const travel = ghost.animate([
      { transform: `translate3d(${current.left}px, ${current.top}px, 0)` },
      { transform: `translate3d(${target.left}px, ${target.top}px, 0)` },
    ], { duration: 230, easing, fill: 'both' });
    const cleanup = () => {
      ghost.remove();
      item.removeAttribute('data-drag-settling');
      window.removeEventListener('scroll', interrupt);
    };
    const interrupt = () => travel.cancel();
    travel.finished.then(cleanup, cleanup);
    window.addEventListener('scroll', interrupt, { passive: true, once: true });
  }

  function finish(commit) {
    if (!drag) return;
    if (drag.ghost && commit) placePlaceholder();
    const { pointerId, captureTarget, ghost, list, placeholder, holdTimer } = drag;
    clearTimeout(holdTimer);
    drag = undefined;
    cancelAnimationFrame(frame);
    frame = 0;
    window.removeEventListener('scroll', requestUpdate);
    window.removeEventListener('keydown', handleEscape);
    if (captureTarget?.hasPointerCapture(pointerId)) captureTarget.releasePointerCapture(pointerId);
    if (!ghost) return;

    const next = placeholder.nextElementSibling;
    const valid = commit && placeholder.hasAttribute('data-drop-active');
    placeholder.remove();
    item.removeAttribute('data-dragging');
    list.removeAttribute('data-reorder-list');
    document.body.classList.remove('drag-reorder-active');

    if (valid && next !== item && next !== item.nextElementSibling) {
      const focused = document.activeElement;
      onDrop(next);
      if (item.contains(focused)) focused.focus({ preventScroll: true });
    }
    settle(ghost);
  }

  function handleEscape(event) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    finish(false);
  }

  handle.addEventListener('pointerdown', (event) => {
    if (drag || !event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    if (touchHold && event.pointerType === 'touch') return;
    if (canStart && !canStart(event)) return;
    const control = event.target.closest('button, summary');
    if (control && control !== handle && control !== disclosure) return;
    const list = item.parentElement;
    if (list.children.length < 2) return;
    drag = {
      pointerId: event.pointerId,
      captureTarget: control ?? handle,
      startX: event.clientX,
      startY: event.clientY,
      list,
    };
    drag.captureTarget.setPointerCapture(event.pointerId);
    window.addEventListener('keydown', handleEscape);
  });

  handle.addEventListener('pointermove', (event) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (!drag.ghost) {
      if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 6) return;
      suppressClick = true;
      lift();
    }
    requestUpdate();
  });

  handle.addEventListener('click', (event) => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);

  handle.addEventListener('pointerup', (event) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    finish(true);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    handle.addEventListener(type, (event) => {
      if (drag?.pointerId === event.pointerId) finish(false);
    });
  }

  if (touchHold) {
    handle.addEventListener('touchstart', (event) => {
      if (drag || event.touches.length !== 1 || !canStart(event)) return;
      const list = item.parentElement;
      if (list.children.length < 2) return;
      const { identifier, clientX: x, clientY: y } = event.changedTouches[0];
      drag = { touchId: identifier, startX: x, startY: y, x, y, list };
      drag.holdTimer = setTimeout(() => {
        suppressClick = true;
        lift();
      }, 400);
    }, { passive: true });

    handle.addEventListener('touchmove', (event) => {
      const touch = [...event.changedTouches].find(({ identifier }) => identifier === drag?.touchId);
      if (!touch) return;
      if (event.touches.length !== 1 || !event.cancelable) {
        finish(false);
        return;
      }
      drag.x = touch.clientX;
      drag.y = touch.clientY;
      if (!drag.ghost) {
        if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) >= 6) finish(false);
        return;
      }
      event.preventDefault();
      requestUpdate();
    }, { passive: false });

    handle.addEventListener('touchend', (event) => {
      if (![...event.changedTouches].some(({ identifier }) => identifier === drag?.touchId)) return;
      if (drag.ghost && event.cancelable) event.preventDefault();
      finish(true);
    });
    handle.addEventListener('touchcancel', (event) => {
      if ([...event.changedTouches].some(({ identifier }) => identifier === drag?.touchId)) finish(false);
    });
    handle.addEventListener('contextmenu', (event) => {
      if (drag?.touchId !== undefined) event.preventDefault();
    });
  }
}
