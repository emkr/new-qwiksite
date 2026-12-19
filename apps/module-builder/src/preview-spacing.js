import { button, element } from './controls.js';

const sides = ['top', 'right', 'bottom', 'left'];
const devices = ['desktop', 'tablet', 'mobile'];
const clamp = (value, min, max) => Math.min(max, Math.max(min, Math.round(value)));
const pixels = (value) => Number.parseFloat(value) || 0;
const containsPoint = (box, point) => point.x >= box.left && point.x < box.right &&
  point.y >= box.top && point.y < box.bottom;

function paddingGuide(box, side, size) {
  if (side === 'top') return { x: box.left, y: box.top, width: box.width, height: size, axis: 'y', direction: 1 };
  if (side === 'bottom') return { x: box.left, y: box.bottom - size, width: box.width, height: size, axis: 'y', direction: -1 };
  return {
    x: side === 'left' ? box.left : box.right - size,
    y: box.top + size,
    width: size,
    height: Math.max(0, box.height - size * 2),
    axis: 'x',
    direction: side === 'left' ? 1 : -1,
  };
}

export function normalizePreviewSpacing(saved) {
  const spacing = { ...saved };
  const previous = sides.map((side) => spacing[`padding-${side}`]).filter(Number.isFinite);
  if (!Number.isFinite(spacing.padding) && previous.length) spacing.padding = Math.max(...previous);
  for (const side of sides) delete spacing[`padding-${side}`];
  return spacing;
}

export function deviceSpacingKey(definition, device) {
  const kind = definition.kind === 'padding' ? 'padding' : 'gap';
  return `${kind}-${device}-${definition.key}`;
}

export function* spacingDefinitions(nodes, include = () => true) {
  for (const node of nodes) {
    if (!include(node)) continue;
    yield* node.spacing ?? [];
    if (node.children) yield* spacingDefinitions(node.children, include);
  }
}

export function resetDeviceSpacing(nodes, saved, device) {
  let changed = false;
  for (const definition of spacingDefinitions(nodes)) {
    const key = deviceSpacingKey(definition, device);
    if (Object.hasOwn(saved, key)) {
      delete saved[key];
      changed = true;
    }
    if (Object.hasOwn(saved, definition.key)) {
      // Keep the shared value for devices that were still inheriting it.
      for (const other of devices) {
        if (other !== device) {
          saved[deviceSpacingKey(definition, other)] ??= saved[definition.key];
        }
      }
      delete saved[definition.key];
      changed = true;
    }
  }
  return changed;
}

function contentWidth(container) {
  const box = container.getBoundingClientRect();
  const style = getComputedStyle(container);
  const left = pixels(style.borderLeftWidth) + pixels(style.paddingLeft);
  const right = pixels(style.borderRightWidth) + pixels(style.paddingRight);
  const maxWidth = Number.parseFloat(style.getPropertyValue('--preview-gap-width-fraction'));
  const fraction = Number.isFinite(maxWidth) ? Math.min(1, Math.max(0, maxWidth)) : 1;
  return { x: box.left + left, width: Math.max(0, box.width - left - right) * fraction };
}

function layoutGuides(target, style) {
  const children = [...target.children].map((child) => child.getBoundingClientRect())
    .filter(({ width, height }) => width && height);
  const flex = style.display.endsWith('flex');
  const columns = flex ? style.flexDirection.startsWith('row') : style.gridTemplateColumns.split(' ').length > 1;
  const size = pixels(columns ? style.columnGap : style.rowGap);
  const sorted = children.sort((a, b) => {
    if (!columns) return a.top - b.top;
    if (flex && (a.bottom <= b.top || b.bottom <= a.top)) return a.top - b.top;
    return a.left - b.left;
  });
  const width = columns ? null : contentWidth(target);
  return sorted.slice(1).flatMap((next, index) => {
    const previous = sorted[index];
    if (flex && columns && previous.bottom <= next.top) return [];
    return columns
      ? { x: next.left - size, y: Math.min(previous.top, next.top), width: size,
        height: Math.max(previous.bottom, next.bottom) - Math.min(previous.top, next.top),
        size, axis: 'x', direction: 1 }
      : { ...width, y: next.top - size, height: size, size, axis: 'y', direction: 1 };
  });
}

export function enablePreviewSpacing(canvas, targets, saved, save, initialDevice, { onDraft, onMeasure }) {
  if (!targets.length) return;
  const overlay = element('div', undefined, 'preview-spacing-overlay');
  overlay.setAttribute('role', 'group');
  overlay.setAttribute('aria-label', 'Module spacing');
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let frame = 0;
  let pointer;
  let drag;
  let device = initialDevice;
  const controls = [];

  function schedule() {
    if (!frame) frame = requestAnimationFrame(measure);
  }

  function measure() {
    frame = 0;
    const origin = canvas.getBoundingClientRect();
    // The grip sits inside the padding. Leave room to approach it without
    // activating a spacing guide that could intercept the next pointer event.
    const gripClearance = 8;
    let nearGrip = false;
    for (const grip of canvas.querySelectorAll('.preview-column-handle')) {
      let approaching = false;
      if (pointer) {
        const { left, top, right, bottom, width, height } = grip.getBoundingClientRect();
        approaching = Boolean(width && height && containsPoint({
          left: left - gripClearance,
          top: top - gripClearance,
          right: right + gripClearance,
          bottom: bottom + gripClearance,
        }, pointer));
      }
      grip.toggleAttribute('data-pointer-near', approaching);
      nearGrip ||= approaching;
    }
    const spacingHover = pointer && !nearGrip && !canvas.querySelector('[data-column-dragging]');
    const activePadding = new Set();
    const layoutAreas = new Map();
    const gapGroups = new Map();
    const measured = new Map();
    for (const control of controls) {
      const { target, definition, side, guide, handle, valueLabel, divider } = control;
      const box = target.getBoundingClientRect();
      const style = getComputedStyle(target);
      const padding = Boolean(side);
      const paddingSize = padding ? pixels(style.getPropertyValue(`padding-${side}`)) : 0;
      let area;
      if (padding) {
        area = paddingGuide(box, side, paddingSize);
      } else if (definition.kind === 'layoutGap') {
        if (!layoutAreas.has(target)) layoutAreas.set(target, layoutGuides(target, style));
        area = layoutAreas.get(target)[divider];
      } else {
        const size = pixels(style.marginBlockStart);
        const width = target.hasAttribute('data-carousel-controls')
          ? { x: box.left, width: box.width } : contentWidth(target.parentElement);
        area = { ...width, y: box.top - size, height: size, size, axis: 'y', direction: 1 };
      }
      guide.hidden = !area || !box.width || !box.height || !origin.width ||
        Boolean(target.closest('[inert], [data-carousel-transitioning]'));
      if (guide.hidden) continue;
      const size = padding ? paddingSize : area.size;
      if (!measured.has(control.key)) measured.set(control.key, Math.round(size * 100) / 100);
      control.size = size;
      control.axis = area.axis;
      control.direction = area.direction;
      // Keep the same minimum grab area as a gap shrinks through 2 px to zero.
      const extraX = !padding && area.axis === 'x' ? Math.max(0, 6 - area.width) : 0;
      const extraY = !padding && area.axis === 'y' ? Math.max(0, 6 - area.height) : 0;
      const width = Math.max(area.width + extraX, 1);
      const height = Math.max(area.height + extraY, 1);
      const x = area.x - extraX / 2 - (side === 'right' && !size ? 1 : 0);
      const y = area.y - extraY / 2 - (side === 'bottom' && !size ? 1 : 0);
      guide.style.setProperty('--guide-x', `${x - origin.left}px`);
      guide.style.setProperty('--guide-y', `${y - origin.top}px`);
      guide.style.inlineSize = `${width}px`;
      guide.style.blockSize = `${height}px`;
      guide.dataset.axis = area.axis;
      handle.setAttribute('aria-orientation', area.axis === 'y' ? 'vertical' : 'horizontal');
      const display = `${Math.round(size)} px`;
      if (valueLabel.textContent !== display) valueLabel.textContent = display;
      handle.setAttribute('aria-valuenow', String(Math.round(size)));
      handle.setAttribute('aria-valuetext', `${display}, ${definition.min} to ${definition.max} px`);
      const near = spacingHover && containsPoint({ left: x, top: y, right: x + width, bottom: y + height }, pointer);
      if (padding) {
        if (near || (spacingHover && handle.matches(':hover')) || drag?.control === control) activePadding.add(target);
      } else {
        guide.toggleAttribute('data-near', Boolean(near));
      }
      if (definition.kind === 'layoutGap') {
        if (!gapGroups.has(target)) gapGroups.set(target, []);
        gapGroups.get(target).push(control);
      }
    }
    for (const group of gapGroups.values()) {
      const primary = group[0];
      const highlighted = group.some(({ guide }) => guide.hasAttribute('data-near')) ||
        group.includes(drag?.control) || primary.handle.matches(':focus-visible');
      for (const control of group) {
        const secondary = control !== primary;
        control.primary = primary;
        control.guide.toggleAttribute('data-shared-gap-secondary', secondary);
        control.guide.toggleAttribute('data-shared-gap-highlight', highlighted);
        control.handle.tabIndex = secondary ? -1 : 0;
        if (secondary) control.handle.setAttribute('aria-hidden', 'true');
        else control.handle.removeAttribute('aria-hidden');
      }
    }
    for (const { side, target, guide } of controls) {
      if (side) guide.toggleAttribute('data-near', activePadding.has(target));
    }
    onMeasure(device, measured);
  }

  function write(control, value) {
    control.target.style.setProperty(control.property, `${value}px`);
    schedule();
  }

  function sharedControls(control) {
    return controls.filter((candidate) => candidate.key === control.key && !candidate.divider &&
      (!candidate.side || candidate.side === 'top'));
  }

  function storageKey(control) {
    return deviceSpacingKey(control.definition, device);
  }

  function restore(control, draftValue) {
    if (control.divider || (control.side && control.side !== 'top')) return;
    const { target, property, key, definition } = control;
    const value = draftValue ?? saved[storageKey(control)] ?? saved[key] ?? definition.defaults?.[device];
    if (Number.isFinite(value)) write(control, clamp(value, definition.min, definition.max));
    else target.style.removeProperty(property);
  }

  function finish(commit) {
    if (!drag) return;
    const { control, focusedHandle, previous, value, pointerId } = drag;
    drag = undefined;
    pointer = undefined;
    control.guide.removeAttribute('data-active');
    if (control.handle.hasPointerCapture(pointerId)) control.handle.releasePointerCapture(pointerId);
    if (document.activeElement === focusedHandle) focusedHandle.blur();
    if (commit && value !== null && value !== Math.round(previous.size)) {
      save(storageKey(control), value);
    } else {
      for (const [target, css] of previous.styles) {
        if (css) target.style.setProperty(control.property, css);
        else target.style.removeProperty(control.property);
      }
    }
    onDraft(control.key, undefined, device);
    schedule();
  }

  function addControl(target, definition, side, divider = 0) {
    const key = definition.key;
    const property = side ? 'padding' : definition.kind === 'gap' ? 'margin-block-start' : 'gap';
    const guide = element('div', undefined, 'preview-spacing-guide');
    guide.hidden = true;
    guide.dataset.kind = side ? 'padding' : 'gap';
    if (side) guide.dataset.side = side;
    const carouselControl = (definition.kind === 'layoutGap' && target.closest('[data-carousel-controls]')) ||
      (definition.kind === 'gap' && (target.hasAttribute('data-carousel-controls') ||
        target.parentElement?.hasAttribute('data-carousel-controls')));
    if (carouselControl) guide.dataset.carouselControlGap = '';
    const handle = button('', 'preview-spacing-handle');
    const valueLabel = carouselControl ? element('span', '', 'preview-spacing-control-value') : handle;
    if (carouselControl) handle.append(valueLabel);
    const column = key === 'padding' ? '' : `, ${key.replaceAll('-', ' ')}`;
    const name = side ? `${side[0].toUpperCase()}${side.slice(1)} padding${column}` :
      `${definition.key[0].toUpperCase()}${definition.key.slice(1).replaceAll('-', ' ')} gap`;
    handle.setAttribute('role', 'slider');
    handle.setAttribute('aria-label', name);
    handle.setAttribute('aria-valuemin', definition.min);
    handle.setAttribute('aria-valuemax', definition.max);
    guide.append(handle);
    overlay.append(guide);
    const control = { target, definition, side, key, property, guide, handle, valueLabel, divider };
    controls.push(control);
    restore(control);

    if (carouselControl) {
      // A narrow strip can move away from the touch point during a resize.
      // Suppress the synthesized tap so the nearby navigation button stays put.
      guide.addEventListener('touchstart', (event) => {
        if (event.cancelable) event.preventDefault();
      }, { ...options, passive: false });
    }

    guide.addEventListener('pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0 || drag) return;
      event.preventDefault();
      const focusedHandle = control.primary?.handle ?? handle;
      focusedHandle.focus({ preventScroll: true });
      handle.setPointerCapture(event.pointerId);
      const axis = control.axis;
      const shared = sharedControls(control);
      drag = { control, focusedHandle, shared, pointerId: event.pointerId, axis, direction: control.direction,
        start: axis === 'x' ? event.clientX : event.clientY, value: null,
        previous: { size: control.size, styles: shared.map(({ target }) => [target, target.style.getPropertyValue(property)]) } };
      guide.setAttribute('data-active', '');
      schedule();
    }, options);
    handle.addEventListener('pointermove', (event) => {
      if (drag?.control !== control || event.pointerId !== drag.pointerId) return;
      const coordinate = drag.axis === 'x' ? event.clientX : event.clientY;
      if (coordinate === drag.start && drag.value === null) return;
      const delta = (coordinate - drag.start) * drag.direction;
      const next = clamp(drag.previous.size + delta, definition.min, definition.max);
      if (next === drag.value) return;
      drag.value = next;
      for (const match of drag.shared) write(match, next);
      onDraft(control.key, next, device);
    }, options);
    handle.addEventListener('pointerup', (event) => {
      if (drag?.pointerId === event.pointerId) finish(true);
    }, options);
    for (const type of ['pointercancel', 'lostpointercapture']) {
      handle.addEventListener(type, (event) => {
        if (drag?.pointerId === event.pointerId) finish(false);
      }, options);
    }
    handle.addEventListener('focus', schedule, options);
    handle.addEventListener('blur', schedule, options);
    handle.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && drag?.focusedHandle === handle) {
        event.preventDefault();
        finish(false);
        return;
      }
      const step = event.shiftKey ? 8 : 1;
      const keys = { ArrowUp: control.size + step, ArrowRight: control.size + step,
        ArrowDown: control.size - step, ArrowLeft: control.size - step, Home: definition.min, End: definition.max };
      const next = keys[event.key];
      if (next === undefined || drag) return;
      event.preventDefault();
      const value = clamp(next, definition.min, definition.max);
      if (Math.round(control.size) === value) return;
      control.size = value;
      for (const match of sharedControls(control)) write(match, value);
      save(storageKey(control), value);
    }, options);
  }

  for (const { target, definitions } of targets) {
    for (const definition of definitions) {
      if (definition.kind === 'padding') {
        target.classList.add('preview-padding-content');
        for (const side of sides) addControl(target, definition, side);
      } else if (definition.kind === 'layoutGap') {
        for (let divider = 0; divider < target.childElementCount - 1; divider++) {
          addControl(target, definition, undefined, divider);
        }
      } else addControl(target, definition);
    }
  }
  canvas.append(overlay);
  canvas.addEventListener('pointermove', (event) => {
    pointer = { x: event.clientX, y: event.clientY };
    schedule();
  }, options);
  canvas.addEventListener('pointerleave', () => {
    pointer = undefined;
    schedule();
  }, options);
  canvas.addEventListener('click', (event) => {
    if (event.target.closest('.preview-spacing-guide')) {
      event.stopPropagation();
    }
  }, options);
  const observer = new ResizeObserver(schedule);
  observer.observe(canvas);
  for (const { target } of targets) observer.observe(target);
  schedule();
  function restoreSaved() {
    finish(false);
    pointer = undefined;
    for (const control of controls) restore(control);
    schedule();
  }

  return {
    previewValue(key, value) {
      for (const control of controls) {
        if (control.key === key) restore(control, value);
      }
      schedule();
    },
    highlight(key) {
      for (const control of controls) {
        control.guide.toggleAttribute('data-settings-highlight', control.key === key);
      }
    },
    setDevice(nextDevice) {
      if (nextDevice === device) return;
      device = nextDevice;
      restoreSaved();
    },
    restoreSaved,
    remeasure: schedule,
    stop() {
      finish(false);
      listeners.abort();
      observer.disconnect();
      cancelAnimationFrame(frame);
      overlay.remove();
      onMeasure(undefined, new Map());
    },
  };
}
