// An emoji field is a single display glyph, never arbitrary formatted text.
// Joiners are permitted only between bounded pictographic components.
const component = /^(?=\p{Emoji})\p{Extended_Pictographic}\uFE0F?(?![\s\S])/u;
const toned = /^\p{Emoji_Modifier_Base}\uFE0F?\p{Emoji_Modifier}(?![\s\S])/u;
const flag = /^\p{Regional_Indicator}{2}(?![\s\S])/u;
// Dynamic construction keeps older browsers loadable; they fail closed on ZWJ glyphs.
const joined = (() => {
  try {
    return new RegExp(String.raw`^\p{RGI_Emoji_ZWJ_Sequence}(?![\s\S])`, 'v');
  } catch {
    return undefined;
  }
})();
const keycap = /^[0-9#*]\uFE0F?\u20E3(?![\s\S])/u;

export function isAiWorldGlyph(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 16) return false;
  if (flag.test(value) || keycap.test(value)) return true;
  if (value.includes('\u200D')) return joined?.test(value) ?? false;
  return component.test(value) || toned.test(value);
}
