import type { CareerStats, GameConfig, GameState } from './types';

const CONFIG_KEY = 'suit-duel.config.v1';
const STATS_KEY = 'suit-duel.stats.v1';
const CONFLICT_BACKUP_KEY = 'suit-duel.conflict_backup.v1';
const AUTO_SYNC_KEY = 'suit-duel.autosync.v1';
const ACTIVE_DUEL_KEY = 'suit-duel.active_duel.v1';

export const DEFAULT_CONFIG: GameConfig = {
  maxReshuffles: 1,
  deckMode: 'shoe',
  speed: 1,
  soundEnabled: true,
};

export const DEFAULT_STATS: CareerStats = {
  duelsPlayed: 0,
  wins: 0,
  losses: 0,
  ascensions: 0,
  knockouts: 0,
  bestWinTurn: null,
  currentStreak: 0,
  bestStreak: 0,
};

function isNativeCapacitor(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.())
  );
}

function mirrorToNativePreferences(key: string, value: string): void {
  if (!isNativeCapacitor()) return;
  import('@capacitor/preferences')
    .then(({ Preferences }) => Preferences.set({ key, value }))
    .catch(() => {});
}

function removeFromNativePreferences(key: string): void {
  if (!isNativeCapacitor()) return;
  import('@capacitor/preferences')
    .then(({ Preferences }) => Preferences.remove({ key }))
    .catch(() => {});
}

export function normalizeConfig(raw?: Partial<GameConfig> | null, fallback: GameConfig = DEFAULT_CONFIG): GameConfig {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  return {
    maxReshuffles:
      typeof raw.maxReshuffles === 'number' && raw.maxReshuffles >= 0 && raw.maxReshuffles <= 3
        ? raw.maxReshuffles
        : fallback.maxReshuffles,
    deckMode: raw.deckMode === 'director' || raw.deckMode === 'shoe' ? raw.deckMode : fallback.deckMode,
    speed: raw.speed === 2 || raw.speed === 1 ? raw.speed : fallback.speed,
    soundEnabled: typeof raw.soundEnabled === 'boolean' ? raw.soundEnabled : fallback.soundEnabled,
  };
}

export function loadConfig(): GameConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    return normalizeConfig(JSON.parse(raw) as Partial<GameConfig>);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(config: GameConfig): void {
  try {
    const serialized = JSON.stringify(config);
    localStorage.setItem(CONFIG_KEY, serialized);
    mirrorToNativePreferences(CONFIG_KEY, serialized);
  } catch {
    // Ignore storage quota errors in restricted webviews.
  }
}

export function loadStats(): CareerStats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return { ...DEFAULT_STATS };
    return normalizeStats(JSON.parse(raw) as Partial<CareerStats>);
  } catch {
    return { ...DEFAULT_STATS };
  }
}

export function recordDuelOutcome(
  stats: CareerStats,
  winner: 'you' | 'ai',
  title: string,
  turn: number,
): CareerStats {
  const won = winner === 'you';
  const nextStreak = won ? stats.currentStreak + 1 : 0;
  const next: CareerStats = {
    duelsPlayed: stats.duelsPlayed + 1,
    wins: stats.wins + (won ? 1 : 0),
    losses: stats.losses + (won ? 0 : 1),
    ascensions: stats.ascensions + (won && title.includes('Ascension') ? 1 : 0),
    knockouts: stats.knockouts + (won && title.includes('Knockout') ? 1 : 0),
    bestWinTurn:
      won && (stats.bestWinTurn === null || turn < stats.bestWinTurn) ? turn : stats.bestWinTurn,
    currentStreak: nextStreak,
    bestStreak: Math.max(stats.bestStreak, nextStreak),
  };
  saveStats(next);
  return next;
}

export function normalizeStats(raw?: Partial<CareerStats> | null): CareerStats {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_STATS };
  return {
    duelsPlayed: typeof raw.duelsPlayed === 'number' && raw.duelsPlayed >= 0 ? raw.duelsPlayed : 0,
    wins: typeof raw.wins === 'number' && raw.wins >= 0 ? raw.wins : 0,
    losses: typeof raw.losses === 'number' && raw.losses >= 0 ? raw.losses : 0,
    ascensions: typeof raw.ascensions === 'number' && raw.ascensions >= 0 ? raw.ascensions : 0,
    knockouts: typeof raw.knockouts === 'number' && raw.knockouts >= 0 ? raw.knockouts : 0,
    bestWinTurn: typeof raw.bestWinTurn === 'number' && raw.bestWinTurn > 0 ? raw.bestWinTurn : null,
    currentStreak: typeof raw.currentStreak === 'number' && raw.currentStreak >= 0 ? raw.currentStreak : 0,
    bestStreak: typeof raw.bestStreak === 'number' && raw.bestStreak >= 0 ? raw.bestStreak : 0,
  };
}

export function hasMeaningfulStats(stats: CareerStats): boolean {
  return stats.duelsPlayed > 0 || stats.wins > 0 || stats.losses > 0 || stats.bestStreak > 0;
}

export function statsMatch(a: CareerStats, b: CareerStats): boolean {
  return (
    a.duelsPlayed === b.duelsPlayed &&
    a.wins === b.wins &&
    a.losses === b.losses &&
    a.ascensions === b.ascensions &&
    a.knockouts === b.knockouts &&
    a.bestWinTurn === b.bestWinTurn &&
    a.currentStreak === b.currentStreak &&
    a.bestStreak === b.bestStreak
  );
}

export function configsMatch(a: GameConfig, b: GameConfig): boolean {
  return (
    a.maxReshuffles === b.maxReshuffles &&
    a.deckMode === b.deckMode &&
    a.speed === b.speed &&
    a.soundEnabled === b.soundEnabled
  );
}

export function saveStats(stats: CareerStats): void {
  try {
    const serialized = JSON.stringify(stats);
    localStorage.setItem(STATS_KEY, serialized);
    mirrorToNativePreferences(STATS_KEY, serialized);
  } catch {
    // Ignore storage quota errors.
  }
}

export function loadAutoSyncEnabled(): boolean {
  try {
    return localStorage.getItem(AUTO_SYNC_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveAutoSyncEnabled(enabled: boolean): void {
  try {
    const val = enabled ? '1' : '0';
    localStorage.setItem(AUTO_SYNC_KEY, val);
    mirrorToNativePreferences(AUTO_SYNC_KEY, val);
  } catch {
    // Ignore storage quota errors.
  }
}

export function isResumableDuel(state: GameState | null | undefined): state is GameState {
  if (!state || typeof state !== 'object') return false;
  if (state.over) return false;
  if (!state.you || !state.ai || !Array.isArray(state.you.hand) || !Array.isArray(state.ai.hand)) {
    return false;
  }
  return state.turn > 1 || state.lastCard !== null || (Array.isArray(state.discard) && state.discard.length > 0);
}

export function loadActiveDuel(): GameState | null {
  try {
    const raw = localStorage.getItem(ACTIVE_DUEL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GameState;
    return isResumableDuel(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveActiveDuel(state: GameState): void {
  if (!isResumableDuel(state)) {
    clearActiveDuel();
    return;
  }
  try {
    const serialized = JSON.stringify(state);
    localStorage.setItem(ACTIVE_DUEL_KEY, serialized);
    mirrorToNativePreferences(ACTIVE_DUEL_KEY, serialized);
  } catch {
    // Ignore storage quota errors.
  }
}

export function clearActiveDuel(): void {
  try {
    localStorage.removeItem(ACTIVE_DUEL_KEY);
    removeFromNativePreferences(ACTIVE_DUEL_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export interface HydratedNativeState {
  stats: CareerStats | null;
  config: GameConfig | null;
  autoSyncEnabled: boolean | null;
  activeDuel: GameState | null;
}

export async function hydrateFromNativePreferences(): Promise<HydratedNativeState> {
  const empty: HydratedNativeState = {
    stats: null,
    config: null,
    autoSyncEnabled: null,
    activeDuel: null,
  };
  if (!isNativeCapacitor()) return empty;
  try {
    const { Preferences } = await import('@capacitor/preferences');

    const currentStats = loadStats();
    if (!hasMeaningfulStats(currentStats)) {
      const { value } = await Preferences.get({ key: STATS_KEY });
      if (value) {
        const migrated = normalizeStats(JSON.parse(value) as Partial<CareerStats>);
        if (hasMeaningfulStats(migrated)) {
          saveStats(migrated);
          empty.stats = migrated;
        }
      }
    }

    if (!localStorage.getItem(CONFIG_KEY)) {
      const { value } = await Preferences.get({ key: CONFIG_KEY });
      if (value) {
        const migratedCfg = normalizeConfig(JSON.parse(value) as Partial<GameConfig>);
        saveConfig(migratedCfg);
        empty.config = migratedCfg;
      }
    }

    if (!localStorage.getItem(AUTO_SYNC_KEY)) {
      const { value } = await Preferences.get({ key: AUTO_SYNC_KEY });
      if (value === '1' || value === '0') {
        const enabled = value === '1';
        saveAutoSyncEnabled(enabled);
        empty.autoSyncEnabled = enabled;
      }
    }

    if (!localStorage.getItem(ACTIVE_DUEL_KEY)) {
      const { value } = await Preferences.get({ key: ACTIVE_DUEL_KEY });
      if (value) {
        const parsed = JSON.parse(value) as GameState;
        if (isResumableDuel(parsed)) {
          saveActiveDuel(parsed);
          empty.activeDuel = parsed;
        }
      }
    }

    return empty;
  } catch {
    return empty;
  }
}

export function exportBackupJson(): string {
  return JSON.stringify(
    {
      schema: 'suitduel_backup_v1',
      exportedAt: new Date().toISOString(),
      stats: loadStats(),
      config: loadConfig(),
    },
    null,
    2,
  );
}

export function importBackupJson(jsonText: string): {
  ok: boolean;
  error?: string;
  stats?: CareerStats;
  config?: GameConfig;
} {
  try {
    if (typeof jsonText !== 'string' || jsonText.length > 100 * 1024) {
      return { ok: false, error: 'Backup file exceeds maximum allowable size (100 KB).' };
    }
    if (jsonText.includes('__proto__') || jsonText.includes('constructor') || jsonText.includes('prototype')) {
      return { ok: false, error: 'Invalid backup payload: forbidden property names.' };
    }
    const parsed = JSON.parse(jsonText) as {
      stats?: Partial<CareerStats>;
      config?: Partial<GameConfig>;
    } & Partial<CareerStats>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Invalid JSON backup format.' };
    }
    const nextStats = normalizeStats(parsed.stats ?? parsed);
    const currentConfig = loadConfig();
    const nextConfig = parsed.config ? normalizeConfig(parsed.config, currentConfig) : currentConfig;

    saveStats(nextStats);
    saveConfig(nextConfig);
    return { ok: true, stats: nextStats, config: nextConfig };
  } catch {
    return { ok: false, error: 'Invalid JSON backup file.' };
  }
}

export function saveConflictBackup(stats: CareerStats): void {
  try {
    localStorage.setItem(CONFLICT_BACKUP_KEY, JSON.stringify(stats));
  } catch {}
}

export function getConflictBackup(): CareerStats | null {
  try {
    const raw = localStorage.getItem(CONFLICT_BACKUP_KEY);
    if (!raw) return null;
    return normalizeStats(JSON.parse(raw) as Partial<CareerStats>);
  } catch {
    return null;
  }
}

export function restoreConflictBackup(): CareerStats | null {
  const backup = getConflictBackup();
  if (!backup) return null;
  const current = loadStats();
  saveStats(backup);
  saveConflictBackup(current);
  return backup;
}

export async function exportBackupSmart(): Promise<{
  method: 'share' | 'download' | 'clipboard' | 'manual';
  json: string;
  filename: string;
}> {
  const json = exportBackupJson();
  const filename = `suitduel-backup-${new Date().toISOString().slice(0, 10)}.json`;

  if (isNativeCapacitor()) {
    try {
      const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
        import('@capacitor/filesystem'),
        import('@capacitor/share'),
      ]);
      const writeRes = await Filesystem.writeFile({
        path: filename,
        data: json,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      await Share.share({
        title: 'Suit Duel: 200 Save Backup',
        text: 'Save backup file for Suit Duel: 200',
        url: writeRes.uri,
        dialogTitle: 'Export Save Backup JSON',
      });
      return { method: 'share', json, filename };
    } catch {}
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([json], filename, { type: 'application/json' });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: 'Suit Duel: 200 Save Backup', files: [file] });
        return { method: 'share', json, filename };
      }
    } catch {}
  }

  if (!isNativeCapacitor() && typeof document !== 'undefined') {
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return { method: 'download', json, filename };
    } catch {}
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(json);
      return { method: 'clipboard', json, filename };
    } catch {}
  }

  return { method: 'manual', json, filename };
}
