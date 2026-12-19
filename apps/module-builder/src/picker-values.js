const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const isoTime = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?$/;
const dateOptions = { dateStyle: 'medium', timeZone: 'UTC' };
const dateFormat = new Intl.DateTimeFormat(undefined, dateOptions);
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone: 'UTC' });
const dateTimeFormat = new Intl.DateTimeFormat(undefined, { ...dateOptions, timeStyle: 'short' });

export function isDate(value) {
  if (typeof value !== 'string' || !isoDate.test(value) || value.startsWith('0000')) return false;
  const date = dateInstant(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

export function dateInstant(value) {
  return new Date(`${value}T00:00Z`);
}

export function pickerValue(type, value) {
  if (typeof value !== 'string' || !value) return '';
  if (type === 'date') return isDate(value) ? value : '';
  if (type === 'time') return isoTime.test(value) ? value : '';
  if (type === 'date-range') {
    const dates = value.split('/');
    return dates.length === 2 && dates.every(isDate) && dates[0] <= dates[1] ? value : '';
  }
  const parts = value.split('T');
  return parts.length === 2 && isDate(parts[0]) && isoTime.test(parts[1]) ? value : '';
}

export function formatPickerValue(type, value) {
  if (!pickerValue(type, value)) return value;
  if (type === 'date') return dateFormat.format(dateInstant(value));
  if (type === 'time') return timeFormat.format(new Date(`1970-01-01T${value}Z`));
  if (type === 'date-range') return dateFormat.formatRange(...value.split('/').map(dateInstant));
  return dateTimeFormat.format(new Date(`${value}Z`));
}

export function localToday() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
