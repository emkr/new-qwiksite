export const moduleFonts = {
  sans: { label: 'System sans', family: 'system-ui, sans-serif' },
  serif: { label: 'Georgia', family: 'Georgia, serif' },
  humanist: { label: 'Trebuchet', family: '"Trebuchet MS", sans-serif' },
  mono: { label: 'Courier', family: '"Courier New", monospace' },
};

const hex = /^#[\da-f]{6}$/i;
const fontKeys = new Set(['headingFont', 'bodyFont']);
const colorKeys = new Set(['background', 'benefitsBackground', 'textColor']);

export const isStyleColor = (value) => typeof value === 'string' && hex.test(value);

export function isModuleAppearance(value) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([key, option]) =>
      fontKeys.has(key) ? typeof option === 'string' && Object.hasOwn(moduleFonts, option) :
        colorKeys.has(key) && isStyleColor(option));
}

export function moduleBackgrounds(settings, appearance) {
  return settings.backgrounds.map(({ key, default: color }) => appearance[key] ?? color);
}

function luminance(color) {
  const channels = color.slice(1).match(/../g).map((channel) => {
    const srgb = parseInt(channel, 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

export function contrastRatio(foreground, background) {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function paintSurface(surface, background, textColor, defaultBackground) {
  const color = background ?? defaultBackground;
  surface.style.backgroundColor = surface.hasAttribute('data-carousel-surface')
    ? `var(--active-slide-background, ${color ?? 'transparent'})`
    : color ?? '';
  const backing = background ?? defaultBackground ?? '#ffffff';
  const automatic = contrastRatio('#000000', backing) >= contrastRatio('#ffffff', backing)
    ? '#000000' : '#ffffff';
  const foreground = textColor ?? (background ? automatic : '');
  surface.toggleAttribute('data-style-text', Boolean(foreground));
  if (foreground) surface.style.setProperty('--module-foreground', foreground);
  else surface.style.removeProperty('--module-foreground');
}

export function applyModuleAppearance(surface, settings, appearance) {
  if (!surface) return;
  const { styles, backgrounds } = settings;
  const heading = styles.includes('heading-font') ? moduleFonts[appearance.headingFont]?.family : '';
  const body = styles.includes('body-font') ? moduleFonts[appearance.bodyFont]?.family : '';
  const text = styles.includes('text-color') ? appearance.textColor : undefined;
  surface.style.setProperty('--module-heading-font', heading ?? '');
  surface.style.setProperty('--module-body-font', body ?? '');
  if (backgrounds.length === 2) {
    surface.style.backgroundColor = backgrounds[0].default;
    const targets = ['primary', 'secondary'];
    for (const [index, { key, default: color }] of backgrounds.entries()) {
      const target = surface.querySelector(`[data-style-surface="${targets[index]}"]`);
      if (target) paintSurface(target, appearance[key], text, color);
    }
  } else {
    const background = backgrounds[0];
    paintSurface(surface, appearance[background?.key], text, background?.default);
  }
}
