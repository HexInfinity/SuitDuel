import type { CareerStats, GameConfig } from './types';

const CONFIG_KEY = 'suit-duel.config.v1';
const STATS_KEY = 'suit-duel.stats.v1';
const CONFLICT_BACKUP_KEY = 'suit-duel.conflict_backup.v1';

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

export function loadConfig(): GameConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<GameConfig>;
    return {
      maxReshuffles:
        typeof parsed.maxReshuffles === 'number' && parsed.maxReshuffles >= 0 && parsed.maxReshuffles <= 3
          ? parsed.maxReshuffles
          : DEFAULT_CONFIG.maxReshuffles,
      deckMode: parsed.deckMode === 'director' ? 'director' : 'shoe',
      speed: parsed.speed === 2 ? 2 : 1,
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function saveConfig(config: GameConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors in restricted webviews.
  }
}

export function loadStats(): CareerStats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return DEFAULT_STATS;
    const parsed = JSON.parse(raw) as Partial<CareerStats>;
    return {
      ...DEFAULT_STATS,
      ...parsed,
    };
  } catch {
    return DEFAULT_STATS;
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

function isNativeCapacitor(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.())
  );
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

export function saveStats(stats: CareerStats): void {
  try {
    const serialized = JSON.stringify(stats);
    localStorage.setItem(STATS_KEY, serialized);
    if (isNativeCapacitor()) {
      import('@capacitor/preferences')
        .then(({ Preferences }) => Preferences.set({ key: STATS_KEY, value: serialized }))
        .catch(() => {});
    }
  } catch {
    // Ignore storage quota errors.
  }
}

export async function hydrateFromNativePreferences(): Promise<CareerStats | null> {
  if (!isNativeCapacitor()) return null;
  try {
    const current = loadStats();
    if (hasMeaningfulStats(current)) return null;
    const { Preferences } = await import('@capacitor/preferences');
    const { value } = await Preferences.get({ key: STATS_KEY });
    if (!value) return null;
    const migrated = normalizeStats(JSON.parse(value) as Partial<CareerStats>);
    if (!hasMeaningfulStats(migrated)) return null;
    saveStats(migrated);
    return migrated;
  } catch {
    return null;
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

export function importBackupJson(jsonText: string): { ok: boolean; error?: string; stats?: CareerStats; config?: GameConfig } {
  try {
    if (typeof jsonText !== 'string' || jsonText.length > 100 * 1024) {
      return { ok: false, error: 'Backup file exceeds maximum allowable size (100 KB).' };
    }
    if (jsonText.includes('__proto__') || jsonText.includes('constructor') || jsonText.includes('prototype')) {
      return { ok: false, error: 'Invalid backup payload: forbidden property names.' };
    }
    const parsed = JSON.parse(jsonText) as { stats?: Partial<CareerStats>; config?: Partial<GameConfig> } & Partial<CareerStats>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Invalid JSON backup format.' };
    }
    const nextStats = normalizeStats(parsed.stats ?? parsed);
    const nextConfig: GameConfig = {
      maxReshuffles:
        typeof parsed.config?.maxReshuffles === 'number' && parsed.config.maxReshuffles >= 0 && parsed.config.maxReshuffles <= 3
          ? parsed.config.maxReshuffles
          : loadConfig().maxReshuffles,
      deckMode: parsed.config?.deckMode === 'director' ? 'director' : loadConfig().deckMode,
      speed: parsed.config?.speed === 2 ? 2 : loadConfig().speed,
      soundEnabled: typeof parsed.config?.soundEnabled === 'boolean' ? parsed.config.soundEnabled : loadConfig().soundEnabled,
    };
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

export async function exportBackupSmart(): Promise<{ method: 'share' | 'download' | 'clipboard' | 'manual'; json: string; filename: string }> {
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
