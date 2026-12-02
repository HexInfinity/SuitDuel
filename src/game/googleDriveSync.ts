import {
  configsMatch,
  exportBackupJson,
  hasMeaningfulStats,
  importBackupJson,
  loadAutoSyncEnabled,
  loadConfig,
  loadStats,
  normalizeConfig,
  normalizeStats,
  saveAutoSyncEnabled,
  saveConfig,
  saveConflictBackup,
  saveStats,
  statsMatch,
} from './storage';
import type { CareerStats, GameConfig } from './types';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const SAVE_FILE_NAME = 'suitduel_save_v1.json';
const TOKEN_KEY = 'suitduel_gdrive_token_v1';
const EXPIRY_KEY = 'suitduel_gdrive_expiry_v1';

const DEFAULT_WEB_CLIENT_ID =
  (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string> }).env?.VITE_GOOGLE_WEB_CLIENT_ID) ||
  '382808774337-s9t26779rt2oit1v9qpb6l3vihv55h36.apps.googleusercontent.com';

export interface SuitDuelDriveSyncResult {
  success: boolean;
  status: 'synced' | 'uploaded' | 'downloaded' | 'conflict' | 'error' | 'needs-reauth';
  stats?: CareerStats;
  config?: GameConfig;
  localStats?: CareerStats;
  cloudStats?: CareerStats;
  cloudConfig?: GameConfig;
  fileId?: string;
  message: string;
}

interface CloudBackupPayload {
  stats: CareerStats;
  config?: GameConfig;
}

class SuitDuelGoogleDriveSync {
  private accessToken: string | null = null;
  private expiresAt = 0;
  private initialized = false;
  private inFlightSync: Promise<SuitDuelDriveSyncResult> | null = null;

  constructor() {
    this.restoreToken();
  }

  public isNativeCapacitor(): boolean {
    return (
      typeof window !== 'undefined' &&
      Boolean((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.())
    );
  }

  public isElectron(): boolean {
    return typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent);
  }

  public isAutoSyncEnabled(): boolean {
    return loadAutoSyncEnabled();
  }

  public isSignedIn(): boolean {
    return Boolean(this.accessToken && Date.now() < this.expiresAt - 30_000);
  }

  private restoreToken(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const token = window.localStorage.getItem(TOKEN_KEY);
      const exp = Number(window.localStorage.getItem(EXPIRY_KEY) || '0');
      if (token && exp > Date.now() + 30_000) {
        this.accessToken = token;
        this.expiresAt = exp;
      } else {
        this.clearToken();
      }
    } catch {
      this.clearToken();
    }
  }

  private saveToken(token: string, expiresInSeconds = 3500): void {
    this.accessToken = token;
    this.expiresAt = Date.now() + expiresInSeconds * 1000;
    saveAutoSyncEnabled(true);
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(TOKEN_KEY, token);
        window.localStorage.setItem(EXPIRY_KEY, String(this.expiresAt));
      } catch {}
    }
  }

  public clearToken(): void {
    this.accessToken = null;
    this.expiresAt = 0;
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.removeItem(TOKEN_KEY);
        window.localStorage.removeItem(EXPIRY_KEY);
      } catch {}
    }
  }

  private loadGsiScript(): Promise<void> {
    return new Promise((resolve, reject) => {
      const g = (window as { google?: { accounts?: { oauth2?: unknown } } }).google;
      if (g?.accounts?.oauth2) {
        resolve();
        return;
      }
      const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(new Error('Failed to load Google Identity Services')));
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Failed to load Google Identity Services'));
      document.head.appendChild(script);
    });
  }

  public async signInWithGoogleDrive(silentOnly = false): Promise<{ success: boolean; error?: string }> {
    if (this.isElectron()) {
      return { success: false, error: 'Google OAuth is blocked inside Electron. Use Export / Import JSON on desktop.' };
    }

    if (this.isNativeCapacitor()) {
      try {
        const { SocialLogin } = await import('@capgo/capacitor-social-login');
        if (!this.initialized) {
          await SocialLogin.initialize({ google: { webClientId: DEFAULT_WEB_CLIENT_ID } });
          this.initialized = true;
        }
        const timeoutMs = silentOnly ? 8_000 : 25_000;
        const res = await Promise.race([
          SocialLogin.login({
            provider: 'google',
            options: {
              scopes: [DRIVE_SCOPE],
              ...(silentOnly ? { filterByAuthorizedAccounts: true } : {}),
            } as { scopes: string[] },
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Google sign-in timed out. Please try again.')), timeoutMs),
          ),
        ]);
        const token = (res?.result as { accessToken?: { token?: string } })?.accessToken?.token;
        if (!token) return { success: false, error: 'Google did not return a Drive access token.' };
        this.saveToken(token, 3500);
        return { success: true };
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : 'Native Google Sign-In failed' };
      }
    }

    try {
      await this.loadGsiScript();
      return await new Promise((resolve) => {
        const oauth2 = (
          window as {
            google?: {
              accounts?: {
                oauth2?: {
                  initTokenClient: (cfg: {
                    client_id: string;
                    scope: string;
                    callback: (r: { access_token?: string; error?: string; error_description?: string }) => void;
                  }) => { requestAccessToken: (o?: { prompt?: string }) => void };
                };
              };
            };
          }
        ).google?.accounts?.oauth2;
        if (!oauth2) {
          resolve({ success: false, error: 'Google Identity Services unavailable.' });
          return;
        }
        const timer = silentOnly
          ? setTimeout(() => resolve({ success: false, error: 'Silent Google Drive refresh timed out.' }), 6_000)
          : null;
        const client = oauth2.initTokenClient({
          client_id: DEFAULT_WEB_CLIENT_ID,
          scope: DRIVE_SCOPE,
          callback: (resp) => {
            if (timer) clearTimeout(timer);
            if (resp.access_token) {
              this.saveToken(resp.access_token, 3500);
              resolve({ success: true });
            } else {
              resolve({
                success: false,
                error: resp.error_description || resp.error || 'Google Drive sign-in cancelled',
              });
            }
          },
        });
        client.requestAccessToken({ prompt: silentOnly ? '' : 'consent' });
      });
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Google Drive sign-in failed' };
    }
  }

  public async signOut(): Promise<void> {
    this.clearToken();
    saveAutoSyncEnabled(false);
    if (this.isNativeCapacitor()) {
      try {
        const { SocialLogin } = await import('@capgo/capacitor-social-login');
        await SocialLogin.logout({ provider: 'google' });
      } catch {}
    }
  }

  private async fetchWithAuth(url: string, init: RequestInit = {}, allowRetry = true): Promise<Response> {
    if (!this.accessToken) throw new Error('Not signed in to Google Drive');
    const headers = new Headers(init.headers || {});
    headers.set('Authorization', `Bearer ${this.accessToken}`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    let resp: Response;
    try {
      resp = await fetch(url, { ...init, headers, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    if (resp.status === 401 && allowRetry) {
      this.clearToken();
      const reauth = await this.signInWithGoogleDrive(true);
      if (reauth.success && this.accessToken) {
        return this.fetchWithAuth(url, init, false);
      }
    }
    return resp;
  }

  private async findSaveFile(): Promise<{ id: string } | null> {
    const q = encodeURIComponent(`name='${SAVE_FILE_NAME}' and trashed=false`);
    const resp = await this.fetchWithAuth(
      `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id)&pageSize=1`,
    );
    if (!resp.ok) throw new Error(`Drive lookup failed (${resp.status})`);
    const data = (await resp.json()) as { files?: Array<{ id?: string }> };
    const id = data.files?.[0]?.id;
    return id ? { id } : null;
  }

  private async downloadSaveFile(fileId: string): Promise<CloudBackupPayload> {
    const resp = await this.fetchWithAuth(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    );
    if (!resp.ok) throw new Error(`Drive download failed (${resp.status})`);
    const parsed = JSON.parse(await resp.text()) as {
      stats?: Partial<CareerStats>;
      config?: Partial<GameConfig>;
    } & Partial<CareerStats>;
    return {
      stats: normalizeStats(parsed.stats ?? parsed),
      config: parsed.config ? normalizeConfig(parsed.config) : undefined,
    };
  }

  private async uploadSaveFile(jsonStr: string, existingFileId?: string): Promise<string> {
    const metadata = existingFileId
      ? { name: SAVE_FILE_NAME }
      : { name: SAVE_FILE_NAME, parents: ['appDataFolder'] };
    const boundary = 'suitduel_multipart_boundary';
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${jsonStr}\r\n` +
      `--${boundary}--`;
    const url = existingFileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=multipart`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';
    const resp = await this.fetchWithAuth(url, {
      method: existingFileId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
    if (!resp.ok) throw new Error(`Drive upload failed (${resp.status})`);
    const res = (await resp.json()) as { id?: string };
    return res.id || existingFileId || '';
  }

  public async sync(options: { silentRefresh?: boolean } = {}): Promise<SuitDuelDriveSyncResult> {
    if (this.inFlightSync) return this.inFlightSync;

    const run = async (): Promise<SuitDuelDriveSyncResult> => {
      if (!this.isSignedIn()) {
        if (options.silentRefresh && this.isAutoSyncEnabled()) {
          const refreshed = await this.signInWithGoogleDrive(true);
          if (!refreshed.success) {
            return {
              success: false,
              status: 'needs-reauth',
              message: 'Google Drive session expired. Tap Sync with Google Drive to reconnect.',
            };
          }
        } else {
          return { success: false, status: 'error', message: 'Sign in with Google Drive first.' };
        }
      }

      try {
        const localStats = loadStats();
        const localConfig = loadConfig();
        const existing = await this.findSaveFile();
        if (!existing) {
          await this.uploadSaveFile(exportBackupJson());
          return {
            success: true,
            status: 'uploaded',
            stats: localStats,
            config: localConfig,
            message: 'Uploaded your Suit Duel save to Google Drive AppData.',
          };
        }

        const cloud = await this.downloadSaveFile(existing.id);
        const sameStats = statsMatch(localStats, cloud.stats);
        const sameConfig = !cloud.config || configsMatch(localConfig, cloud.config);

        if (sameStats && sameConfig) {
          return {
            success: true,
            status: 'synced',
            stats: localStats,
            config: localConfig,
            fileId: existing.id,
            message: 'Device and Google Drive saves are in sync.',
          };
        }

        // If only config differs (stats are identical), keep the latest local/cloud config in sync without conflict prompt.
        if (sameStats && cloud.config && !sameConfig) {
          await this.uploadSaveFile(exportBackupJson(), existing.id);
          return {
            success: true,
            status: 'uploaded',
            stats: localStats,
            config: localConfig,
            fileId: existing.id,
            message: 'Synced updated settings to Google Drive.',
          };
        }

        const localHas = hasMeaningfulStats(localStats);
        const cloudHas = hasMeaningfulStats(cloud.stats);
        if (!localHas && cloudHas) {
          saveConflictBackup(localStats);
          const imported = importBackupJson(
            JSON.stringify({ stats: cloud.stats, config: cloud.config }),
          );
          return {
            success: true,
            status: 'downloaded',
            stats: imported.stats ?? cloud.stats,
            config: imported.config ?? cloud.config ?? localConfig,
            fileId: existing.id,
            message: `Restored ${cloud.stats.wins} wins from Google Drive!`,
          };
        }
        if (localHas && !cloudHas) {
          saveConflictBackup(cloud.stats);
          await this.uploadSaveFile(exportBackupJson(), existing.id);
          return {
            success: true,
            status: 'uploaded',
            stats: localStats,
            config: localConfig,
            fileId: existing.id,
            message: 'Updated Google Drive with your device career stats.',
          };
        }

        return {
          success: false,
          status: 'conflict',
          localStats,
          cloudStats: cloud.stats,
          cloudConfig: cloud.config,
          fileId: existing.id,
          message: 'Device and Google Drive have different stats. Choose which save to keep.',
        };
      } catch (err) {
        return {
          success: false,
          status: 'error',
          message: err instanceof Error ? err.message : 'Google Drive sync failed.',
        };
      }
    };

    this.inFlightSync = run().finally(() => {
      this.inFlightSync = null;
    });
    return this.inFlightSync;
  }

  public async syncInBackground(): Promise<SuitDuelDriveSyncResult | null> {
    if (!this.isAutoSyncEnabled() || this.isElectron()) return null;
    return this.sync({ silentRefresh: true });
  }

  public async resolveConflictChoice(
    choice: 'local' | 'cloud',
    localStats: CareerStats,
    cloudStats: CareerStats,
    fileId?: string,
    cloudConfig?: GameConfig,
  ): Promise<SuitDuelDriveSyncResult> {
    try {
      if (choice === 'cloud') {
        saveConflictBackup(localStats);
        saveStats(cloudStats);
        if (cloudConfig) saveConfig(cloudConfig);
        return {
          success: true,
          status: 'downloaded',
          stats: cloudStats,
          config: cloudConfig ?? loadConfig(),
          message: 'Restored Google Drive save (previous device save backed up locally).',
        };
      } else {
        saveConflictBackup(cloudStats);
        await this.uploadSaveFile(exportBackupJson(), fileId);
        return {
          success: true,
          status: 'uploaded',
          stats: localStats,
          config: loadConfig(),
          message: 'Kept device save & updated Google Drive (overwritten Drive save backed up locally).',
        };
      }
    } catch (err) {
      return {
        success: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Failed to resolve conflict.',
      };
    }
  }
}

export const suitDuelDriveSync = new SuitDuelGoogleDriveSync();
