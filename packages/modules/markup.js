import { isLinkUrl } from './link-url.js';

const elements = new Set([
  'article', 'section', 'header', 'footer', 'div', 'span', 'p',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'blockquote', 'strong', 'em', 'small', 'code', 'pre', 'br', 'hr', 'a', 'time', 'details', 'summary', 'img',
]);
const attributes = new Set(['class', 'title', 'aria-label', 'data-density', 'data-swatch', 'data-spacing',
  'data-style-surface', 'data-layout-column', 'data-carousel', 'data-carousel-controls', 'data-carousel-surface',
  'data-carousel-slide', 'data-carousel-dots', 'data-carousel-arrows', 'data-carousel-motion', 'data-carousel-duration',
  'data-carousel-dots-list', 'data-carousel-arrows-list', 'data-carousel-parallax', 'data-carousel-media', 'data-module-style',
  'data-arrow-style', 'data-dot-style', 'data-slide-background', 'data-slide-text-color']);
const spacingAttributes = new Map([
  ['data-preview-padding', 'padding'],
  ['data-preview-gap', 'gap'],
  ['data-preview-layout-gap', 'layoutGap'],
]);

function bindings(text, fields, fail, node) {
  return text.split(/(\{\{[^{}]*\}\})/g).map((part, index) => {
    if (index % 2 === 0) {
      if (part.includes('{{') || part.includes('}}')) fail('Unclosed field binding.', node);
      return part;
    }
    const token = part.slice(2, -2).trim();
    const [field, property, extra] = token.split('.');
    const type = fields.get(field)?.type;
    if (type === 'link' && ['title', 'url', 'target'].includes(property) && extra === undefined) {
      return { field, property };
    }
    if (!type || ['repeater', 'relationship', 'link', 'image', 'gallery'].includes(type) || property !== undefined) {
      fail(`Unknown field binding "${token}".`, node);
    }
    return { field };
  });
}

export function compileMarkup(template, fields, fail) {
  if (!template) return [];
  if (!template.sourceCodeLocation?.endTag || template.attrs.length) {
    fail('Use a <template> with an explicit closing tag and no attributes.', template);
  }

  const types = new Map(fields.map((field) => [field.name, field]));
  const spacingKeys = new Set();

  function compileNodes(nodes, scope, inRepeat = false, inCarouselSlide = false) {
    return nodes.filter((node) => node.nodeName !== '#comment').map((node) => {
      if (node.nodeName === '#text') return { text: bindings(node.value, scope, fail, node) };
      if (!elements.has(node.tagName) || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
        fail(`Unsupported preview element <${node.tagName}>.`, node);
      }

      const compiled = { tag: node.tagName, attributes: [] };
      const image = node.attrs.find(({ name }) => name === 'data-image');
      if (node.tagName === 'img' && !image) {
        const source = node.attrs.find(({ name }) => name === 'src')?.value;
        const hasAlt = node.attrs.some(({ name }) => name === 'alt');
        if (!/^preview-media\/[a-z0-9][a-z0-9-]*\.webp$/.test(source ?? '') || !hasAlt) {
          fail('Preview images need a local preview-media WebP source and an alt attribute.', node);
        }
      }
      const repeat = node.attrs.find(({ name }) => name === 'data-each');
      let bindingScope = scope;
      if (repeat) {
        const field = scope.get(repeat.value);
        if (!field || !['repeater', 'relationship'].includes(field.type)) {
          fail('data-each needs a repeater or relationship field name.', node);
        }
        compiled.repeat = repeat.value;
        bindingScope = new Map([...scope].filter(([, item]) => !['repeater', 'relationship'].includes(item.type)));
        const rowFields = field.type === 'relationship' ? [{ name: 'label', type: 'text' }] : field.fields;
        for (const item of rowFields) bindingScope.set(item.name, item);
      }
      for (const { name, value } of node.attrs) {
        if (name === 'data-each') continue;
        const spacingKind = spacingAttributes.get(name);
        if (spacingKind) {
          const match = spacingKind === 'padding'
            ? /^(?:([a-z][a-z0-9-]{0,47})\s+)?(\d{1,3})\s+(\d{1,3})$/.exec(value.trim())
            : /^([a-z][a-z0-9-]{0,47})\s+(\d{1,3})\s+(\d{1,3})$/.exec(value.trim());
          if (!match || repeat || (inRepeat && !(inCarouselSlide && spacingKind === 'gap')) ||
              (spacingKind === 'padding' && !['section', 'article', 'div', 'header', 'footer'].includes(node.tagName))) {
            fail('Set preview padding on a content container and use named preview gaps outside repeated rows or inside carousel slide content.', node);
          }
          const key = match[1] ?? 'padding';
          const [min, max] = match.slice(-2).map(Number);
          if (min >= max || max > 256 || spacingKeys.has(key) ||
              /^(?:padding-|gap-(?:desktop|tablet|mobile)-)/.test(key)) {
            fail('Preview spacing needs a unique name and increasing bounds from 0 to 256 pixels.', node);
          }
          spacingKeys.add(key);
          (compiled.spacing ??= []).push({ kind: spacingKind, key, min, max });
          continue;
        }
        if (name === 'data-image') {
          if (node.tagName !== 'img' || bindingScope.get(value)?.type !== 'image' ||
              node.attrs.some((attribute) => ['src', 'alt', 'title'].includes(attribute.name))) {
            fail('data-image needs an image field on an <img> without src, alt, or title.', node);
          }
          compiled.image = value;
          continue;
        }
        if (name === 'data-gallery') {
          const empty = node.childNodes.every((child) => child.nodeName === '#comment' ||
            (child.nodeName === '#text' && !child.value.trim()));
          if (!['div', 'section'].includes(node.tagName) || !empty || bindingScope.get(value)?.type !== 'gallery') {
            fail('data-gallery needs an empty <div> or <section> and a gallery field name.', node);
          }
          compiled.gallery = value;
          continue;
        }
        if (name === 'data-lines') {
          const empty = node.childNodes.every((child) => child.nodeName === '#comment' ||
            (child.nodeName === '#text' && !child.value.trim()));
          if (node.tagName !== 'ul' || repeat || !empty || bindingScope.get(value)?.type !== 'textarea') {
            fail('data-lines needs an empty <ul> and a textarea field name.', node);
          }
          compiled.lines = value;
          continue;
        }
        if (name === 'data-if') {
          const type = bindingScope.get(value)?.type;
          if (!['true-false', 'repeater', 'relationship', 'date-range', 'checkbox', 'gallery'].includes(type)) {
            fail('data-if needs a true-false, repeater, relationship, date-range, checkbox, or gallery field name.', node);
          }
          compiled.condition = value;
          continue;
        }
        if (!attributes.has(name) && !(node.tagName === 'a' && ['href', 'target', 'rel'].includes(name)) &&
            !(node.tagName === 'img' && ['src', 'alt'].includes(name)) &&
            !(name === 'datetime' && node.tagName === 'time')) {
          fail(`Unsupported preview attribute "${name}".`, node);
        }
        const parts = bindings(value, bindingScope, fail, node);
        if (name === 'data-style-surface' && !['primary', 'secondary'].includes(value)) {
          fail('Use primary or secondary for data-style-surface.', node);
        }
        if (name === 'data-layout-column' && !/^[a-z][a-z0-9-]{0,47}$/.test(value)) {
          fail('Use a lowercase slug for data-layout-column.', node);
        }
        if (name === 'href' && parts.length === 1 && value.trim() &&
            !isLinkUrl(value, 'https://example.invalid')) {
          fail('A literal href needs a relative path or an HTTP, HTTPS, mailto, or tel URL.', node);
        }
        if (name === 'class' && parts.length > 1) fail('Use literal Tailwind classes in class attributes.', node);
        compiled.attributes.push({ name, parts });
      }
      const carouselSlide = repeat && !inRepeat && node.attrs.some(({ name }) => name === 'data-carousel-slide');
      compiled.children = compileNodes(node.childNodes, bindingScope, inRepeat || Boolean(repeat),
        inCarouselSlide || Boolean(carouselSlide));
      return compiled;
    });
  }

  return compileNodes(template.content.childNodes, types);
}
