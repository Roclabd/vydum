import { applyCloudEdit } from '../../shared/v6/cloud.ts';
import type { GameV6 } from '../../shared/v6/contract.ts';

export const rainSaveKey = 'vydum.rain-garden.v1';
export const rainSaveEdit = 'lakes-help';

type EditStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function rainEditStorage(getStorage: () => EditStorage) {
  return {
    restore(game: GameV6): GameV6 {
      try {
        return getStorage().getItem(rainSaveKey) === rainSaveEdit ? applyCloudEdit(game, rainSaveEdit, null) : game;
      } catch {
        return game;
      }
    },
    save(): boolean {
      try {
        getStorage().setItem(rainSaveKey, rainSaveEdit);
        return true;
      } catch {
        return false;
      }
    },
    reset(): boolean {
      try {
        getStorage().removeItem(rainSaveKey);
        return true;
      } catch {
        return false;
      }
    },
  };
}
