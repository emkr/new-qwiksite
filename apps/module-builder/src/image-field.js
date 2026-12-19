import { button, createEditorDialog, element, fieldGroup } from './controls.js';
import { fieldChanged, registerFieldState } from './field-state.js';
import { createIcon } from './icons.js';
import { createGallerySelection } from './gallery-selection.js';
import { showSaveToast } from './save-toasts.js';
import { deleteMedia, getMedia, isMissingUpload, isUpload, listMedia, loadMedia, metadataFields, paintMediaImage, refreshMedia,
  saveMediaMetadata, uploadMedia } from './media-library.js';

const imagePickers = new WeakMap();

export function openImagePicker(field, trigger, mount, onSelect) {
  imagePickers.get(field)?.(trigger, mount, onSelect);
}

export function renderImageField(field, { id }) {
  const multiple = field.type === 'gallery';
  let value = multiple ? [] : field.default?.id ?? '';
  let selected = '';
  let busy = false;
  let drafts = new Map();
  let dragDepth = 0;
  let selecting = false;
  let pendingDeletion = [];
  let matchingUploads = [];
  let opener;
  let onPick;
  const selectedUploads = new Set();
  const pickedImages = new Set();

  const thumbnail = element('img', undefined, 'image-field-thumb');
  thumbnail.dataset.mediaThumbnail = '';
  const caption = element('span');
  const open = button('Choose image', 'image-field-open');
  open.setAttribute('aria-haspopup', 'dialog');
  const remove = button('Remove image', 'image-field-remove');
  remove.hidden = field.required;
  const row = element('div', undefined, 'image-field-row');
  const ordered = multiple ? createGallerySelection({
    id, required: field.required, picker: open,
    onChange(ids) {
      value = ids;
      updateGalleryCaption();
      fieldChanged(group);
    },
  }) : null;
  if (multiple) row.append(caption, open);
  else row.append(thumbnail, caption, open, remove);

  const { dialog, heading, actions, confirm } = createEditorDialog({
    id: `${id}:media`,
    title: multiple ? 'Choose gallery images' : `Choose ${field.label.toLowerCase()}`,
    closeLabel: 'Close media gallery',
    confirmLabel: multiple ? 'Use images' : 'Use image',
  });
  dialog.classList.add('media-dialog');
  open.setAttribute('aria-controls', dialog.id);

  const browser = element('div', undefined, 'media-browser');
  const gallery = element('div', undefined, 'media-gallery');
  gallery.setAttribute('role', 'group');
  gallery.setAttribute('aria-label', 'Media gallery');
  const search = element('input');
  search.type = 'search';
  search.placeholder = 'Search images';
  search.setAttribute('aria-label', 'Search images');
  const searchField = element('div', undefined, 'media-search');
  searchField.append(createIcon('search'), search);
  const upload = element('input');
  upload.type = 'file';
  upload.accept = 'image/jpeg,image/png,image/webp,image/gif';
  upload.multiple = true;
  upload.hidden = true;
  const uploadButton = button('Choose files', 'editor-dialog-button editor-dialog-confirm media-upload');
  uploadButton.addEventListener('click', () => upload.click());
  const toolbar = element('div', undefined, 'media-toolbar');
  const selectButton = button('Select images', 'editor-dialog-button media-select');
  selectButton.setAttribute('aria-pressed', 'false');
  toolbar.append(searchField, selectButton);
  const bulkActions = element('div', undefined, 'media-bulk-actions');
  const selectionCount = element('span', undefined, 'media-selection-count');
  selectionCount.setAttribute('role', 'status');
  const selectAll = button('Select all', 'editor-dialog-button');
  const clearSelection = button('Clear selection', 'editor-dialog-button');
  const deleteSelected = button('Delete selected', 'editor-dialog-button media-delete-image');
  deleteSelected.prepend(createIcon('remove'));
  const selectionActions = element('div', undefined, 'media-selection-actions');
  selectionActions.append(selectAll, clearSelection, deleteSelected);
  bulkActions.append(selectionCount, selectionActions);
  bulkActions.hidden = true;
  const status = element('p', undefined, 'media-status');
  status.setAttribute('role', 'status');
  status.hidden = true;
  const pickedCount = element('p', undefined, 'media-picked-count');
  pickedCount.setAttribute('role', 'status');
  pickedCount.hidden = true;
  const uploadPanel = element('div', undefined, 'media-upload-panel');
  const dropZone = element('div', undefined, 'media-drop-zone');
  const uploadIcon = element('span', undefined, 'media-upload-icon');
  uploadIcon.append(createIcon('upload'));
  dropZone.append(
    uploadIcon,
    element('h4', 'Drop images here', 'media-upload-title'),
    element('p', 'JPEG, PNG, WebP, or GIF. Up to 8 MB per image.', 'media-upload-description'),
    uploadButton,
    upload,
  );
  uploadPanel.append(dropZone);
  const uploadErrors = element('ul', undefined, 'media-upload-errors');
  uploadErrors.setAttribute('aria-label', 'Upload errors');
  uploadErrors.hidden = true;
  browser.append(toolbar, bulkActions, gallery);

  const details = element('section', undefined, 'media-details');
  details.setAttribute('aria-label', 'Image metadata');
  const image = element('img', undefined, 'media-detail-image');
  const inputs = new Map();
  const detailsHeading = element('h4', 'Image details', 'media-details-heading');
  const detailFields = element('div', undefined, 'media-detail-fields');
  const emptyDetails = element('p', 'Select an image to edit its details.', 'media-details-empty');
  details.append(detailsHeading, emptyDetails, detailFields);
  detailFields.append(image);
  for (const [key, label, max] of metadataFields) {
    const multiline = key === 'alt' || key === 'description';
    const input = element(multiline ? 'textarea' : 'input');
    input.id = `${id}:media:metadata:${key}`;
    input.maxLength = max;
    if (multiline) input.rows = 2;
    const inputLabel = element('label', label, 'field-label');
    inputLabel.htmlFor = input.id;
    const field = element('div', undefined, 'field');
    field.append(inputLabel, input);
    detailFields.append(field);
    inputs.set(key, input);
    input.addEventListener('input', () => {
      drafts.set(selected, Object.fromEntries([...inputs].map(([name, control]) => [name, control.value])));
      updateActions();
    });
  }
  const saveMetadata = button('Save metadata', 'editor-dialog-button media-save-metadata');
  const deleteButton = button('Delete image', 'editor-dialog-button media-delete-image');
  deleteButton.prepend(createIcon('remove'));
  const detailActions = element('div', undefined, 'media-detail-actions');
  detailActions.append(saveMetadata, deleteButton);
  detailFields.append(detailActions);
  const layout = element('div', undefined, 'media-dialog-layout');
  layout.append(browser, details);
  const tabs = element('div', undefined, 'media-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Image source');
  const galleryTab = button('Gallery', 'media-tab');
  galleryTab.prepend(createIcon('gallery'));
  const uploadTab = button('Upload', 'media-tab');
  uploadTab.prepend(createIcon('upload'));
  const sections = [[uploadTab, uploadPanel, 'upload'], [galleryTab, layout, 'gallery']];
  for (const [tab, panel, name] of sections) {
    tab.id = `${id}:media-tab:${name}`;
    panel.id = `${id}:media-panel:${name}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    tabs.append(tab);
  }
  heading.after(tabs);
  const notices = element('div', undefined, 'media-notices');
  notices.append(uploadErrors);
  const track = element('div', undefined, 'media-panel-track');
  track.dataset.activePanel = 'upload';
  track.append(uploadPanel, layout);
  const viewport = element('div', undefined, 'media-panel-viewport');
  viewport.append(track);
  actions.prepend(status, pickedCount);
  dialog.append(notices, viewport, actions);
  const confirmation = createEditorDialog({
    id: `${id}:media-delete`,
    title: 'Delete uploaded image?',
    closeLabel: 'Close delete confirmation',
    confirmLabel: 'Delete image',
  });
  confirmation.confirm.classList.add('media-delete-confirm');
  const deleteMessage = element('p', undefined, 'editor-dialog-message');
  deleteMessage.id = `${id}:media-delete-message`;
  confirmation.dialog.setAttribute('aria-describedby', deleteMessage.id);
  confirmation.dialog.append(deleteMessage, confirmation.actions);
  const group = fieldGroup(field.label, row, ...(ordered ? [ordered.empty, ordered.list] : []), dialog, confirmation.dialog);
  if (multiple) group.dataset.galleryField = '';
  else group.dataset.imageField = '';

  function showStatus(message = '') {
    status.textContent = message;
    status.hidden = !message;
  }

  function updateGalleryCaption() {
    const count = value.length;
    caption.textContent = count ? `${count} ${count === 1 ? 'image' : 'images'}` : '';
    caption.hidden = !count;
    open.textContent = count ? 'Edit gallery' : 'Choose images';
  }

  function updateSummary() {
    if (ordered) {
      updateGalleryCaption();
      ordered.write(value);
      return;
    }
    thumbnail.dataset.mediaImage = caption.dataset.mediaLabel = value;
    open.textContent = value ? 'Change image' : 'Choose image';
    remove.hidden = field.required || !value;
    refreshMedia(row);
  }

  function updateActions() {
    uploadButton.disabled = busy;
    selectButton.disabled = busy;
    selectButton.hidden = !selecting && !listMedia().some((asset) => isUpload(asset.id));
    selectButton.setAttribute('aria-pressed', String(selecting));
    selectButton.textContent = selecting ? 'Done selecting' : 'Select images';
    bulkActions.hidden = !selecting;
    selectionCount.textContent = `${selectedUploads.size} selected`;
    selectAll.disabled = busy || !matchingUploads.length;
    clearSelection.disabled = busy || !selectedUploads.size;
    deleteSelected.disabled = busy || !selectedUploads.size;
    confirm.hidden = track.dataset.activePanel === 'upload';
    confirm.disabled = busy || selecting || (multiple ? field.required && !pickedImages.size : !getMedia(selected));
    pickedCount.hidden = !multiple || selecting || track.dataset.activePanel === 'upload';
    pickedCount.textContent = multiple ? `${pickedImages.size} selected for this gallery` : '';
    saveMetadata.disabled = busy || !drafts.has(selected);
    deleteButton.hidden = !isUpload(selected);
    deleteButton.disabled = busy || !getMedia(selected);
    for (const input of inputs.values()) input.disabled = busy;
    for (const item of gallery.querySelectorAll('button')) {
      item.disabled = busy || (selecting && !isUpload(item.dataset.id));
    }
  }

  function selectTab(tab, focus = false) {
    if (tab === uploadTab && selecting) {
      selecting = false;
      selectedUploads.clear();
      showDetails();
    }
    for (const [control, panel, name] of sections) {
      const active = control === tab;
      control.setAttribute('aria-selected', String(active));
      control.tabIndex = active ? 0 : -1;
      panel.inert = !active;
      panel.setAttribute('aria-hidden', String(!active));
      if (active) track.dataset.activePanel = name;
    }
    clearDrag();
    updateActions();
    if (focus) tab.focus({ preventScroll: true });
  }

  for (const [tab] of sections) {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', (event) => {
      const next = { Home: uploadTab, End: galleryTab, ArrowLeft: tab === galleryTab ? uploadTab : galleryTab,
        ArrowRight: tab === galleryTab ? uploadTab : galleryTab }[event.key];
      if (!next) return;
      event.preventDefault();
      selectTab(next, true);
    });
  }

  function showDetails() {
    const metadata = drafts.get(selected) ?? getMedia(selected);
    detailFields.hidden = selecting || !metadata;
    emptyDetails.hidden = !detailFields.hidden;
    emptyDetails.textContent = selecting ? 'Select uploaded images to delete.' : 'Select an image to edit its details.';
    if (!detailFields.hidden) {
      paintMediaImage(image, selected);
      for (const [key, input] of inputs) input.value = metadata[key] ?? '';
    }
    for (const tile of gallery.querySelectorAll('button')) {
      const pressed = selecting ? selectedUploads.has(tile.dataset.id) :
        multiple ? pickedImages.has(tile.dataset.id) : tile.dataset.id === selected;
      tile.setAttribute('aria-pressed', String(pressed));
    }
    updateActions();
  }

  function renderGallery() {
    const query = search.value.toLocaleLowerCase().trim();
    const matches = listMedia().filter((asset) => [asset.title, asset.alt, asset.caption, asset.description]
      .some((part) => part?.toLocaleLowerCase().includes(query)));
    matchingUploads = matches.map(({ id }) => id).filter(isUpload);
    gallery.replaceChildren(...matches.map((asset) => {
      const tile = button('', 'media-tile');
      tile.dataset.id = asset.id;
      const photo = element('img');
      photo.loading = 'lazy';
      paintMediaImage(photo, asset.id, true);
      const selectedBadge = element('span', undefined, 'media-selected-badge');
      selectedBadge.setAttribute('aria-hidden', 'true');
      selectedBadge.append(createIcon('check'));
      tile.append(photo, selectedBadge, element('span', asset.title || 'Untitled image', 'media-tile-label'));
      tile.addEventListener('click', () => {
        if (selecting) {
          if (!selectedUploads.delete(asset.id)) selectedUploads.add(asset.id);
        } else if (multiple) {
          if (pickedImages.delete(asset.id)) selected = [...pickedImages].at(-1) ?? '';
          else {
            pickedImages.add(asset.id);
            selected = asset.id;
          }
        } else selected = asset.id;
        showDetails();
      });
      return tile;
    }));
    if (!matches.length) gallery.append(element('p', query ? 'No matching images.' : 'No images yet.', 'media-empty'));
    showDetails();
  }

  async function run(task, message) {
    if (busy) return;
    busy = true;
    showStatus(message);
    updateActions();
    try {
      showStatus(await task());
    } catch (error) {
      showStatus(error.message);
    } finally {
      busy = false;
      updateActions();
    }
  }

  async function persistSelection() {
    const draft = drafts.get(selected);
    if (!draft) return;
    await saveMediaMetadata(selected, draft);
    drafts.delete(selected);
    renderGallery();
    const message = 'Image details saved.';
    showSaveToast(message);
    return message;
  }

  function uploadBatch(files) {
    if (!files.length || busy || selecting) return;
    uploadErrors.replaceChildren();
    uploadErrors.hidden = true;
    run(async () => {
      let firstUploaded;
      let uploadedCount = 0;
      for (const [index, file] of files.entries()) {
        showStatus(`Uploading ${index + 1} of ${files.length}…`);
        try {
          const uploaded = await uploadMedia(file);
          firstUploaded ??= uploaded;
          if (multiple) pickedImages.add(uploaded.id);
          uploadedCount++;
        } catch (error) {
          uploadErrors.append(element('li', `${file.name}: ${error.message}`));
        }
      }
      if (dialog.open && firstUploaded) {
        selected = firstUploaded.id;
        search.value = '';
        renderGallery();
        selectTab(galleryTab, track.dataset.activePanel === 'upload');
      }
      uploadErrors.hidden = uploadedCount === files.length;
      const uploadedMessage = `Uploaded ${uploadedCount} ${uploadedCount === 1 ? 'image' : 'images'}.`;
      if (uploadedCount) showSaveToast(uploadedMessage);
      return uploadedCount === files.length
        ? uploadedMessage
        : `Uploaded ${uploadedCount} of ${files.length} images. See upload errors above.`;
    }, 'Preparing upload…');
  }

  function carriesFiles(event) {
    return event.dataTransfer?.types.includes('Files');
  }

  function clearDrag() {
    dragDepth = 0;
    dropZone.removeAttribute('data-file-drag');
  }

  dropZone.addEventListener('dragenter', (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    dragDepth++;
    if (!busy) dropZone.setAttribute('data-file-drag', '');
  });
  dropZone.addEventListener('dragleave', () => {
    if (dragDepth > 0 && --dragDepth === 0) clearDrag();
  });
  dialog.addEventListener('dragover', (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    const allowed = !uploadPanel.inert && dropZone.contains(event.target) && !busy;
    event.dataTransfer.dropEffect = allowed ? 'copy' : 'none';
    dropZone.toggleAttribute('data-file-drag', allowed);
  });
  dialog.addEventListener('drop', (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    clearDrag();
    if (!uploadPanel.inert && dropZone.contains(event.target)) uploadBatch([...event.dataTransfer.files]);
  });
  dialog.addEventListener('close', () => {
    clearDrag();
    if (dialog.parentElement !== group) group.append(dialog, confirmation.dialog);
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    opener = undefined;
    onPick = undefined;
  });

  search.addEventListener('input', renderGallery);
  function launch(trigger, mount, onSelect) {
    if (busy || dialog.open) return;
    opener = trigger;
    onPick = onSelect;
    if (mount) mount.append(dialog, confirmation.dialog);
    pickedImages.clear();
    if (multiple) {
      for (const id of value) if (!isMissingUpload(id)) pickedImages.add(id);
      selected = [...pickedImages].at(-1) ?? '';
    } else selected = value;
    selecting = false;
    selectedUploads.clear();
    drafts = new Map();
    search.value = '';
    uploadErrors.replaceChildren();
    uploadErrors.hidden = true;
    renderGallery();
    const firstTab = multiple ? galleryTab : uploadTab;
    selectTab(firstTab);
    dialog.showModal();
    firstTab.focus({ preventScroll: true });
    run(async () => {
      await loadMedia();
      if (dialog.open) {
        if (multiple) {
          for (const id of pickedImages) if (!getMedia(id)) pickedImages.delete(id);
          if (!pickedImages.has(selected)) selected = [...pickedImages].at(-1) ?? '';
        }
        renderGallery();
      }
    }, 'Loading media…');
  }
  function openFromEditor() { launch(open); }
  open.addEventListener('click', openFromEditor);
  if (!multiple) imagePickers.set(group, launch);
  remove.addEventListener('click', () => {
    value = '';
    updateSummary();
    fieldChanged(group);
    open.focus();
  });
  upload.addEventListener('change', () => {
    const files = [...upload.files];
    upload.value = '';
    uploadBatch(files);
  });
  saveMetadata.addEventListener('click', () => run(persistSelection, 'Saving metadata…'));
  selectButton.addEventListener('click', () => {
    selecting = !selecting;
    selectedUploads.clear();
    showStatus();
    showDetails();
  });
  selectAll.addEventListener('click', () => {
    selectedUploads.clear();
    for (const id of matchingUploads) selectedUploads.add(id);
    showDetails();
  });
  clearSelection.addEventListener('click', () => {
    selectedUploads.clear();
    showDetails();
    (selectAll.disabled ? search : selectAll).focus({ preventScroll: true });
  });

  function confirmDeletion(ids) {
    if (busy || !ids.length) return;
    pendingDeletion = ids;
    const multiple = ids.length > 1;
    confirmation.heading.textContent = multiple ? `Delete ${ids.length} uploaded images?` : 'Delete uploaded image?';
    confirmation.confirm.textContent = multiple ? `Delete ${ids.length} images` : 'Delete image';
    const subject = multiple ? `${ids.length} selected images` : `“${getMedia(ids[0])?.title || 'Untitled image'}”`;
    deleteMessage.textContent = `Delete ${subject} from the media gallery? Any module using a deleted image will have its image cleared.`;
    confirmation.dialog.showModal();
    confirmation.cancel.focus();
  }

  deleteButton.addEventListener('click', () => confirmDeletion([selected]));
  deleteSelected.addEventListener('click', () => confirmDeletion([...selectedUploads]));
  confirmation.confirm.addEventListener('click', () => {
    const targets = pendingDeletion;
    if (!targets.length || !confirmation.dialog.open) return;
    confirmation.dialog.close();
    run(async () => {
      await deleteMedia(targets);
      for (const id of targets) {
        drafts.delete(id);
        pickedImages.delete(id);
      }
      if (targets.includes(selected)) selected = [...pickedImages].at(-1) ?? '';
      selecting = false;
      selectedUploads.clear();
      if (dialog.open) {
        renderGallery();
        search.focus({ preventScroll: true });
      }
      const message = targets.length === 1 ? 'Image deleted.' : `${targets.length} images deleted.`;
      showSaveToast(message);
      return message;
    }, targets.length === 1 ? 'Deleting image…' : 'Deleting images…');
  });
  confirm.addEventListener('click', () => {
    if (multiple ? field.required && !pickedImages.size : !selected) return;
    run(async () => {
      await persistSelection();
      if (!dialog.open) return;
      const next = multiple ? [...pickedImages].filter((id) => getMedia(id)) : selected;
      if (multiple && value.length === next.length && value.every((id, index) => id === next[index])) {
        dialog.close();
        return;
      }
      value = next;
      updateSummary();
      fieldChanged(group);
      onPick?.(value);
      dialog.close();
    }, 'Saving image…');
  });

  updateSummary();
  return registerFieldState(group, {
    read: () => multiple ? [...value] : value,
    write(saved) {
      const isImageId = (id) => typeof id === 'string' && /^(?:stock-[a-z0-9][a-z0-9-]{0,75}|[a-f0-9]{32})$/.test(id);
      if (multiple) {
        if (!Array.isArray(saved)) return;
        value = [...new Set(saved.filter(isImageId))];
      } else {
        if (saved !== '' && !isImageId(saved)) return;
        value = saved;
      }
      updateSummary();
    },
  });
}
