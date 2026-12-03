// Joining newly read handwriting onto words already typed. Pure and unit-tested.
/**
 * What a reading adds after the words already typed: "HELLO" read where "HELL" was typed gives "O";
 * "Hello world" after "Hello" gives " world". Null when the reading does not start with the typed words.
 */
export function continuation(typed: string, read: string): string | null {
  const t = typed.replace(/\s+/g, '').toLowerCase();
  const r = read.trim();
  let i = 0,
    j = 0;
  while (i < r.length && j < t.length) {
    if (/\s/.test(r[i])) {
      i++;
      continue;
    }
    if (r[i].toLowerCase() !== t[j]) return null;
    i++;
    j++;
  }
  if (j < t.length) return null;
  const rest = r.slice(i);
  if (!rest.trim()) return null;
  return /^\s/.test(rest) ? ' ' + rest.trim() : rest.trimEnd();
}
