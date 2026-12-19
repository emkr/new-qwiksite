export const columnOrders = ['text-first', 'image-first'];
export const layoutDevices = ['desktop', 'tablet', 'mobile'];

function isColumnOrder(order) {
  return Array.isArray(order) && order.length >= 2 && new Set(order).size === order.length &&
    order.every((id) => typeof id === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(id));
}

export function resolveColumnOrder(saved, columns) {
  if (columnOrders.includes(saved) && columns.length === 2 && columns.includes('text') && columns.includes('image')) {
    return saved === 'text-first' ? ['text', 'image'] : ['image', 'text'];
  }
  if (!Array.isArray(saved)) return columns;
  return [...saved.filter((id) => columns.includes(id)), ...columns.filter((id) => !saved.includes(id))];
}

export function columnLabel(id) {
  return id.replace(/(^|-)([a-z])/g, (_, separator, letter) => `${separator ? ' ' : ''}${separator ? letter : letter.toUpperCase()}`);
}

export function isModuleLayout(value) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([device, order]) => layoutDevices.includes(device) &&
      (columnOrders.includes(order) || isColumnOrder(order)));
}
