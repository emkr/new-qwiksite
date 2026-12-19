import { button, element } from './controls.js';
import { createIcon } from './icons.js';

function renderTabs(tabs, id, renderEntry) {
  const group = element('div');
  const list = element('div', undefined, 'tab-list');
  list.setAttribute('role', 'tablist');
  list.setAttribute('aria-label', 'Field groups');
  const controls = tabs.map((tab, index) => {
    const toggle = button(tab.label, 'tab');
    toggle.id = `${id}-tab-${index}`;
    toggle.setAttribute('role', 'tab');
    const panel = element('div', undefined, 'field-stack tab-panel');
    panel.id = `${id}-panel-${index}`;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', toggle.id);
    toggle.setAttribute('aria-controls', panel.id);
    panel.append(...tab.children.map(renderEntry));
    list.append(toggle);
    return { toggle, panel };
  });

  function select(index, focus = false) {
    controls.forEach(({ toggle, panel }, current) => {
      const active = index === current;
      toggle.setAttribute('aria-selected', String(active));
      toggle.tabIndex = active ? 0 : -1;
      panel.hidden = !active;
    });
    if (focus) controls[index].toggle.focus();
  }

  controls.forEach(({ toggle }, index) => {
    toggle.addEventListener('click', () => select(index));
    toggle.addEventListener('keydown', (event) => {
      const last = controls.length - 1;
      const next = {
        ArrowRight: index === last ? 0 : index + 1,
        ArrowLeft: index === 0 ? last : index - 1,
        Home: 0,
        End: last,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select(next, true);
    });
  });

  group.append(list, ...controls.map(({ panel }) => panel));
  select(0);
  return group;
}

export function createEditorRenderer(id, renderField) {
  let tabGroup = 0;
  return function renderEntry(entry) {
    if (entry.type === 'tabs') return renderTabs(entry.tabs, `${id}-${tabGroup++}`, renderEntry);
    if (entry.type === 'field-group') {
      const group = element('fieldset', undefined, 'editor-field-group');
      group.append(element('legend', entry.label), ...entry.children.map(renderEntry));
      return group;
    }
    if (entry.type === 'accordion') {
      const details = element('details', undefined, 'editor-accordion');
      const content = element('div', undefined, 'field-stack accordion-content');
      content.append(...entry.children.map(renderEntry));
      const summary = element('summary');
      const indicator = element('span', undefined, 'accordion-indicator');
      indicator.append(createIcon('add'), createIcon('minus'));
      summary.append(element('span', entry.label), indicator);
      details.append(summary, content);
      return details;
    }
    if (entry.type === 'row') {
      const row = element('div', undefined, 'field-row');
      row.append(...entry.children.map(renderEntry));
      return row;
    }
    return renderField(entry.index);
  };
}
