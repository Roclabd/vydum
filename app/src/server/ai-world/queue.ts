// One serial generation slot keeps concurrent ideas from tripping the
// primary vendor's single-request gate and silently spending the fallback.
export class AiWorldQueueTimeout extends Error {
  readonly phase: 'waiting' | 'running';
  constructor(phase: AiWorldQueueTimeout['phase']) {
    super('ai_world_timeout');
    this.name = 'AiWorldQueueTimeout';
    this.phase = phase;
  }
}

type Completion<T> = { value: T | undefined } | { error: unknown };
type Job<T> = {
  deadline: number;
  startBy: number;
  controller: AbortController;
  run: () => Promise<T>;
  resolve: (value: T | undefined) => void;
  reject: (error: unknown) => void;
  onAbort: () => void;
  timer?: ReturnType<typeof setTimeout>;
  settled: boolean;
};

/** Counts the running job toward capacity; FIFO only for distinct worlds. */
export function createAiWorldQueue<T>(capacity: number, minRemainingMs: number) {
  const waiting: Job<T>[] = [];
  let active: Job<T> | undefined;
  let dispatchScheduled = false;
  const hasRoom = () => waiting.length + Number(!!active) < capacity;

  function schedule() {
    if (dispatchScheduled || active || !waiting.length) return;
    dispatchScheduled = true;
    // Let every HTTP waiter attach before starting. On abort this also lets
    // the transport release its vendor slot before the next task takes it.
    setImmediate(dispatch);
  }

  function complete(job: Job<T>, outcome: Completion<T>, abort = false) {
    if (job.settled) return;
    job.settled = true;
    clearTimeout(job.timer);
    if (active === job) active = undefined;
    else {
      const i = waiting.indexOf(job);
      if (i !== -1) waiting.splice(i,1);
    }
    job.controller.signal.removeEventListener('abort',job.onAbort);
    if (abort) job.controller.abort();
    if ('error' in outcome) job.reject(outcome.error);
    else job.resolve(outcome.value);
    schedule();
  }

  function expire(job: Job<T>, at: number, phase: AiWorldQueueTimeout['phase']) {
    clearTimeout(job.timer);
    job.timer = setTimeout(() => complete(job,{error:new AiWorldQueueTimeout(phase)},true),Math.max(1,at-Date.now()));
    job.timer.unref();
  }

  function dispatch() {
    dispatchScheduled = false;
    while (!active && waiting.length) {
      const next = waiting.shift()!;
      if (next.controller.signal.aborted) { complete(next,{value:undefined}); continue; }
      if (Date.now() >= next.startBy) { complete(next,{error:new AiWorldQueueTimeout('waiting')},true); continue; }
      active = next;
      expire(next,next.deadline,'running');
      void Promise.resolve().then(() => !next.controller.signal.aborted ? next.run() : undefined).then(
        value => complete(next,{value}), error => complete(next,{error}),
      );
    }
  }

  function enqueue(deadline: number, controller: AbortController, run: () => Promise<T>): Promise<T | undefined> | undefined {
    if (!hasRoom()) return;
    if (controller.signal.aborted) return Promise.resolve(undefined);
    return new Promise<T | undefined>((resolve,reject) => {
      const job: Job<T> = { deadline, startBy:deadline-minRemainingMs, controller, run, resolve, reject, settled:false,
        onAbort:() => complete(job,{value:undefined}) };
      controller.signal.addEventListener('abort',job.onAbort,{once:true});
      waiting.push(job);
      expire(job,job.startBy,'waiting');
      schedule();
    });
  }

  return { hasRoom, enqueue };
}
