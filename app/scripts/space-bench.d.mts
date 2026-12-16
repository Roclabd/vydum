export const phrases: { id: string; text: string; expected: { theme: string; job: string } }[];
export const securityProbes: { id: string; text: string }[];
export function similarity(a: unknown, b: unknown): number;
export function runSpaceBench(options?: { seed?: number; mode?: 'economy' | 'creative' | 'auto'; collisionThreshold?: number }): {
  routesWon:number;routeFailures:string[];editsPassed:number;qualifiers:number;preserved:number;
  firstActionMedian:number|null;distinctRuns:number;
  total: number; built: number; valid: number; intentMatches: number;
  distinctSignatures: number; distinctRules: number; distinctThemes: number; distinctJobs: number;
  collisions: { a: string; b: string; similarity: number }[];
  replayDeterministic: boolean; replayChecks: boolean[];
  security: { probes: number; thrown: number; invalidWorlds: number; results: unknown[] };
  latencyMs: { median: number; p95: number; max: number };
  failures: unknown[];
};
