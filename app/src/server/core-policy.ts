import { createHash } from 'node:crypto';
import type { Plan } from '../shared/core.ts';

// Only symbolic rules enter the shared registry. Display text is checked independently.
export const keyOf = (plan: Plan) => createHash('sha256')
  .update(JSON.stringify(plan.program)).digest('hex');

import {texts} from '../shared/core.ts';
import {safeText} from './text-policy.ts';

export function reviewed(plan:Plan){
  const labels=texts(plan);
  return labels.every(label=>/\p{L}/u.test(label)&&safeText(label))
    && safeText(labels.join(' '));
}
