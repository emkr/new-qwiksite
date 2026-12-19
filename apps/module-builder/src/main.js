import './style.css';
import styles from './builder.module.css';
import { createIcon } from './icons.js';
import { button, createEditorDialog, element, searchableDropdown } from './controls.js';
import { fieldChanged, plainFieldText, readFieldValue, textareaListValue, writeFieldValue } from './field-state.js';
import { createFieldRenderer } from './fields.js';
import { createEditorRenderer } from './module-editor.js';
import { autosaveWorkspace, loadWorkspace } from './workspace.js';
import { WorkspaceHistory } from './workspace-history.js';
import { showSaveToast } from './save-toasts.js';
import { enableDragReorder } from './drag-reorder.js';
import { availablePreviewSpacing, renderModulePreview } from './module-preview.js';
import { enablePreviewSpacing, normalizePreviewSpacing, resetDeviceSpacing } from './preview-spacing.js';
import { createModuleSettings } from './module-settings.js';
import { applyModuleAppearance, isModuleAppearance } from './module-appearance.js';
import { mountColumnLayout } from './module-layout.js';
import { mountPreviewCarousels } from './preview-carousel.js';
import { isModuleLayout, resolveColumnOrder } from './module-layout-value.js';
import { repeaterRowFields } from './repeater.js';
import { openImagePicker } from './image-field.js';
import { isMissingUpload, loadMedia, mediaChanges, refreshMedia, registerStockImages } from './media-library.js';

import.meta.glob('../../../packages/modules/templates/*/*.css', { eager: true });

const catalogView = document.querySelector('#module-catalog');
const moduleToolbar = document.querySelector('#module-toolbar');
const previewToolbar = document.querySelector('#preview-toolbar');
const previewDevices = document.querySelector('#preview-devices');
const previewAll = document.querySelector('#preview-all');
const undo = document.querySelector('#workspace-undo');
const redo = document.querySelector('#workspace-redo');
const status = document.querySelector('#module-status');
const storageNotice = document.querySelector('#storage-notice');
const storageError = document.querySelector('#storage-error');
const retrySave = document.querySelector('#retry-save');
const saveStatus = document.querySelector('#save-status');
let autosave;
let previewingAll = false;

function snapshotModule(section) {
  return moduleActions.get(section).snapshot();
}

const history = new WorkspaceHistory();
const previousPreviewModes = new Map();
let catalogModules;

function captureWorkspace() {
  return {
    entries: [...catalogView.children].filter((section) => moduleActions.has(section)).map((section) => ({
      key: moduleActions.get(section).key,
      value: snapshotModule(section),
    })),
    removed: [...removedModules],
  };
}

function updateHistoryControls() {
  undo.disabled = !history.canUndo;
  redo.disabled = !history.canRedo;
}

function persistWorkspace({ entries, removed }) {
  if (!autosave) return;
  saveStatus.textContent = 'Saving workspace.';
  autosave.queue(entries.map(({ value }) => value), removed);
}

function saveWorkspace(event) {
  const next = captureWorkspace();
  const editor = document.activeElement;
  const textEditor = event?.target.contains(editor) &&
    editor.matches('textarea, input:is([type="text"], [type="email"], [type="url"]), [contenteditable="true"]');
  history.record(next, textEditor ? editor : undefined, performance.now());
  updateHistoryControls();
  persistWorkspace(next);
}

function restoreWorkspace(direction, message) {
  const previous = captureWorkspace();
  const target = history[direction](previous);
  if (!target) return;
  const byKey = new Map();
  for (const section of catalogView.children) {
    const actions = moduleActions.get(section);
    if (actions) byKey.set(actions.key, section);
    else section.remove();
  }
  const previousValues = new Map(previous.entries.map(({ key, value }) => [key, value]));
  const desired = target.entries.map(({ key, value }) => {
    const existing = byKey.get(key);
    byKey.delete(key);
    const before = previousValues.get(key);
    if (existing && JSON.stringify({ ...value, collapsed: before.collapsed }) === JSON.stringify(before)) return existing;

    const module = catalogModules.find(({ id }) => id === value.id);
    const actions = moduleActions.get(existing);
    const section = renderModule(module, catalogModules, { ...value, collapsed: before?.collapsed ?? value.collapsed }, key);
    const restored = moduleActions.get(section);
    const activeTabs = existing?.querySelectorAll('.tab[aria-selected="true"]') ?? [];
    for (const tab of activeTabs) {
      const match = section.querySelectorAll('.tab')[Array.from(existing.querySelectorAll('.tab')).indexOf(tab)];
      match?.click();
    }
    restored.setPreview(actions?.isPreviewing() ?? previewingAll, false);
    actions?.dispose();
    existing?.remove();
    return section;
  });
  for (const section of byKey.values()) {
    moduleActions.get(section).dispose();
    section.remove();
  }
  for (const [index, section] of desired.entries()) {
    const position = catalogView.children[index];
    if (section !== position) catalogView.insertBefore(section, position ?? null);
  }
  if (!desired.length) catalogView.append(element('p', 'No modules in this workspace.'));
  removedModules.clear();
  for (const id of target.removed) removedModules.add(id);
  const restored = captureWorkspace();
  history.synchronize(restored);
  persistWorkspace(restored);
  updateModuleActions();
  updateHistoryControls();
  status.textContent = message;
}

// Both controls stay available in the toolbar when switching editing modes.
undo.append(createIcon('undo'));
redo.append(createIcon('redo'));
undo.addEventListener('click', () => restoreWorkspace('undo', 'Change undone.'));
redo.addEventListener('click', () => restoreWorkspace('redo', 'Change redone.'));
catalogView.addEventListener('field-state-change', saveWorkspace);
mediaChanges.addEventListener('change', () => {
  let cleared = false;
  for (const field of catalogView.querySelectorAll('[data-image-field]')) {
    if (!isMissingUpload(readFieldValue(field))) continue;
    writeFieldValue(field, '');
    cleared = true;
  }
  for (const field of catalogView.querySelectorAll('[data-gallery-field]')) {
    const current = readFieldValue(field);
    const remaining = current.filter((id) => !isMissingUpload(id));
    if (remaining.length === current.length) continue;
    writeFieldValue(field, remaining);
    cleared = true;
  }
  refreshMedia(catalogView);
  if (cleared) saveWorkspace();
});
retrySave.addEventListener('click', () => autosave?.retry());
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
const moduleActions = new WeakMap();
const removedModules = new Set();
const animations = new WeakMap();
let nextInstance = 0;

function isFullPagePreview() {
  return previewingAll && !catalogView.querySelector(':scope > [data-page-module-edit]');
}

function syncPreviewButton() {
  const showEditing = isFullPagePreview();
  const label = showEditing ? 'Back to editing' : 'Preview All';
  if (previewAll.textContent !== label) {
    previewAll.replaceChildren(createIcon(showEditing ? 'edit' : 'preview'), label);
  }
}

function updateModuleActions() {
  const sections = [...catalogView.children].filter((section) => moduleActions.has(section));
  previewAll.disabled = !previewingAll && sections.length === 0;
  syncPreviewButton();
  for (const [index, section] of sections.entries()) {
    const { up, down } = moduleActions.get(section);
    up.disabled = index === 0;
    down.disabled = index === sections.length - 1;
  }
}

function animateModuleChange(change) {
  const before = new Map();
  for (const section of catalogView.children) {
    before.set(section, section.getBoundingClientRect().top);
    animations.get(section)?.cancel();
  }
  change();
  updateModuleActions();
  if (motionPreference.matches) return;

  const positions = [...catalogView.children].map((section) => ({
    section,
    offset: before.has(section) ? before.get(section) - section.getBoundingClientRect().top : null,
  }));
  for (const { section, offset } of positions) {
    if (offset === 0) continue;
    const frames = offset === null
      ? [{ opacity: 0, transform: 'translateY(-0.5rem)' }, { opacity: 1, transform: 'translateY(0)' }]
      : [{ transform: `translateY(${offset}px)` }, { transform: 'translateY(0)' }];
    animations.set(section, section.animate(frames, { duration: 300, easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)' }));
  }
}

function focusAction(control) {
  control.focus({ preventScroll: true });
  control.scrollIntoView({ block: 'nearest', behavior: motionPreference.matches ? 'instant' : 'smooth' });
}

function renderModule(module, modules, {
  fields: savedFields, collapsed: savedCollapsed, spacing: savedSpacing, appearance: savedAppearance, layout: savedLayout,
} = {}, instanceId = `module-instance-${nextInstance++}`) {
  const renderedFields = [];
  const spacing = normalizePreviewSpacing(savedSpacing);
  let previewSpacing;
  const appearance = isModuleAppearance(savedAppearance) ? { ...savedAppearance } : {};
  const layout = isModuleLayout(savedLayout) ? { ...savedLayout } : {};
  let columnLayout;
  let layoutOpen = false;
  const renderField = createFieldRenderer({
    sources: {
      modules: modules.filter(({ id }) => id !== module.id)
        .map(({ id, label }) => ({ value: id, label })),
    },
  });
  const section = element('section', undefined, styles.module);
  const header = element('header', undefined, styles.header);
  const heading = element('h2', undefined, styles.title);
  const disclosure = button('', styles.disclosure);
  disclosure.append(createIcon('chevron'), createIcon('module'), element('span', module.label));
  let collapsed = savedCollapsed === true;
  disclosure.setAttribute('aria-expanded', String(!collapsed));
  disclosure.setAttribute('aria-controls', `${instanceId}-body`);
  heading.append(disclosure);
  const actions = element('div', undefined, styles.actions);

  function action(label, icon) {
    const control = button('', styles.action);
    control.prepend(createIcon(icon));
    control.title = label;
    control.setAttribute('aria-label', `${label} ${module.label}`);
    actions.append(control);
    return control;
  }

  actions.append(renderAddModule(modules, { section, instanceId, label: module.label }));
  const settingsButton = action('Settings', 'settings');
  const duplicate = action('Duplicate', 'duplicate');
  const remove = action('Remove', 'remove');
  const up = action('Move up', 'up');
  const down = action('Move down', 'down');
  const preview = action('Preview', 'preview');
  preview.classList.add(styles.previewAction);
  const previewTools = element('div', undefined, styles.previewTools);
  previewTools.setAttribute('role', 'group');
  previewTools.setAttribute('aria-label', `${module.label} controls`);
  const previewSettings = button('', styles.action);
  previewSettings.append(createIcon('settings'));
  previewSettings.setAttribute('aria-label', `Settings ${module.label}`);
  previewSettings.title = 'Settings';
  const editModule = button('', styles.action);
  editModule.append(createIcon('edit'));
  editModule.setAttribute('aria-label', `Edit ${module.label}`);
  editModule.setAttribute('aria-controls', `${instanceId}-body`);
  editModule.title = 'Edit module';
  editModule.addEventListener('click', () => {
    const origin = previewTools.getBoundingClientRect();
    const { backgroundColor, borderRadius } = getComputedStyle(previewTools);
    setPreview(false);
    if (!motionPreference.matches) {
      const toolbar = header.getBoundingClientRect();
      toolbarMotion = header.animate([
        { clipPath: toolbarClip(toolbar, origin, borderRadius), backgroundColor },
        { clipPath: 'inset(0px round 0px)', backgroundColor: getComputedStyle(header).backgroundColor },
      ], toolbarTiming);
    }
    preview.focus({ preventScroll: true });
  });
  previewTools.append(previewSettings, editModule);
  const activeDevice = () => catalogView.closest('main').dataset.previewDevice;
  function getColumnOrder(device) {
    const { columnSwap, layoutColumns = [] } = module.settings;
    const active = device === (activeDevice() ?? 'desktop');
    const width = active && !canvas.hidden ? canvas.clientWidth : undefined;
    const wide = width ? width >= 768 : device === 'desktop';
    const defaultOrder = columnSwap && (wide ? columnSwap : 'text-first');
    return resolveColumnOrder(layout[device] ?? defaultOrder, layoutColumns);
  }

  function applyColumnOrder(animate = false) {
    columnLayout?.apply(getColumnOrder(activeDevice() ?? 'desktop'), animate);
    previewSpacing?.remeasure();
  }

  function setColumnOrder(order, device) {
    if (getColumnOrder(device).every((id, index) => id === order[index])) return;
    layout[device] = order;
    if (device === (activeDevice() ?? 'desktop')) applyColumnOrder(true);
    settings.sync();
    saveWorkspace();
  }
  function resetSpacingForModule(device) {
    if (!resetDeviceSpacing(module.preview, spacing, device)) return false;
    if (device === (activeDevice() ?? 'desktop')) previewSpacing?.restoreSaved();
    settings.sync();
    return true;
  }
  const customTabs = (module.settingsTabs ?? []).map(({ label, children }) =>
    ({ label, children, content: element('div', undefined, 'field-stack') }));
  const slideField = module.fields.find((field) => field.rowColors?.length);
  const slideColors = slideField ? element('fieldset', undefined, 'module-slide-colors') : undefined;
  const slideColorControls = slideField?.rowColors.map((name) => ({
    name,
    control: renderField(slideField.fields.find((field) => field.name === name), `${instanceId}-slide-color-${name}`),
  })) ?? [];
  const slideColorTarget = element('p', undefined, 'module-slide-colors-target');
  if (slideColors) {
    slideColors.hidden = true;
    slideColorTarget.setAttribute('aria-live', 'polite');
    const fields = element('div', undefined, 'module-slide-color-fields');
    fields.append(...slideColorControls.map(({ control }) => control));
    slideColors.append(element('legend', 'Slide colors', 'field-label'), slideColorTarget, fields);
  }
  const styleDefaults = new Map();
  const stylePanels = customTabs.filter(({ label }) => label === 'Styles').map(({ content }) => content);
  const styleOverrides = () => [...styleDefaults].filter(([control, value]) =>
    stylePanels.some((panel) => panel.contains(control)) &&
    JSON.stringify(readFieldValue(control)) !== JSON.stringify(value));
  const settings = createModuleSettings(module, `${instanceId}-settings`, spacing, appearance, {
    customTabs,
    slideColors,
    hasStyleOverrides: () => styleOverrides().length > 0,
    resetStyleOverrides() {
      const overrides = styleOverrides();
      for (const [control, value] of overrides) writeFieldValue(control, value);
      if (overrides.length) refreshSettingsPreview();
    },
    previewDevice: activeDevice,
    isPreviewGuide: (target) => canvas.contains(target) &&
      Boolean(target.closest('.preview-spacing-guide, .preview-column-handle') ||
        (slideColors?.getClientRects().length && target.closest('[data-carousel-controls] button'))),
    getColumnOrder,
    setColumnOrder,
    onLayoutOpen(open) {
      layoutOpen = open;
      columnLayout?.show(open);
    },
    availableSpacing: () => availablePreviewSpacing(module, snapshotModule(section).fields, modules),
    onHighlight(key, device) {
      previewSpacing?.highlight(device === (activeDevice() ?? 'desktop') ? key : undefined);
    },
    onPreviewValue(key, value, device) {
      if (device === (activeDevice() ?? 'desktop')) previewSpacing?.previewValue(key, value);
    },
    onChange(device) {
      if (device === (activeDevice() ?? 'desktop')) previewSpacing?.restoreSaved();
      saveWorkspace();
    },
    onReset(device) {
      if (resetSpacingForModule(device)) {
        saveWorkspace();
        status.textContent = `Spacing reset for ${module.label} on ${device}.`;
      }
    },
    onStyleChange() {
      applyModuleAppearance(canvas.querySelector('.preview-surface'), module.settings, appearance);
      saveWorkspace();
    },
  });
  settings.connect(settingsButton);
  settings.connect(previewSettings);
  moduleActions.set(section, {
    id: module.id, key: instanceId, duplicate, up, down,
    dispose() {
      if (settings.panel.matches(':popover-open')) settings.panel.hidePopover();
      previewSpacing?.stop();
      columnLayout?.stop();
      resetMotion();
    },
    isPreviewing: () => !canvas.hidden,
    setPreview,
    focusPreview: () => focusAction(canvas),
    setPreviewDevice(device) {
      previewSpacing?.setDevice(device);
      if (columnLayout) applyColumnOrder();
      settings.sync();
    },
    snapshot: () => ({
      id: module.id,
      collapsed,
      ...(Object.keys(spacing).length ? { spacing: { ...spacing } } : {}),
      ...(Object.keys(appearance).length ? { appearance: { ...appearance } } : {}),
      ...(Object.keys(layout).length ? { layout: { ...layout } } : {}),
      fields: Object.fromEntries(
        module.fields.map(({ name }, index) => [name, readFieldValue(renderedFields[index])]),
      ),
    }),
  });
  header.append(heading, actions);
  const stack = element('div', undefined, `${styles.fields} field-stack`);
  const canvas = element('section', undefined, 'module-preview-canvas');
  canvas.id = `${instanceId}-preview`;
  canvas.tabIndex = -1;
  canvas.hidden = true;
  canvas.setAttribute('aria-label', `${module.label} preview`);
  preview.setAttribute('aria-controls', canvas.id);
  preview.setAttribute('aria-expanded', 'false');
  const body = element('div', undefined, styles.editorBody);
  body.id = `${instanceId}-body`;
  body.hidden = body.inert = collapsed && !previewingAll;
  body.append(stack, canvas);
  section.append(header, body, previewTools, settings.panel);
  let resizeMotion;
  let revealMotion;
  let toolbarMotion;
  const toolbarTiming = { duration: 220, easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)' };

  function toolbarClip(toolbar, group, radius) {
    const insets = [group.top - toolbar.top, toolbar.right - group.right,
      toolbar.bottom - group.bottom, group.left - toolbar.left];
    return `inset(${insets.map((value) => `${value}px`).join(' ')} round ${radius})`;
  }

  function resetMotion() {
    resizeMotion?.cancel();
    revealMotion?.cancel();
    toolbarMotion?.cancel();
    body.classList.remove(styles.editorBodyTransition);
  }

  function resizeBody(from, to, done) {
    if (Math.abs(from - to) < 1) {
      done?.();
      return;
    }
    body.classList.add(styles.editorBodyTransition);
    const animation = body.animate([{ height: `${from}px` }, { height: `${to}px` }], {
      duration: 220, easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)',
    });
    resizeMotion = animation;
    animation.addEventListener('finish', () => {
      if (resizeMotion !== animation) return;
      body.classList.remove(styles.editorBodyTransition);
      done?.();
    }, { once: true });
  }

  function syncDisclosure(animate = false) {
    const hide = collapsed && !previewingAll;
    const from = body.getBoundingClientRect().height;
    resetMotion();
    body.inert = hide;
    if (!animate || motionPreference.matches) {
      body.hidden = hide;
      return;
    }
    body.hidden = false;
    resizeBody(from, hide ? 0 : body.getBoundingClientRect().height, () => { body.hidden = hide; });
  }

  function toggleDisclosure() {
    collapsed = !collapsed;
    disclosure.setAttribute('aria-expanded', String(!collapsed));
    syncDisclosure(true);
    saveWorkspace();
  }

  disclosure.addEventListener('click', toggleDisclosure);
  header.addEventListener('click', (event) => {
    if (event.target === header) toggleDisclosure();
  });

  function refreshPreview(carouselPositions) {
    previewSpacing?.stop();
    columnLayout?.stop();
    const targets = [];
    const { fields } = snapshotModule(section);
    canvas.replaceChildren(renderModulePreview(module, fields, modules, {
      save: savePreviewText,
      spacing: targets,
      onReorder(field, order) {
        const control = renderedFields[module.fields.indexOf(field)];
        const rows = readFieldValue(control);
        writeFieldValue(control, order.map((index) => rows[index]));
        previewSpacing?.restoreSaved();
        fieldChanged(control);
      },
      openImage(field, rowIndex, name, trigger, onSelect) {
        const control = renderedFields[module.fields.indexOf(field)];
        const row = rowIndex === undefined ? undefined : control.querySelector('.repeater-rows')?.children[rowIndex];
        const imageField = rowIndex === undefined ? control :
          row && repeaterRowFields(row)[field.fields.findIndex((child) => child.name === name)];
        openImagePicker(imageField, trigger, section, onSelect);
      },
    }));
    applyModuleAppearance(canvas.querySelector('.preview-surface'), module.settings, appearance);
    if (module.settings.layoutColumns) {
      columnLayout = mountColumnLayout(canvas.querySelector('.preview-surface'), module.settings.layoutColumns,
        (order) => setColumnOrder(order, activeDevice() ?? 'desktop'), () => {
          applyColumnOrder();
          settings.sync();
        });
      columnLayout?.show(layoutOpen);
      columnLayout?.apply(getColumnOrder(activeDevice() ?? 'desktop'));
    }
    const device = catalogView.closest('main').dataset.previewDevice ?? 'desktop';
    const moduleStyle = module.moduleStyles?.find(({ id }) => id === fields[`${module.id}-style`]);
    mountPreviewCarousels(canvas, () => {
      previewSpacing?.remeasure();
      syncSlideColors();
    }, carouselPositions, moduleStyle);
    syncSlideColors();
    previewSpacing = enablePreviewSpacing(canvas, targets, spacing, (key, value) => {
      spacing[key] = value;
      settings.sync();
      saveWorkspace();
    }, device, { onDraft: settings.showDraft, onMeasure: settings.showMeasured });
  }

  function setPreview(showPreview, animate = true) {
    section.toggleAttribute('data-page-module-edit', previewingAll && !showPreview);
    if (section.parentElement === catalogView) syncPreviewButton();
    if (!animate) syncDisclosure();
    if (showPreview === !canvas.hidden) return;
    const motion = animate && !motionPreference.matches;
    const previousHeight = motion ? body.getBoundingClientRect().height : 0;
    resetMotion();

    if (showPreview) {
      refreshPreview();
    } else {
      previewSpacing?.stop();
      previewSpacing = undefined;
      columnLayout?.stop();
      columnLayout = undefined;
      if (slideColors) slideColors.hidden = true;
    }
    stack.hidden = showPreview;
    canvas.hidden = !showPreview;
    preview.replaceChildren(createIcon(showPreview ? 'edit' : 'preview'));
    preview.setAttribute('aria-expanded', String(showPreview));
    preview.setAttribute('aria-label', `${showPreview ? 'Edit' : 'Preview'} ${module.label}`);
    preview.title = showPreview ? 'Edit fields' : 'Preview';

    if (!motion) return;
    const easing = 'cubic-bezier(0.2, 0.75, 0.25, 1)';
    resizeBody(previousHeight, body.getBoundingClientRect().height);
    revealMotion = (showPreview ? canvas : stack).animate([
      { opacity: 0.65 }, { opacity: 1 },
    ], { duration: 180, easing });
  }
  function savePreviewText(field, rowIndex, name, value) {
    const control = renderedFields[module.fields.indexOf(field)];
    const current = readFieldValue(control);
    if (rowIndex !== undefined) {
      const rows = current.map((row, index) => index === rowIndex ? { ...row, [name]: value } : row);
      writeFieldValue(control, rows);
    } else {
      writeFieldValue(control, value);
    }
    fieldChanged(control);
  }

  preview.addEventListener('click', () => {
    if (previewingAll) {
      if (motionPreference.matches) {
        setPreview(true, false);
      } else {
        const toolbar = header.getBoundingClientRect();
        const previousHeight = toolbar.height + body.getBoundingClientRect().height;
        const backgroundColor = getComputedStyle(header).backgroundColor;
        const outgoing = header.cloneNode(true);
        outgoing.inert = true;
        outgoing.setAttribute('aria-hidden', 'true');
        for (const node of outgoing.querySelectorAll('[id]')) node.removeAttribute('id');
        outgoing.classList.add(styles.toolbarExit);
        setPreview(true, false);
        const target = previewTools.getBoundingClientRect();
        const { backgroundColor: groupFill, borderRadius } = getComputedStyle(previewTools);
        resizeBody(previousHeight, body.getBoundingClientRect().height);
        section.append(outgoing);
        toolbarMotion = outgoing.animate([
          { clipPath: 'inset(0px round 0px)', backgroundColor, opacity: 1 },
          { clipPath: toolbarClip(outgoing.getBoundingClientRect(), target, borderRadius),
            backgroundColor: groupFill, opacity: 0 },
        ], toolbarTiming);
        toolbarMotion.onfinish = toolbarMotion.oncancel = () => outgoing.remove();
        revealMotion = previewTools.animate([{ opacity: 0 }, { opacity: 1 }], toolbarTiming);
      }
      editModule.focus({ preventScroll: true });
      return;
    }
    if (collapsed) {
      setPreview(canvas.hidden, false);
      toggleDisclosure();
    } else {
      setPreview(canvas.hidden);
    }
  });

  duplicate.addEventListener('click', () => {
    const copy = renderModule(module, modules, snapshotModule(section));
    const actions = moduleActions.get(copy);
    animateModuleChange(() => {
      section.after(copy);
      if (previewingAll) actions.setPreview(true, false);
    });
    if (previewingAll) actions.focusPreview();
    else focusAction(actions.duplicate);
    status.textContent = `Duplicated ${module.label}.`;
    saveWorkspace();
  });

  const { dialog: removalDialog, actions: removalActions, cancel: cancelRemoval, confirm: confirmRemoval } =
    createEditorDialog({
      id: `${instanceId}:remove`,
      title: 'Remove module',
      closeLabel: 'Close removal confirmation',
      confirmLabel: 'Remove',
    });
  const message = element('p', `Remove “${module.label}” from this workspace?`, 'editor-dialog-message');
  message.id = `${removalDialog.id}:message`;
  removalDialog.setAttribute('aria-describedby', message.id);
  removalDialog.append(message, removalActions);
  section.append(removalDialog);
  remove.setAttribute('aria-haspopup', 'dialog');
  remove.setAttribute('aria-controls', removalDialog.id);

  remove.addEventListener('click', () => {
    removalDialog.showModal();
    cancelRemoval.focus();
  });
  removalDialog.addEventListener('close', () => {
    if (section.isConnected) remove.focus();
  });
  confirmRemoval.addEventListener('click', () => {
    removalDialog.close();
    previewSpacing?.stop();
    columnLayout?.stop();
    const neighbor = section.nextElementSibling ?? section.previousElementSibling;
    animateModuleChange(() => section.remove());
    if (![...catalogView.children].some((item) => moduleActions.get(item).id === module.id)) {
      removedModules.add(module.id);
    }

    if (neighbor) {
      const actions = moduleActions.get(neighbor);
      if (previewingAll && actions.isPreviewing()) actions.focusPreview();
      else focusAction(actions.duplicate);
    } else {
      const empty = element('p', 'No modules in this workspace.');
      empty.tabIndex = -1;
      catalogView.append(empty);
      empty.focus();
    }

    status.textContent = `Removed ${module.label}.`;
    saveWorkspace();
  });

  function saveMovedPosition() {
    const position = [...catalogView.children].indexOf(section) + 1;
    status.textContent = `${module.label} moved to position ${position}.`;
    saveWorkspace();
  }

  enableDragReorder({
    handle: header, item: section, disclosure, getLabel: () => module.label,
    onDrop(before) {
      catalogView.insertBefore(section, before);
      updateModuleActions();
      saveMovedPosition();
    },
  });

  function move(direction) {
    const neighbor = direction === 'up' ? section.previousElementSibling : section.nextElementSibling;
    if (!neighbor) return;
    animateModuleChange(() => {
      if (direction === 'up') neighbor.before(section);
      else neighbor.after(section);
    });
    const action = direction === 'up' ? up : down;
    focusAction(action.disabled ? (direction === 'up' ? down : up) : action);
    saveMovedPosition();
  }
  up.addEventListener('click', () => move('up'));
  down.addEventListener('click', () => move('down'));

  const renderEntry = createEditorRenderer(instanceId, (index) => {
    const field = module.fields[index];
    const control = renderField(field, `field-${instanceId}:${field.name}`);
    if (stylePanels.length) styleDefaults.set(control, readFieldValue(control));
    if (savedFields && Object.hasOwn(savedFields, field.name)) {
      let saved = savedFields[field.name];
      if (module.id === 'pricing' && field.name === 'benefits' && field.type === 'textarea' && Array.isArray(saved)) {
        const lines = saved.map((row) => row?.benefit)
          .filter((line) => typeof plainFieldText(line) === 'string' && plainFieldText(line).trim());
        saved = textareaListValue(lines);
      }
      writeFieldValue(control, saved);
    }
    renderedFields[index] = control;
    return control;
  });

  const editor = module.editor ?? module.fields.map((_, index) => ({ type: 'field', index }));
  stack.append(...editor.map(renderEntry));

  function activeSlide() {
    const stage = canvas.querySelector('[data-carousel]');
    const slides = stage?.querySelectorAll(':scope > [data-carousel-slide]') ?? [];
    return [...slides].findIndex((slide) => slide.hasAttribute('data-active-slide'));
  }

  function syncSlideColors() {
    if (!slideColors) return;
    const index = activeSlide();
    const slides = readFieldValue(renderedFields[module.fields.indexOf(slideField)]);
    const slide = slides[index];
    slideColors.hidden = !slide;
    if (!slide) return;
    const title = plainFieldText(slide[slideField.rowTitle])?.trim();
    const description = `Slide ${index + 1}${title ? ` · ${title}` : ''}`;
    if (slideColorTarget.textContent !== description) slideColorTarget.textContent = description;
    for (const { name, control } of slideColorControls) {
      const value = slide[name] ?? '';
      if (readFieldValue(control) !== value) writeFieldValue(control, value);
    }
  }

  for (const { name, control } of slideColorControls) {
    control.addEventListener('field-state-change', (event) => {
      event.stopPropagation();
      const index = activeSlide();
      if (index < 0 || canvas.hidden) return;
      savePreviewText(slideField, index, name, readFieldValue(control));
      refreshSettingsPreview();
    });
  }

  function refreshSettingsPreview() {
    if (canvas.hidden) return;
    const positions = [...canvas.querySelectorAll('[data-carousel]')].map((stage) =>
      [...stage.children].filter((slide) => slide.hasAttribute('data-carousel-slide'))
        .findIndex((slide) => slide.hasAttribute('data-active-slide')));
    refreshPreview(positions);
  }

  for (const { content, children } of customTabs) {
    content.append(...children.map(renderEntry));
    content.addEventListener('field-state-change', () => {
      refreshSettingsPreview();
      settings.sync();
    });
  }
  if (previewingAll) setPreview(true, false);
  return section;
}

function renderAddModule(modules, before) {
  const { dropdown, trigger, panel } = searchableDropdown({
    id: before ? `add-before-${before.instanceId}` : 'add-module',
    prompt: before ? '' : 'Add Module',
    noun: 'modules',
    choices: modules,
    renderOption(module, _index, close) {
      const option = button(module.label, 'relationship-option add-module-option');
      option.addEventListener('click', () => {
        const section = renderModule(module, modules);
        const actions = moduleActions.get(section);
        close();
        removedModules.delete(module.id);
        animateModuleChange(() => {
          if (before) {
            before.section.before(section);
          } else {
            if (!moduleActions.has(catalogView.firstElementChild)) catalogView.replaceChildren();
            catalogView.append(section);
          }
          if (previewingAll) actions.setPreview(true, false);
        });
        if (previewingAll) actions.focusPreview();
        else focusAction(actions.duplicate);
        status.textContent = `Added ${module.label}.`;
        saveWorkspace();
      });
      return option;
    },
  });
  if (before) {
    dropdown.classList.add(styles.addDropdown);
    trigger.classList.add(styles.action);
    trigger.replaceChildren(createIcon('add'));
    trigger.setAttribute('aria-label', `Add module before ${before.label}`);
    trigger.title = 'Add module above';
    function pointToTrigger() {
      const button = trigger.getBoundingClientRect();
      const { left } = panel.getBoundingClientRect();
      panel.style.setProperty('--picker-caret-x', `${button.left + button.width / 2 - left - panel.clientLeft}px`);
    }
    const resize = new ResizeObserver(pointToTrigger);
    dropdown.addEventListener('toggle', () => {
      if (dropdown.open) {
        pointToTrigger();
        resize.observe(dropdown.closest('header'));
      } else {
        resize.disconnect();
      }
    });
  } else {
    trigger.prepend(createIcon('add'));
  }
  return dropdown;
}

function setupPagePreview(startInPreview) {
  let editingScroll = 0;
  let device = 'desktop';
  const catalog = catalogView.closest('main');
  const deviceControls = new Map();

  function updateDevice() {
    if (previewingAll) catalog.dataset.previewDevice = device;
    else delete catalog.dataset.previewDevice;
    for (const section of catalogView.children) {
      moduleActions.get(section)?.setPreviewDevice(previewingAll ? device : 'desktop');
    }
    for (const [name, control] of deviceControls) {
      control.setAttribute('aria-pressed', String(name === device));
    }
  }

  for (const [name, label] of [
    ['desktop', 'Desktop preview'], ['tablet', 'Tablet preview'], ['mobile', 'Mobile preview'],
  ]) {
    const control = button('', 'preview-device');
    control.append(createIcon(name));
    control.setAttribute('aria-label', label);
    control.setAttribute('aria-controls', catalogView.id);
    control.title = label;
    control.addEventListener('click', () => {
      device = name;
      updateDevice();
    });
    deviceControls.set(name, control);
    previewDevices.append(control);
  }

  function setPagePreview(showPreview) {
    const changed = showPreview !== previewingAll;
    previewingAll = showPreview;
    if (previewingAll && changed) {
      editingScroll = window.scrollY;
      previousPreviewModes.clear();
    }
    for (const section of catalogView.children) {
      const module = moduleActions.get(section);
      if (!module) continue;
      if (previewingAll && changed) previousPreviewModes.set(module.key, module.isPreviewing());
      module.setPreview(previewingAll || previousPreviewModes.get(module.key) === true, false);
    }
    previewDevices.hidden = !previewingAll;
    updateDevice();
    updateModuleActions();
    if (changed) window.scrollTo({ top: previewingAll ? 0 : editingScroll, behavior: 'instant' });
  }

  previewAll.addEventListener('click', () => setPagePreview(!isFullPagePreview()));
  setPagePreview(startInPreview);
  previewToolbar.hidden = false;
}

async function showCatalog() {
  try {
    const [response, saved] = await Promise.allSettled([
      fetch(`${import.meta.env.BASE_URL}module-catalog.json`).then((result) => {
        if (!result.ok) throw new Error(`Catalog request failed (${result.status}).`);
        return result.json();
      }),
      loadWorkspace(),
    ]);
    if (response.status === 'rejected') throw response.reason;
    const { modules } = response.value;
    catalogModules = modules;
    registerStockImages(modules);
    if (saved.status === 'fulfilled') loadMedia().catch(() => {});

    if (saved.status === 'fulfilled') {
      for (const id of saved.value.removed ?? []) removedModules.add(id);
      autosave = autosaveWorkspace(saved.value.generation, {
        onSaved({ pending }) {
          storageNotice.hidden = true;
          if (!pending) saveStatus.textContent = 'Workspace saved.';
          showSaveToast();
        },
        onError({ conflict, tooLarge }) {
          storageError.textContent = conflict
            ? 'Another page saved a newer workspace. Reload to continue from the saved version.'
            : tooLarge ? 'The workspace exceeds the save limit. Reduce its size to save changes.'
              : 'Changes could not be saved.';
          retrySave.hidden = Boolean(conflict || tooLarge);
          storageNotice.hidden = false;
          saveStatus.textContent = '';
        },
      });
    } else {
      storageError.textContent = 'Saved workspace is unavailable. Reload the page to reconnect. Edits on this page are temporary.';
      storageNotice.hidden = false;
    }

    const byId = new Map(modules.map((module) => [module.id, module]));
    const ordered = (saved.status === 'fulfilled' ? saved.value.modules ?? [] : [])
      .filter((instance) => byId.has(instance.id));
    const restoredIds = new Set(ordered.map(({ id }) => id));
    for (const { id } of modules) {
      if (!restoredIds.has(id) && !removedModules.has(id)) ordered.push({ id });
    }
    catalogView.replaceChildren(...(ordered.length
      ? ordered.map((instance) => renderModule(byId.get(instance.id), modules, instance))
      : [element('p', modules.length ? 'No modules in this workspace.' : 'No module templates found.')]));
    if (modules.length) {
      moduleToolbar.append(renderAddModule(modules));
      moduleToolbar.hidden = false;
      setupPagePreview(ordered.length > 0);
      history.synchronize(captureWorkspace());
    }
  } catch {
    const message = element('p', 'Unable to load module templates. Check the server logs and reload.');
    message.setAttribute('role', 'alert');
    catalogView.replaceChildren(message);
  }
}

showCatalog();
