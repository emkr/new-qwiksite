import { button, element } from './controls.js';
import { enableDragReorder } from './drag-reorder.js';
import { createIcon } from './icons.js';
import { getMedia, refreshMedia } from './media-library.js';

export function createGallerySelection({ id: fieldId, required, onChange, picker }) {
  const empty = element('p', 'No images selected.', 'gallery-field-empty');
  const list = element('ol', undefined, 'gallery-field-list');
  list.setAttribute('aria-label', 'Gallery image order');

  function sync() {
    const items = [...list.children];
    empty.hidden = items.length > 0;
    for (const [index, row] of items.entries()) {
      row.querySelector('.gallery-field-grip').disabled = items.length < 2;
      row.querySelector('.gallery-field-remove').disabled = required && items.length === 1;
      row.querySelector('.gallery-field-position').textContent = String(index + 1);
    }
    return items.map((item) => item.dataset.galleryImage);
  }

  function createRow(id) {
    const row = element('li', undefined, 'gallery-field-item');
    row.dataset.galleryImage = id;
    const title = () => getMedia(id)?.title || 'Image';
    const grip = button('', 'gallery-field-grip');
    const reorderLabel = element('span', 'Reorder', 'sr-only');
    reorderLabel.id = `${fieldId}:${id}:reorder`;
    grip.append(createIcon('columnGrip'), reorderLabel);
    grip.setAttribute('aria-description', 'Drag to reorder or use the Up and Down arrow keys');
    const image = element('img', undefined, 'image-field-thumb');
    image.dataset.mediaImage = id;
    image.dataset.mediaThumbnail = '';
    const caption = element('span', undefined, 'gallery-field-title');
    caption.id = `${fieldId}:${id}:title`;
    caption.dataset.mediaLabel = id;
    grip.setAttribute('aria-labelledby', `${reorderLabel.id} ${caption.id}`);
    const position = element('span', undefined, 'gallery-field-position');
    position.setAttribute('aria-hidden', 'true');
    const remove = button('', 'gallery-field-remove');
    const removeLabel = element('span', 'Remove', 'sr-only');
    const removeScope = element('span', 'from this gallery', 'sr-only');
    removeLabel.id = `${fieldId}:${id}:remove`;
    removeScope.id = `${fieldId}:${id}:scope`;
    remove.setAttribute('aria-labelledby', `${removeLabel.id} ${caption.id} ${removeScope.id}`);
    remove.append(createIcon('close'), removeLabel, removeScope);
    row.append(grip, image, caption, position, remove);
    function move(before) {
      list.insertBefore(row, before);
      onChange(sync());
    }
    grip.addEventListener('keydown', (event) => {
      if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      const sibling = event.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
      if (!sibling) return;
      event.preventDefault();
      move(event.key === 'ArrowUp' ? sibling : sibling.nextElementSibling);
      grip.focus({ preventScroll: true });
    });
    enableDragReorder({ handle: grip, item: row, getLabel: title, onDrop: move,
      dropOnRow: true, touchHold: true, canStart: () => list.children.length > 1 });
    remove.addEventListener('click', () => {
      if (required && list.children.length === 1) return;
      const neighbor = row.nextElementSibling ?? row.previousElementSibling;
      row.remove();
      onChange(sync());
      (neighbor?.querySelector('.gallery-field-remove:not(:disabled)') ?? picker).focus({ preventScroll: true });
    });
    return row;
  }

  return {
    empty, list,
    write(ids) {
      list.replaceChildren(...ids.map(createRow));
      sync();
      refreshMedia(list);
    },
  };
}
