import { button, element } from './controls.js';
import { fieldChanged, registerFieldState } from './field-state.js';
import { createIcon } from './icons.js';
import { dateInstant, formatPickerValue, isDate, localToday, pickerValue } from './picker-values.js';
import { createValuePicker } from './value-picker.js';

const calendarOptions = { timeZone: 'UTC' };
const monthFormat = new Intl.DateTimeFormat(undefined, { ...calendarOptions, month: 'long', year: 'numeric' });
const dayFormat = new Intl.DateTimeFormat(undefined, { ...calendarOptions, dateStyle: 'full' });
const weekdayFormat = new Intl.DateTimeFormat(undefined, { ...calendarOptions, weekday: 'short' });
const pad = (value) => String(value).padStart(2, '0');
const dateKey = (date) => date.toISOString().split('T')[0];

function shiftDay(key, amount) {
  const date = dateInstant(key);
  date.setUTCDate(date.getUTCDate() + amount);
  return dateKey(date);
}

function shiftMonth(key, amount) {
  const date = dateInstant(key);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + amount);
  const end = new Date(date);
  end.setUTCMonth(date.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, end.getUTCDate()));
  return dateKey(date);
}

function makeCalendar({ range, onSelect }) {
  const calendar = element('div', undefined, 'value-calendar');
  const heading = element('p', undefined, 'value-calendar-month');
  heading.setAttribute('aria-live', 'polite');
  const nav = element('div', undefined, 'value-calendar-nav');
  const previous = button('', 'value-calendar-arrow');
  const next = button('', 'value-calendar-arrow');
  previous.setAttribute('aria-label', 'Previous month');
  next.setAttribute('aria-label', 'Next month');
  previous.append(createIcon('chevron'));
  next.append(createIcon('chevron'));
  nav.append(previous, heading, next);
  const week = element('div', undefined, 'value-calendar-week');
  week.setAttribute('aria-hidden', 'true');
  for (let index = 0; index < 7; index++) {
    week.append(element('span', weekdayFormat.format(dateInstant(shiftDay('2024-01-07', index)))));
  }
  const days = element('div', undefined, 'value-calendar-days');
  days.setAttribute('role', 'group');
  days.setAttribute('aria-label', range ? 'Choose dates' : 'Choose a date');
  calendar.append(nav, week, days);
  let selected = [];
  let cursor;

  function select(key) {
    cursor = key;
    selected = range && selected.length === 1 ? [selected[0], key].sort() : [key];
    onSelect(selected);
    draw(true);
  }

  function draw(focus = false) {
    const month = dateInstant(`${cursor.slice(0, 7)}-01`);
    const label = monthFormat.format(month);
    if (heading.textContent !== label) heading.textContent = label;
    const first = 1 - month.getUTCDay();
    const today = localToday();
    const dateButtons = [];
    for (let index = 0; index < 42; index++) {
      const date = new Date(month);
      date.setUTCDate(first + index);
      const key = dateKey(date);
      if (!isDate(key)) {
        dateButtons.push(element('span'));
        continue;
      }
      const day = button(String(date.getUTCDate()), 'value-calendar-day');
      day.dataset.date = key;
      day.tabIndex = key === cursor ? 0 : -1;
      day.setAttribute('aria-label', dayFormat.format(date));
      day.setAttribute('aria-pressed', String(selected.includes(key)));
      if (key === today) day.setAttribute('aria-current', 'date');
      day.toggleAttribute('data-adjacent', date.getUTCMonth() !== month.getUTCMonth());
      day.toggleAttribute('data-in-range', selected.length === 2 && key > selected[0] && key < selected[1]);
      day.addEventListener('click', () => select(key));
      dateButtons.push(day);
    }
    days.replaceChildren(...dateButtons);
    previous.disabled = !isDate(shiftMonth(cursor, -1));
    next.disabled = !isDate(shiftMonth(cursor, 1));
    if (focus) days.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  }

  function navigate(key, focus) {
    if (!isDate(key)) return;
    cursor = key;
    draw(focus);
  }
  previous.addEventListener('click', () => navigate(shiftMonth(cursor, -1), false));
  next.addEventListener('click', () => navigate(shiftMonth(cursor, 1), false));
  days.addEventListener('keydown', (event) => {
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let nextKey;
    if (event.key in offsets) nextKey = shiftDay(cursor, offsets[event.key]);
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      nextKey = shiftMonth(cursor, (event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1));
    } else if (event.key === 'Home' || event.key === 'End') {
      const weekday = dateInstant(cursor).getUTCDay();
      nextKey = shiftDay(cursor, (event.key === 'Home' ? 0 : 6) - weekday);
    } else return;
    event.preventDefault();
    navigate(nextKey, true);
  });

  return {
    calendar,
    set(dates) {
      selected = dates;
      navigate(dates[0] || localToday(), false);
    },
    focus() { days.querySelector('[tabindex="0"]')?.focus({ preventScroll: true }); },
    today() { select(localToday()); },
  };
}

function makeTime(onChange) {
  const group = element('div', undefined, 'value-time');
  const period = element('div', undefined, 'value-time-period');
  period.setAttribute('role', 'group');
  period.setAttribute('aria-label', 'Time period');
  let afternoon = false;
  let original = '';
  let originalMinutes = '';

  function clockInput(name, min, max) {
    const frame = element('label', undefined, 'value-time-unit');
    const input = element('input');
    input.type = 'text';
    input.inputMode = 'numeric';
    input.maxLength = 2;
    const title = element('span', name);
    frame.append(input, title);
    const valid = () => /^\d{1,2}$/.test(input.value) && Number(input.value) >= min && Number(input.value) <= max;
    input.addEventListener('input', () => {
      input.toggleAttribute('aria-invalid', !valid());
      onChange();
    });
    input.addEventListener('blur', () => {
      if (valid()) input.value = pad(Number(input.value));
    });
    input.addEventListener('keydown', (event) => {
      if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const movement = event.key === 'ArrowUp' ? 1 : -1;
      const current = valid() ? Number(input.value) : min;
      input.value = pad(min + (current - min + movement + max - min + 1) % (max - min + 1));
      input.removeAttribute('aria-invalid');
      onChange();
    });
    return { frame, input, valid };
  }

  const hour = clockInput('Hour', 1, 12);
  const minute = clockInput('Minute', 0, 59);
  const am = button('AM', 'value-time-option');
  const pm = button('PM', 'value-time-option');
  function setPeriod(value) {
    afternoon = value;
    am.setAttribute('aria-pressed', String(!value));
    pm.setAttribute('aria-pressed', String(value));
  }
  am.addEventListener('click', () => { setPeriod(false); onChange(); });
  pm.addEventListener('click', () => { setPeriod(true); onChange(); });
  period.append(am, pm);
  const colon = element('span', ':', 'value-time-divider');
  colon.setAttribute('aria-hidden', 'true');
  group.append(hour.frame, colon, minute.frame, period);

  function minutes() {
    if (!hour.valid() || !minute.valid()) return '';
    return `${pad(Number(hour.input.value) % 12 + (afternoon ? 12 : 0))}:${pad(Number(minute.input.value))}`;
  }

  return {
    group,
    focus() { hour.input.focus(); hour.input.select(); },
    set(value) {
      original = value;
      const [h, m] = (value || '09:00').split(':').map(Number);
      hour.input.value = pad(h % 12 || 12);
      minute.input.value = pad(m);
      hour.input.removeAttribute('aria-invalid');
      minute.input.removeAttribute('aria-invalid');
      setPeriod(h >= 12);
      originalMinutes = minutes();
    },
    read() {
      const value = minutes();
      return value && value === originalMinutes ? original || value : value;
    },
  };
}

export function renderDateTimeField(field, { id }) {
  const { type, label } = field;
  const range = type === 'date-range';
  const hasDate = type !== 'time';
  const hasTime = type === 'time' || type === 'datetime-local';
  const group = element('div', undefined, 'field');
  const caption = element('label', label, 'field-label');
  caption.htmlFor = id;
  let saved = pickerValue(type, field.default);
  let dates = [];
  const picker = createValuePicker({
    id, label, icon: hasDate ? 'calendar' : 'clock', kind: hasDate ? 'calendar' : 'time',
    onApply() {
      const value = draft();
      if (!value) return false;
      commit(value);
    },
  });
  const hint = element('p', undefined, 'value-range-summary');
  const time = hasTime ? makeTime(sync) : null;
  const calendar = hasDate ? makeCalendar({ range, onSelect(value) { dates = value; sync(); } }) : null;
  const clear = button('Clear', 'value-picker-link');
  clear.hidden = field.required;
  clear.addEventListener('click', () => { commit(''); picker.dismiss(); });
  const today = hasDate ? button('Today', 'value-picker-link') : null;
  today?.addEventListener('click', () => calendar.today());

  function draft() {
    if (type === 'time') return time.read();
    if (range) return dates.length === 2 ? dates.join('/') : '';
    if (type === 'datetime-local') return dates[0] && time.read() ? `${dates[0]}T${time.read()}` : '';
    return dates[0] || '';
  }

  function sync() {
    picker.confirm.disabled = !draft();
    if (range) {
      hint.textContent = dates.length === 2 ? formatPickerValue(type, draft()) :
        dates.length ? `${formatPickerValue('date', dates[0])} – Choose end date` : 'Choose start date';
    }
  }

  function showValue() {
    picker.summary.textContent = formatPickerValue(type, saved) ||
      (range ? 'Choose dates' : hasDate ? 'Choose a date' : 'Choose a time');
    picker.trigger.toggleAttribute('data-empty', !saved);
  }

  function commit(value) {
    if (saved === value) return;
    saved = value;
    showValue();
    fieldChanged(group);
  }

  picker.trigger.addEventListener('click', () => {
    const [date, clock] = saved.split('T');
    dates = hasDate && date ? date.split('/') : [];
    calendar?.set(dates);
    time?.set(hasDate ? clock : saved);
    clear.disabled = !saved;
    sync();
    if (!picker.open()) return;
    if (calendar) calendar.focus();
    else time.focus();
  });
  if (range) {
    hint.setAttribute('aria-live', 'polite');
    picker.body.append(hint);
  }
  if (calendar) {
    picker.body.append(calendar.calendar);
    picker.actions.prepend(today);
  }
  if (time) picker.body.append(time.group);
  picker.actions.prepend(clear);
  group.append(caption, picker.trigger, picker.dialog);
  registerFieldState(group, {
    read: () => saved,
    write(value) { saved = pickerValue(type, value); showValue(); },
  });
  showValue();
  return group;
}
