import { AVAILABLE } from '../../shared/mechanics/phrase.ts';
import { puzzles } from '../../shared/mechanics/puzzles.ts';

export type ClarificationReply = { clarify: unknown };
type Answer = { label: string; id: string };

export function isSpaceChoice(id: string) {
  return id === 'space:robot' || id === 'space:rail';
}

function caption(value: unknown) {
  if (typeof value !== 'string' || value.length > 280 ||
      !/\p{L}/u.test(value) || /\[object Object\]|[<>\u0000-\u001f\u007f]/i.test(value)) return;
  return value.trim();
}

// Only match old captions against a known plan. Never submit the displayed
// text to the free-form interpreter as if the child had typed another idea.
function legacyId(label: string, template?: unknown) {
  if (typeof template === 'string' && /^T[0-9]{3}$/.test(template)) return 'template:' + template;
  const action = AVAILABLE.find(a => a.offer === label);
  if (action) return 'action:' + action.action;
  return [...puzzles.values()].find(p => 'Сыграть «' + p.title + '»' === label)?.id;
}

export function clarificationMenu(data: unknown) {
  if (!data || typeof data !== 'object') return;
  const structured = 'choices' in data;
  // Do not turn a malformed plan into an unrelated request using its caption.
  const source = structured ? data.choices : 'options' in data ? data.options : undefined;
  if (!Array.isArray(source)) return;
  const templates = 'templates' in data && Array.isArray(data.templates) ? data.templates : [];
  const answers: Answer[] = [];
  const labels = new Set<string>(), ids = new Set<string>();
  for (const [index, entry] of source.entries()) {
    // Older Studio responses have { key, title, mechanic } in options.
    const simple = !structured && typeof entry === 'string';
    const legacy = !structured && entry && typeof entry === 'object' && !('id' in entry);
    const label = caption(simple ? entry : legacy ? entry.title : entry?.label);
    if (!label) continue;
    const id: unknown = simple ? legacyId(label, templates[index]) : legacy ? entry.key : entry?.id;
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9:_-]{0,80}$/i.test(id) || ids.has(id)) continue;
    if (id.startsWith('space:') && !isSpaceChoice(id)) continue;
    const key = label.toLowerCase().replace(/\s+/g, ' ');
    if (labels.has(key)) continue;
    labels.add(key);
    ids.add(id);
    answers.push({ label, id });
    if (answers.length === 3) break;
  }
  if (!answers.length) return;
  const question = ('question' in data && caption(data.question)) || 'Как сыграем?';
  return { question, answers };
}
