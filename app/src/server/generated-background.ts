import { setImmediate } from 'node:timers/promises';
import { validateV6 } from '../shared/v6/contract.ts';
import type { Store, V6Draft } from './db.ts';
import { exactOutput } from './generated-draft.ts';
import type { generatedGames } from './generated-games.ts';
import { measured } from './meter.ts';
import type { Strategy } from './strategy.ts';

// Не UUID: ключ фоновой задачи не может совпасть с ключом клиентской операции.
const jobKey = (id:string, strict = false) => (strict ? 'background-rules:' : 'background:') + id;
type Generator = ReturnType<typeof generatedGames>;
// Включая дубликаты, ждущие чужого обещания; лимит самого провайдера не меняем.
const MAX_AWAITING = 32;

/**
 * Одна фоновая попытка (с необязательным ремонтом) на неизменяемый черновик.
 * Состояние, счётчик и результат привязаны к владельцу в SQLite. Фразу и сырой
 * ответ не пишем. После перезапуска не повторяем уже зарезервированный вызов.
 */
export function generatedBackground(
  store:Store, generated:Generator | false | undefined, permitted:()=>boolean,
  strategy?:Strategy, mock?:boolean,
) {
  const running = new Set<string>();
  const inflight = new Map<string,Promise<void>>();
  const shutdown = new AbortController();

  function result(owner:string, base:V6Draft) {
    if (base.generated?.source !== 'draft') return;
    const rulesKey = jobKey(base.id,true);
    const strict = store.hasGeneratedUpgrade(owner,base.id,rulesKey);
    const key = strict ? rulesKey : jobKey(base.id);
    if (!strict && !store.hasGeneratedUpgrade(owner,base.id,key)) return;
    const calls = store.generatedUpgradeResult(owner,base.id,key);
    if (running.has(base.id)) return {status:'pending' as const,aiAttempts:calls ?? 0};
    const draft = store.priorV6(owner,key);
    if (draft && draft.parentId === base.id && draft.game.revision.edit === 'generated-upgrade') {
      return {status:strict ? 'ready' as const : 'improved' as const,draft,aiAttempts:draft.aiAttempts ?? 0};
    }
    return {status:strict ? 'failed' as const : 'unchanged' as const,aiAttempts:calls ?? 0,
      reason:calls === undefined ? 'Улучшение прервалось. Пробная игра сохранена.'
        : 'Новые правила пока не прошли проверку. Пробная игра сохранена.'};
  }

  function attach(owner:string, base:V6Draft) {
    if (base.generated?.source === 'draft' && store.hasGeneratedUpgrade(owner,base.id,jobKey(base.id,true))) {
      // This id continues to resolve after reload; GET is the source of terminal status.
      return {...base,pending:{id:base.id}};
    }
    const status = result(owner,base)?.status;
    return status ? {...base,upgrade:{id:base.id,status}} : base;
  }

  async function improve(generator:Generator, owner:string, id:string, text:string, strict:boolean, shared?:Promise<void>) {
    const key = jobKey(id,strict);
    const signal = shutdown.signal;
    const stats = {calls:0,requests:0,tokens:0,reported:0,blocked:0,checked:0,reuse:false};
    const start = performance.now();
    try {
      // Не держим HTTP-ответ открытым. Дубликат ждёт первый результат, затем
      // независимо проверяет шаблон из кэша, не списывая ещё один запрос.
      await setImmediate();
      if (shared) await shared;
      if (signal.aborted || !store.v6Draft(owner,id)) return;
      const attempts = strategy && strategy.get().maxCalls < 2 ? 1 : 2;
      const answer = await measured(attempts,stats,()=>
        generator.propose(text,signal,!shared && permitted(),attempts,()=>store.countGeneratedAttempt(owner,id,key),strict));
      stats.calls = answer.calls;
      stats.requests = Math.max(stats.requests,answer.calls);
      if (signal.aborted || !('compiled' in answer) || !store.v6Draft(owner,id)) return;
      const {game,details} = answer.compiled;
      const linked = validateV6({...game,revision:{...game.revision,parent:id,edit:'generated-upgrade'}});
      if (!store.proveV6(linked)?.certificate) return;
      store.saveV6(owner,linked,id,key,exactOutput(linked,answer.source,answer.calls,details?.kept,details?.changed));
      stats.checked = 1;
      stats.reuse = answer.source === 'cache';
    } catch {
      // Сбой поставщика или записи не затрагивает уже выданную игру.
      stats.calls = Math.max(stats.calls,stats.requests);
    } finally {
      running.delete(id);
      if (!signal.aborted) {
        try {
          store.finishGeneratedUpgrade(owner,id,key,stats.calls);
          strategy?.record({...stats,entry:'compose',mode:strategy.get().mode,
            path:stats.calls?'creative':'economy',reason:'Фоновое улучшение пробной игры',
            ok:stats.checked>0,ms:Math.round(performance.now()-start),mock});
        } catch { /* Незавершённое задание остаётся терминальным, не списываем повторно. */ }
      }
    }
  }

  function start(owner:string, base:V6Draft, text:string, strict:boolean) {
    if (shutdown.signal.aborted || !base.generated?.canUpgrade) return;
    if (!strict && (!generated || running.size >= MAX_AWAITING || !permitted())) return;
    const key = jobKey(base.id,strict);
    if (strict && !store.claimGeneratedUpgrade(owner,base.id,key)) return;
    try {
      if (!generated || running.size >= MAX_AWAITING || !permitted()) {
        if (strict) store.finishGeneratedUpgrade(owner,base.id,key,0);
        return;
      }
      const digest = store.generatedTemplates.keyFor((strict ? 'rules-' : '') +
        text.normalize('NFC').trim().toLowerCase().replace(/ +/gu,' '));
      const shared = inflight.get(digest);
      if (!shared && !generated.quota(true).left) {
        if (strict) store.finishGeneratedUpgrade(owner,base.id,key,0);
        return;
      }
      if (!strict && !store.claimGeneratedUpgrade(owner,base.id,key)) return;
      running.add(base.id);
      const task = improve(generated,owner,base.id,text,strict,shared);
      if (!shared) {
        inflight.set(digest,task);
        void task.finally(()=>inflight.delete(digest));
      }
    } catch (error) {
      if (strict) store.finishGeneratedUpgrade(owner,base.id,key,0);
      else throw error;
    }
  }

  function enqueue(owner:string, base:V6Draft, text:string, strict = false) {
    try {
      start(owner,base,text,strict);
      return attach(owner,base);
    } catch {
      // Версия уже записана. Ошибка постановки задания не отменяет игру.
      return base;
    }
  }

  return {enqueue,attach,result,stop:()=>shutdown.abort()};
}
