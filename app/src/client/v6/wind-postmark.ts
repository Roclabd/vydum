// The two parcels are ordinary letters in the original wind-mail graph.
// The challenge observes actual moves, not button presses or rendering.
const SOUTH = 2;
const PARCELS = [4, 5] as const; // Zero-based columns in the south corridor.
const PARCEL = '📦';
type Frame = readonly number[] | 'retry' | undefined;

export const windPostmarkHint = 'За марку: забери обе 📦 снизу. С посылками не задевай тучи.';

function southRow(label: string) {
  const rows = label.split('\n');
  const [head, trail] = rows[SOUTH]?.split('│') ?? [];
  const cells = trail?.match(/.\uFE0F?/gu);
  return cells ? { rows, head, cells } : undefined;
}

export function hasWindPostmark(id: string, initialLabel: string) {
  if (id !== 'turn-windmail' && id !== 'turn-windmailfast') return false;
  const row = southRow(initialLabel);
  // If a future map moves these letters, don't display or count ghost parcels.
  return row !== undefined && PARCELS.every(col => row.cells[col] === '✉️');
}

export function windPostmark(frames: readonly Frame[], delivered: boolean) {
  let mask = 0, scattered = false;
  for (let i = 1; i < frames.length; i++) {
    const next = frames[i], previous = frames[i - 1];
    // After crossing the post office, the graph has a terminal win, not a row.
    // The last stretch is in the middle corridor, so it can't earn parcels.
    if (!next) continue;
    if (next === 'retry' || next[0] === 0) {
      mask = 0;
      scattered = false;
      continue;
    }
    if (!previous || previous === 'retry' || next[0] <= previous[0]) continue;
    if (next[1] === SOUTH) {
      PARCELS.forEach((col, bit) => {
        if (previous[0] <= col && col < next[0]) mask |= 1 << bit;
      });
    }
    // A storm before the pickup is fine. A storm while carrying either
    // parcel damages the special delivery without changing ordinary victory.
    if (mask && next[4] > 0) scattered = true;
  }
  const picked = Number(!!(mask & 1)) + Number(!!(mask & 2));
  return { picked, scattered, stamped: delivered && picked === PARCELS.length && !scattered };
}

export function windPostmarkBoard(label: string, mark: ReturnType<typeof windPostmark>) {
  const row = southRow(label);
  if (!row) return label;
  for (const col of PARCELS) if (row.cells[col] === '✉️') row.cells[col] = PARCEL;
  row.rows[SOUTH] = row.head + '│' + row.cells.join('');
  row.rows.push(mark.scattered ? 'Туча помяла посылки. Лети дальше за победой!'
    : 'Посылки для марки: ' + mark.picked + '/2' + (mark.picked === 2 ? ' · К почте!' : ''));
  return row.rows.join('\n');
}

export function windPostmarkWin(mark: ReturnType<typeof windPostmark>) {
  return 'Письма доставлены!' + (mark.stamped ? '\n★ Марка «Южная почта»!' : '');
}
