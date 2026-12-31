// True for one plain email address.
export function isEmail(value) {
  return /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$/.test(String(value || '').trim());
}
