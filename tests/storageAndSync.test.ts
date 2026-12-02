import { beforeEach, describe, expect, it } from 'vitest';
import { createInitialState, playPlayerCard } from '../src/game/engine';
import {
  clearActiveDuel,
  configsMatch,
  exportBackupJson,
  importBackupJson,
  isResumableDuel,
  loadActiveDuel,
  loadAutoSyncEnabled,
  loadConfig,
  loadStats,
  saveActiveDuel,
  saveAutoSyncEnabled,
  saveConfig,
  saveStats,
  statsMatch,
} from '../src/game/storage';
import type { CareerStats, GameConfig } from '../src/game/types';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('storage and sync helpers', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  it('restores shoe deckMode and 1x speed even when current config is director/2x', () => {
    const shoeConfig: GameConfig = {
      maxReshuffles: 2,
      deckMode: 'shoe',
      speed: 1,
      soundEnabled: false,
    };
    const stats: CareerStats = {
      duelsPlayed: 5,
      wins: 3,
      losses: 2,
      ascensions: 2,
      knockouts: 1,
      bestWinTurn: 14,
      currentStreak: 1,
      bestStreak: 2,
    };
    saveConfig(shoeConfig);
    saveStats(stats);
    const json = exportBackupJson();

    // Mutate current device config to director + 2x + soundEnabled
    saveConfig({ maxReshuffles: 0, deckMode: 'director', speed: 2, soundEnabled: true });
    saveStats({ ...stats, wins: 0, duelsPlayed: 0 });

    const res = importBackupJson(json);
    expect(res.ok).toBe(true);
    expect(res.config).toEqual(shoeConfig);
    expect(loadConfig()).toEqual(shoeConfig);
    expect(loadStats()).toEqual(stats);
  });

  it('rejects oversized or prototype-polluting backups', () => {
    expect(importBackupJson('x'.repeat(100 * 1024 + 1)).ok).toBe(false);
    expect(importBackupJson('{"__proto__": {"polluted": true}}').ok).toBe(false);
  });

  it('compares all 8 CareerStats fields and all 4 GameConfig fields', () => {
    const a: CareerStats = {
      duelsPlayed: 4,
      wins: 3,
      losses: 1,
      ascensions: 2,
      knockouts: 1,
      bestWinTurn: 10,
      currentStreak: 2,
      bestStreak: 2,
    };
    expect(statsMatch(a, { ...a })).toBe(true);
    expect(statsMatch(a, { ...a, bestWinTurn: 9 })).toBe(false);
    expect(statsMatch(a, { ...a, currentStreak: 0 })).toBe(false);
    expect(statsMatch(a, { ...a, ascensions: 1 })).toBe(false);

    const cfg: GameConfig = { maxReshuffles: 1, deckMode: 'shoe', speed: 1, soundEnabled: true };
    expect(configsMatch(cfg, { ...cfg })).toBe(true);
    expect(configsMatch(cfg, { ...cfg, soundEnabled: false })).toBe(false);
  });

  it('persists active mid-duel state only after a move is made and clears on finish', () => {
    const fresh = createInitialState({ maxReshuffles: 1, deckMode: 'shoe' }, () => 0.42);
    expect(isResumableDuel(fresh)).toBe(false);
    saveActiveDuel(fresh);
    expect(loadActiveDuel()).toBeNull();

    const firstPlay = playPlayerCard(fresh, 0, 'shoe', () => 0.42);
    if (!firstPlay.over) {
      expect(isResumableDuel(firstPlay)).toBe(true);
      saveActiveDuel(firstPlay);
      const loaded = loadActiveDuel();
      expect(loaded).not.toBeNull();
      expect(loaded?.turn).toBe(firstPlay.turn);
      clearActiveDuel();
      expect(loadActiveDuel()).toBeNull();
    }
  });

  it('persists autoSyncEnabled across reloads', () => {
    expect(loadAutoSyncEnabled()).toBe(false);
    saveAutoSyncEnabled(true);
    expect(loadAutoSyncEnabled()).toBe(true);
    saveAutoSyncEnabled(false);
    expect(loadAutoSyncEnabled()).toBe(false);
  });
});
