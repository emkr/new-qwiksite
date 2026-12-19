import { button, element } from './controls.js';
import { createIcon } from './icons.js';
import { contrastRatio, isStyleColor } from './module-appearance.js';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const interactive = 'button, a, input, select, textarea, [role="button"], [contenteditable="true"]';
const transitions = {
  slide(direction) {
    return [
      [{ translate: '0' }, { translate: `${-direction * 100}%` }],
      [{ translate: `${direction * 100}%` }, { translate: '0' }],
    ];
  },
  fade() {
    return [
      [{ opacity: 1 }, { opacity: 1 }],
      [{ opacity: 0 }, { opacity: 1 }],
    ];
  },
  'poster-sweep'(direction) {
    const edge = direction > 0 ? 'inset(100% 0 0)' : 'inset(0 0 100%)';
    return [
      [{ translate: '0' }, { translate: `0 ${-direction * 5}%` }],
      [{ clipPath: edge }, { clipPath: 'inset(0)' }],
    ];
  },
  reveal(direction) {
    const edge = direction > 0 ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)';
    return [
      [{ opacity: 1 }, { opacity: 1 }],
      [{ clipPath: edge }, { clipPath: 'inset(0)' }],
    ];
  },
  vertical(direction) {
    return [
      [{ translate: '0' }, { translate: `0 ${-direction * 100}%` }],
      [{ translate: `0 ${direction * 100}%` }, { translate: '0' }],
    ];
  },
  parallax(direction) {
    return [
      [{ translate: '0' }, { translate: `${-direction * 28}%` }],
      [{ translate: `${direction * 100}%` }, { translate: '0' }],
    ];
  },
  'zoom-in'() {
    return [
      [{ opacity: 1 }, { opacity: 1 }],
      [{ scale: 0.88, opacity: 0 }, { scale: 1, opacity: 1 }],
    ];
  },
  'zoom-out'() {
    return [
      [{ opacity: 1 }, { opacity: 1 }],
      [{ scale: 1.16, opacity: 0 }, { scale: 1, opacity: 1 }],
    ];
  },
  blur() {
    return [
      [{ opacity: 1 }, { opacity: 1 }],
      [{ filter: 'blur(12px)', opacity: 0 }, { filter: 'blur(0)', opacity: 1 }],
    ];
  },
  flip(direction) {
    const hinge = (angle) => `perspective(1200px) rotateY(${angle}deg)`;
    return [
      [{ transform: hinge(0), opacity: 1 }, { transform: hinge(-direction * 65), opacity: 0 }],
      [{ transform: hinge(direction * 65), opacity: 0 }, { transform: hinge(0), opacity: 1 }],
    ];
  },
  iris() {
    return [
      [{ opacity: 1 }, { opacity: 1 }],
      [{ clipPath: 'circle(0% at center)' }, { clipPath: 'circle(100% at center)' }],
    ];
  },
};
const effectEasing = {
  'gallery-dissolve': 'cubic-bezier(0.45, 0, 0.25, 1)',
  'poster-sweep': 'cubic-bezier(0.18, 0.78, 0.24, 1)',
};

export function mountPreviewCarousels(root, onLayout, positions = [], moduleStyle) {
  for (const [index, stage] of [...root.querySelectorAll('[data-carousel]')].entries()) {
    const slides = [...stage.querySelectorAll(':scope > [data-carousel-slide]')];
    const controls = stage.parentElement.querySelector(':scope > [data-carousel-controls]');
    const surface = stage.closest('[data-carousel-surface]');
    if (!controls) continue;
    const { carouselDots, carouselArrows, carouselMotion, carouselDuration } = stage.dataset;
    const count = slides.length;
    const showDots = carouselDots === 'true';
    const showArrows = carouselArrows === 'true';
    controls.hidden = count < 2 || !(showDots || showArrows);
    stage.setAttribute('role', 'region');
    stage.setAttribute('aria-roledescription', 'carousel');
    if (!count) {
      stage.append(element('p', 'Add a slide to show your hero.', 'hero-empty'));
      continue;
    }

    let active = Math.max(0, Math.min(positions[index] ?? 0, count - 1));
    let running = [];
    let start;
    const dots = controls.querySelector('[data-carousel-dots-list]') ?? element('div', undefined, 'hero-dots');
    dots.setAttribute('role', 'group');
    dots.setAttribute('aria-label', 'Choose a slide');
    const status = element('p', '', 'sr-only');
    status.setAttribute('role', 'status');
    stage.after(status);
    const dotsButtons = slides.map((slide, index) => {
      const { slideBackground, slideTextColor } = slide.dataset;
      const background = isStyleColor(slideBackground) ? slideBackground : '';
      const foreground = isStyleColor(slideTextColor) ? slideTextColor : background
        ? contrastRatio('#000000', background) >= contrastRatio('#ffffff', background) ? '#000000' : '#ffffff'
        : '';
      if (background) slide.style.setProperty('--slide-background', background);
      if (foreground) slide.style.setProperty('--slide-foreground', foreground);
      slide.setAttribute('role', 'group');
      slide.setAttribute('aria-roledescription', 'slide');
      slide.setAttribute('aria-label', `${index + 1} of ${count}`);
      const dot = button('', 'hero-dot');
      const name = slide.querySelector('h3')?.textContent.trim();
      dot.setAttribute('aria-label', `Slide ${index + 1}${name ? `: ${name}` : ''}`);
      const marker = element('span');
      marker.dataset.slideNumber = String(index + 1);
      dot.append(marker);
      dot.addEventListener('click', () => change(index, index > active ? 1 : -1));
      dots.append(dot);
      return dot;
    });

    function update() {
      const { style } = slides[active];
      const foreground = style.getPropertyValue('--slide-foreground');
      surface?.style.setProperty('--active-slide-background', style.getPropertyValue('--slide-background'));
      controls.style.setProperty('--slide-foreground', foreground);
      slides.forEach((slide, index) => {
        const visible = index === active;
        slide.toggleAttribute('data-active-slide', visible);
        slide.inert = !visible;
        slide.setAttribute('aria-hidden', String(!visible));
        if (visible) dotsButtons[index].setAttribute('aria-current', 'true');
        else dotsButtons[index].removeAttribute('aria-current');
      });
    }

    function finishAnimations() {
      for (const animation of running) animation.cancel();
      running = [];
      for (const slide of slides) slide.removeAttribute('data-leaving-slide');
      stage.removeAttribute('data-carousel-transitioning');
    }

    function change(index, direction) {
      const next = (index + count) % count;
      if (next === active) return;
      finishAnimations();
      const outgoing = slides[active];
      active = next;
      update();
      const effect = carouselMotion === 'style' ? moduleStyle?.transition : carouselMotion;
      const baseEffect = effect === 'gallery-dissolve' ? 'fade' : effect;
      const frames = Object.hasOwn(transitions, baseEffect) ? transitions[baseEffect] : null;
      if (frames && !reduceMotion.matches) {
        stage.setAttribute('data-carousel-transitioning', '');
        outgoing.setAttribute('data-leaving-slide', '');
        const duration = Math.min(800, Math.max(180, Number(carouselDuration) || moduleStyle?.duration || 460));
        const timing = { duration, easing: effectEasing[effect] ?? 'cubic-bezier(0.22, 0.68, 0.23, 1)', fill: 'both' };
        const [exit, enter] = frames(direction);
        const incoming = slides[active];
        const animations = [outgoing.animate(exit, timing), incoming.animate(enter, timing)];
        if (effect === 'parallax') {
          for (const layer of incoming.querySelectorAll('[data-carousel-parallax]')) {
            animations.push(layer.animate([{ translate: `${-direction * 16}%` }, { translate: '0' }], timing));
          }
        }
        if (effect === 'gallery-dissolve') {
          for (const image of incoming.querySelectorAll('[data-carousel-media]:not([hidden])')) {
            animations.push(image.animate([{ scale: 1.045 }, { scale: 1 }], timing));
          }
        }
        running = animations;
        Promise.allSettled(animations.map(({ finished }) => finished)).then(() => {
          if (running === animations) {
            finishAnimations();
            onLayout();
          }
        });
      }
      status.textContent = `Slide ${active + 1} of ${count}`;
      onLayout();
    }

    if (count > 1) {
      if (showDots && !dots.isConnected) controls.append(dots);
      if (showArrows) {
        const arrows = controls.querySelector('[data-carousel-arrows-list]') ?? element('div', undefined, 'hero-arrows');
        const arrowIcons = {
          chevron: ['chevronLeft', 'chevronRight'],
          'double-chevron': ['anglesLeft', 'anglesRight'],
        };
        const [previousIcon, nextIcon] = arrowIcons[arrows.dataset.arrowStyle] ?? ['left', 'right'];
        for (const [direction, label, icon] of [[-1, 'Previous slide', previousIcon], [1, 'Next slide', nextIcon]]) {
          const arrow = button('', 'hero-arrow');
          arrow.setAttribute('aria-label', label);
          arrow.append(createIcon(icon));
          arrow.addEventListener('click', () => change(active + direction, direction));
          arrows.append(arrow);
        }
        if (!arrows.isConnected) controls.append(arrows);
      } else if (!showDots) {
        stage.tabIndex = 0;
        stage.setAttribute('aria-description', 'Use the left and right arrows to change slides');
      }
      const navigate = (event) => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        const direction = event.key === 'ArrowLeft' ? -1 : 1;
        event.preventDefault();
        change(active + direction, direction);
        if (dots.contains(event.target)) dotsButtons[active].focus();
      };
      controls.addEventListener('keydown', navigate);
      stage.addEventListener('keydown', (event) => {
        if (event.target === stage) navigate(event);
      });
      stage.addEventListener('pointerdown', (event) => {
        if (event.isPrimary && event.pointerType === 'touch' && !event.target.closest(interactive)) {
          start = { id: event.pointerId, x: event.clientX, y: event.clientY };
        }
      });
      stage.addEventListener('pointerup', (event) => {
        if (start?.id !== event.pointerId) return;
        const x = event.clientX - start.x;
        const y = event.clientY - start.y;
        start = undefined;
        if (Math.abs(x) >= 42 && Math.abs(x) > Math.abs(y) * 1.5) {
          const direction = x < 0 ? 1 : -1;
          change(active + direction, direction);
        }
      });
      stage.addEventListener('pointercancel', () => { start = undefined; });
    }
    update();
  }
}
