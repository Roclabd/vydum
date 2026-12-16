// Use only the server-validated ID, never a child's title or a translated caption.
const palette = {
  space:'awb-quest-space',
  reef:'awb-quest-reef',
  forest:'awb-quest-forest',
  garden:'awb-quest-garden',
} as const;
export type QuestThemeId = keyof typeof palette;
export type QuestThemeClass = typeof palette[QuestThemeId] | 'awb-quest-neutral';
const classes: QuestThemeClass[] = [...Object.values(palette),'awb-quest-neutral'];
const scope = 'awb-quest-skin';

export function questThemeClass(value: unknown): QuestThemeClass {
  switch(value) {
    case 'space': case 'reef': case 'forest': case 'garden': return palette[value];
    default: return 'awb-quest-neutral';
  }
}

/** Call with the rendered .ai-world-board of a quest scene, not a stand-alone game. */
export function applyQuestTheme(board: HTMLElement, id: unknown): QuestThemeClass | undefined {
  if (!board.classList.contains('ai-world-board')) return;
  const skin=questThemeClass(id);
  board.classList.remove(...classes);
  board.classList.add(scope,skin);
  return skin;
}

export function clearQuestTheme(board: HTMLElement) {
  board.classList.remove(scope,...classes);
}
