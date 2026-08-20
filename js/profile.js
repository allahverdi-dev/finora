/**
 * Local display-name logic: sanitisation, validation, initials and the
 * dashboard greeting.
 *
 * This is a *display preference*, not identity or authentication — there is
 * no account behind it. Everything here is a pure function (no DOM, no
 * store), so it is safe for js/schema.js to import for validating stored
 * data, and for tests to exercise directly.
 */

export const NAME_MIN = 2;
export const NAME_MAX = 40;

/**
 * Strips control characters, collapses whitespace, trims, and caps length.
 * Never rejects — a too-long or messy name is cleaned up, not thrown away.
 * Legitimate Unicode (accents, non-Latin scripts) passes through untouched.
 */
export function sanitizeDisplayName(value) {
  if (typeof value !== 'string') return '';
  const stripped = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return stripped.length > NAME_MAX ? stripped.slice(0, NAME_MAX) : stripped;
}

/** True once a name has enough left in it to actually greet someone with. */
export function isUsableDisplayName(value) {
  return typeof value === 'string' && value.length >= NAME_MIN;
}

/**
 * @param {unknown} input raw form or storage value
 * @returns {{ok: boolean, error: string|null, value: string}}
 */
export function validateDisplayName(input) {
  const value = sanitizeDisplayName(input);
  if (!value) return { ok: false, error: 'Enter your name.', value: '' };
  if (value.length < NAME_MIN) {
    return { ok: false, error: `Use at least ${NAME_MIN} characters.`, value: '' };
  }
  return { ok: true, error: null, value };
}

/**
 * Up to two initials from up to the first two words.
 * "Nina Petrova" -> "NP", "Nina" -> "N", "Nina Maria Petrova" -> "NM".
 * Uses `Array.from` rather than string indexing so a name starting with a
 * multi-code-unit character (many emoji, some scripts) is not sliced in half.
 */
export function initialsFor(name) {
  const clean = sanitizeDisplayName(name);
  if (!clean) return '';
  const words = clean.split(' ').filter(Boolean).slice(0, 2);
  return words.map((word) => Array.from(word)[0] || '').join('').toUpperCase();
}

/** "Still up" / "Good morning" / "Good afternoon" / "Good evening", by local hour. */
export function daypartGreeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/**
 * "Good morning, Nina" when a name is available, otherwise just the
 * daypart greeting — never a placeholder, never a fake name.
 */
export function greetingLine(name, date = new Date()) {
  const clean = sanitizeDisplayName(name);
  const daypart = daypartGreeting(date);
  return clean ? `${daypart}, ${clean}` : daypart;
}
