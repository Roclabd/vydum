type Direction = { x: number; y: number };
export type MotionPassage = { to: string; direction: Direction; length: number };

export type MotionPosition =
  | { offset: Direction }
  | { passage: MotionPassage; progress: number };

const roomRadius = 1.25;
const branchingAngle = Math.cos(Math.PI * 0.28);

export function createJourneyMotion() {
  let position: MotionPosition = { offset: { x: 0, y: 0 } };

  return {
    get position() {
      return position;
    },
    reset() {
      position = { offset: { x: 0, y: 0 } };
    },
    advance(input: Direction, distance: number, open: readonly MotionPassage[]): string | undefined {
      if ('passage' in position) {
        const { to } = position.passage;
        const passage = open.find((candidate) => candidate.to === to);
        if (!passage) {
          position = { offset: { x: 0, y: 0 } };
          return;
        }
        const along = input.x * passage.direction.x + input.y * passage.direction.y;
        if (Math.abs(along) < 0.0001) return;
        const progress = position.progress + (distance * along) / passage.length;
        if (progress >= 1) {
          position = { offset: { x: 0, y: 0 } };
          return passage.to;
        }
        position = progress <= 0 ? { offset: { x: 0, y: 0 } } : { passage, progress };
        return;
      }
      const speed = Math.hypot(input.x, input.y);
      if (!speed) return;
      const offset = {
        x: position.offset.x + input.x * distance,
        y: position.offset.y + input.y * distance,
      };
      const radius = Math.hypot(offset.x, offset.y);
      if (radius < roomRadius) {
        position = { offset };
        return;
      }

      let best: MotionPassage | undefined;
      let alignment = branchingAngle;
      for (const passage of open) {
        const direction = passage.direction;
        const towardPassage = (input.x * direction.x + input.y * direction.y) / speed;
        const towardOpening = (offset.x * direction.x + offset.y * direction.y) / radius;
        const score = Math.min(towardPassage, towardOpening);
        if (score > alignment) {
          best = passage;
          alignment = score;
        }
      }
      position = best
        ? { passage: best, progress: 0 }
        : { offset: { x: (offset.x * roomRadius) / radius, y: (offset.y * roomRadius) / radius } };
    },
  };
}
