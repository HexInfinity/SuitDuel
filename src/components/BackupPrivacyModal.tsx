import React, { useRef, useState } from 'react';
import { Cloud, Download, RefreshCw, ShieldCheck, Upload, X } from 'lucide-react';
import {
  exportBackupJson,
  exportBackupSmart,
  getConflictBackup,
  importBackupJson,
  restoreConflictBackup,
} from '../game/storage';
import { suitDuelDriveSync } from '../game/googleDriveSync';
import type { CareerStats, GameConfig } from '../game/types';

declare const __APP_VERSION__: string | undefined;

interface BackupPrivacyModalProps {
  onBackupRestored: (stats: CareerStats, config?: GameConfig) => void;
  onSyncStateChange?: () => void;
  onClose: () => void;
}

export const BackupPrivacyModal: React.FC<BackupPrivacyModalProps> = ({
  onBackupRestored,
  onSyncStateChange,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isDriveSignedIn, setIsDriveSignedIn] = useState(() => suitDuelDriveSync.isSignedIn());
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(() => suitDuelDriveSync.isAutoSyncEnabled());
  const [conflict, setConflict] = useState<{
    localStats: CareerStats;
    cloudStats: CareerStats;
    cloudConfig?: GameConfig;
    fileId?: string;
  } | null>(null);
  const [hasConflictBackup, setHasConflictBackup] = useState(() => Boolean(getConflictBackup()));
  const [showTextBackup, setShowTextBackup] = useState(false);
  const [manualText, setManualText] = useState('');

  const handleExport = async () => {
    const res = await exportBackupSmart();
    setManualText(res.json);
    if (res.method === 'share') {
      setStatusMsg('Share sheet opened — save your backup JSON anywhere!');
    } else if (res.method === 'clipboard') {
      setStatusMsg('Backup JSON copied to clipboard! (Also shown below)');
      setShowTextBackup(true);
    } else if (res.method === 'download') {
      setStatusMsg(`Exported ${res.filename}`);
    } else {
      setShowTextBackup(true);
      setStatusMsg('Copy the JSON text below to save your backup.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 100 * 1024) {
      setStatusMsg('Backup file exceeds maximum allowable size (100 KB).');
      return;
    }
    const text = await file.text();
    const res = importBackupJson(text);
    if (!res.ok || !res.stats) {
      setStatusMsg(res.error ?? 'Failed to restore backup.');
      return;
    }
    onBackupRestored(res.stats, res.config);
    setStatusMsg('Backup restored successfully!');
  };

  const handleRestoreManualText = () => {
    if (!manualText.trim()) return;
    const res = importBackupJson(manualText);
    if (!res.ok || !res.stats) {
      setStatusMsg(res.error ?? 'Failed to restore backup.');
      return;
    }
    onBackupRestored(res.stats, res.config);
    setStatusMsg('Backup restored from pasted JSON!');
  };

  const handleDriveSignIn = async () => {
    setIsSyncing(true);
    setStatusMsg('Connecting to your Google Drive...');
    try {
      const authRes = await suitDuelDriveSync.signInWithGoogleDrive();
      if (!authRes.success) {
        setStatusMsg(authRes.error ?? 'Google Drive sign-in cancelled.');
        return;
      }
      setIsDriveSignedIn(true);
      setAutoSyncEnabled(true);
      onSyncStateChange?.();
      const syncRes = await suitDuelDriveSync.sync();
      if (syncRes.status === 'conflict' && syncRes.localStats && syncRes.cloudStats) {
        setConflict({
          localStats: syncRes.localStats,
          cloudStats: syncRes.cloudStats,
          cloudConfig: syncRes.cloudConfig,
          fileId: syncRes.fileId,
        });
      } else if (syncRes.success && syncRes.stats) {
        onBackupRestored(syncRes.stats, syncRes.config);
        setHasConflictBackup(Boolean(getConflictBackup()));
      }
      setStatusMsg(syncRes.message);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDriveSync = async () => {
    setIsSyncing(true);
    setStatusMsg('Syncing with Google Drive...');
    try {
      const syncRes = await suitDuelDriveSync.sync({ silentRefresh: true });
      setIsDriveSignedIn(suitDuelDriveSync.isSignedIn());
      if (syncRes.status === 'conflict' && syncRes.localStats && syncRes.cloudStats) {
        setConflict({
          localStats: syncRes.localStats,
          cloudStats: syncRes.cloudStats,
          cloudConfig: syncRes.cloudConfig,
          fileId: syncRes.fileId,
        });
      } else if (syncRes.success && syncRes.stats) {
        onBackupRestored(syncRes.stats, syncRes.config);
        setHasConflictBackup(Boolean(getConflictBackup()));
      }
      setStatusMsg(syncRes.message);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleResolveConflict = async (choice: 'local' | 'cloud') => {
    if (!conflict) return;
    setIsSyncing(true);
    try {
      const res = await suitDuelDriveSync.resolveConflictChoice(
        choice,
        conflict.localStats,
        conflict.cloudStats,
        conflict.fileId,
        conflict.cloudConfig,
      );
      if (res.success && res.stats) {
        onBackupRestored(res.stats, res.config);
        setConflict(null);
        setHasConflictBackup(Boolean(getConflictBackup()));
      }
      setStatusMsg(res.message);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleUndoConflict = () => {
    const restored = restoreConflictBackup();
    if (restored) {
      onBackupRestored(restored);
      setHasConflictBackup(Boolean(getConflictBackup()));
      setStatusMsg('Restored pre-sync backup!');
    }
  };

  const driveStatusLabel = isDriveSignedIn
    ? 'Auto-Sync On'
    : autoSyncEnabled
      ? 'Sync Enabled (Reconnect)'
      : 'Local Only';

  return (
    <div className="sd-modal-backdrop" onClick={onClose}>
      <div className="sd-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 400, gap: 12 }}>
        <div className="sd-row-between">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={18} style={{ color: '#34d399' }} />
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
              Backup &amp; Privacy{' '}
              <span style={{ fontSize: 11, opacity: 0.75 }}>
                v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'}
              </span>
            </h2>
          </div>
          <button type="button" className="sd-btn" onClick={onClose} aria-label="Close backup">
            <X size={14} />
          </button>
        </div>

        <div className="sd-panel" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>Local Save Export &amp; Import</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="sd-btn sd-btn-emerald"
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => void handleExport()}
            >
              <Download size={14} />
              Export JSON
            </button>
            <button
              type="button"
              className="sd-btn"
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={14} />
              Import JSON
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json,text/plain"
              style={{ display: 'none' }}
              onChange={(e) => void handleFileChange(e)}
            />
          </div>
          <button
            type="button"
            onClick={() => {
              const next = !showTextBackup;
              setShowTextBackup(next);
              if (next && !manualText) setManualText(exportBackupJson());
            }}
            style={{
              background: 'none',
              border: 'none',
              color: '#fcd34d',
              fontSize: 11,
              textAlign: 'left',
              padding: 0,
              cursor: 'pointer',
              textDecoration: 'underline',
            }}
          >
            {showTextBackup ? 'Hide Copy / Paste Save Text' : 'Copy / Paste Save Text (Mobile Fallback)'}
          </button>
          {showTextBackup && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <textarea
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                rows={3}
                style={{
                  width: '100%',
                  fontSize: 11,
                  fontFamily: 'monospace',
                  background: 'rgba(0,0,0,0.4)',
                  color: '#fff',
                  borderRadius: 8,
                  padding: 6,
                }}
              />
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="sd-btn"
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => {
                    const txt = exportBackupJson();
                    setManualText(txt);
                    void navigator.clipboard
                      ?.writeText(txt)
                      .then(() => setStatusMsg('Copied JSON to clipboard!'))
                      .catch(() => {});
                  }}
                >
                  Copy JSON
                </button>
                <button
                  type="button"
                  className="sd-btn sd-btn-emerald"
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={handleRestoreManualText}
                >
                  Restore Pasted JSON
                </button>
              </div>
            </div>
          )}
          {statusMsg && <div style={{ fontSize: 11.5, color: '#fcd34d', fontWeight: 600 }}>{statusMsg}</div>}
        </div>

        <div className="sd-panel" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="sd-row-between">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
              <Cloud size={14} style={{ color: '#93c5fd' }} />
              Google Drive Sync
            </span>
            <span style={{ fontSize: 11, opacity: 0.75 }}>{driveStatusLabel}</span>
          </div>
          <p style={{ margin: 0, fontSize: 11.5, color: '#cbd5e1' }}>
            Stores <code>suitduel_save_v1.json</code> in your personal Google Drive AppData folder and auto-syncs after
            each duel and settings change.
          </p>
          {conflict && (
            <div
              style={{
                padding: 8,
                borderRadius: 10,
                border: '1px solid #f59e0b',
                background: 'rgba(120,53,15,0.25)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 700, color: '#fde68a' }}>Choose Which Save to Keep:</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="sd-btn"
                  style={{ flex: 1, justifyContent: 'center' }}
                  disabled={isSyncing}
                  onClick={() => void handleResolveConflict('local')}
                >
                  Keep Device ({conflict.localStats.wins}W)
                </button>
                <button
                  type="button"
                  className="sd-btn sd-btn-emerald"
                  style={{ flex: 1, justifyContent: 'center' }}
                  disabled={isSyncing}
                  onClick={() => void handleResolveConflict('cloud')}
                >
                  Use Drive ({conflict.cloudStats.wins}W)
                </button>
              </div>
            </div>
          )}
          {hasConflictBackup && !conflict && (
            <button
              type="button"
              onClick={handleUndoConflict}
              style={{
                background: 'none',
                border: 'none',
                color: '#fcd34d',
                fontSize: 11,
                textAlign: 'left',
                padding: 0,
                cursor: 'pointer',
                textDecoration: 'underline',
              }}
            >
              Undo last sync overwrite (restore pre-sync backup)
            </button>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            {isDriveSignedIn ? (
              <>
                <button
                  type="button"
                  className="sd-btn sd-btn-emerald"
                  style={{ flex: 1, justifyContent: 'center' }}
                  disabled={isSyncing}
                  onClick={() => void handleDriveSync()}
                >
                  <RefreshCw size={13} />
                  {isSyncing ? 'Syncing...' : 'Sync Drive'}
                </button>
                <button
                  type="button"
                  className="sd-btn"
                  style={{ flex: 1, justifyContent: 'center' }}
                  disabled={isSyncing}
                  onClick={() =>
                    void suitDuelDriveSync.signOut().then(() => {
                      setIsDriveSignedIn(false);
                      setAutoSyncEnabled(false);
                      onSyncStateChange?.();
                      setStatusMsg('Disconnected from Google Drive.');
                    })
                  }
                >
                  Disconnect
                </button>
              </>
            ) : (
              <button
                type="button"
                className="sd-btn sd-btn-emerald"
                style={{ width: '100%', justifyContent: 'center' }}
                disabled={isSyncing}
                onClick={() => void handleDriveSignIn()}
              >
                <Cloud size={14} />
                {isSyncing
                  ? 'Connecting...'
                  : autoSyncEnabled
                    ? 'Reconnect Google Drive'
                    : 'Sync with Google Drive'}
              </button>
            )}
          </div>
        </div>

        <div style={{ fontSize: 11, color: '#94a3b8' }}>
          Zero ads, zero trackers.{' '}
          <a href="/privacy.html" target="_blank" rel="noopener noreferrer" style={{ color: '#93c5fd' }}>
            Privacy Policy
          </a>
        </div>
      </div>
    </div>
  );
};
