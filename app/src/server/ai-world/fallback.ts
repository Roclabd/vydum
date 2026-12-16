import { AiWorldProviderError, type AiWorldRequest } from './provider.ts';
import { veniceCreateTimeoutMs } from './venice.ts';

type Provider = { requestAiWorld(input: AiWorldRequest): Promise<unknown> };

/** Timeout and transport failures may fall back once; validation stays identical in both legs. */
export function firstAvailableAiWorldProvider(primary: Provider, backup?: Provider, primaryCorrection?: Provider): Provider {
  const answered = new WeakMap<AbortSignal,Provider>();
  return { async requestAiWorld(input) {
    if (input.signal.aborted) throw new AiWorldProviderError('timeout');
    const signal = AbortSignal.any([input.signal,AbortSignal.timeout(10_300)]);
    if (input.correction) {
      const selected = answered.get(input.signal);
      if (!selected) throw new AiWorldProviderError('disabled');
      if (input.admitAttempt?.available?.() === false) throw new AiWorldProviderError('rate_limited',1);
      answered.delete(input.signal);
      // Only a primary reply can justify spending a Venice correction. A Groq
      // reply stays on Groq; a failed correction never goes through failover.
      const correction = selected === primary ? primaryCorrection ?? primary : selected;
      const correctionSignal = selected===primary ? AbortSignal.any([signal,AbortSignal.timeout(4_000)]) : signal;
      return correction.requestAiWorld({...input,signal:correctionSignal});
    }
    // Give the first response 5.5 s, leaving about 3.8 s of the client's
    // 9.3 s (without queueing) for a fast fallback. The parent still wins.
    const primarySignal = AbortSignal.any([signal,AbortSignal.timeout(veniceCreateTimeoutMs)]);
    try {
      const value = await primary.requestAiWorld({...input,signal:primarySignal});
      answered.set(input.signal,primary);
      return value;
    }
    catch (error) {
      if (signal.aborted) throw new AiWorldProviderError('timeout');
      if (!backup || !(error instanceof AiWorldProviderError) || error.noFallback || input.admitAttempt?.available?.() === false) throw error;
      const value = await backup.requestAiWorld({...input,signal});
      answered.set(input.signal,backup);
      return value;
    }
  } };
}
