export function employeeNumber(value: unknown): string {
  if (typeof value !== 'string') return '';
  const match = value.match(/(\d{7})$/);
  return match ? match[1] : '';
}
