// Mac shows ⌘ ⌥ ⇧; Windows and Linux show Ctrl, Alt, Shift.
export const IS_MAC = typeof navigator !== 'undefined' && /Mac/i.test(navigator.userAgent);

/** "⇧⌘Z" → "Ctrl+Shift+Z" on Windows; unchanged on a Mac. */
export function k(text: string): string {
  if (IS_MAC) return text;
  return text.replace(/([⌃⌥⇧⌘]+)(\S)/g, (_m, mods: string, key: string) => {
    const parts: string[] = [];
    if (mods.includes('⌘') || mods.includes('⌃')) parts.push('Ctrl');
    if (mods.includes('⌥')) parts.push('Alt');
    if (mods.includes('⇧')) parts.push('Shift');
    return [...parts, key === '↩' ? 'Enter' : key].join('+');
  });
}
