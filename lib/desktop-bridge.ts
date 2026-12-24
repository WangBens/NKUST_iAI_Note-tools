'use client';

import type {
  DesktopUpdaterBridge,
  DesktopUpdaterState,
} from '@/components/desktop-update-button';

const DEFAULT_WEB_BRIDGE = '/api/audio';
const DEFAULT_WEB_IAI_API = '/api/iai';
const GITHUB_RELEASES_PAGE_URL =
  'https://github.com/WangBens/NKUST_iAI_Note-tools/releases';

let cachedBridgeUrl: string | null = null;
let cachedTauriUpdater: DesktopUpdaterBridge | null = null;

export function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as Record<string, unknown>;
  return '__TAURI_INTERNALS__' in win || '__TAURI__' in win;
}

/**
 * Returns the local audio/LLM bridge base URL:
 * - In Tauri v2 desktop: `http://127.0.0.1:<port>` from the embedded Rust bridge.
 * - On Web / Ubuntu server: `/api/audio` (routed through ubuntu-gateway.mjs).
 */
export async function resolveBridgeBaseUrl(): Promise<string> {
  if (!isTauriDesktop()) return DEFAULT_WEB_BRIDGE;
  if (cachedBridgeUrl) return cachedBridgeUrl;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const url = await invoke<string>('get_bridge_url');
    if (url && /^http:\/\/127\.0\.0\.1:\d+$/i.test(url)) {
      cachedBridgeUrl = url;
      return url;
    }
  } catch {
    // Fall back to default if invoked outside Tauri context
  }
  return DEFAULT_WEB_BRIDGE;
}

/**
 * Returns the NKUST iAI REST API proxy base URL (used for `/models` verification):
 * - In Tauri v2 desktop: `http://127.0.0.1:<port>/v1` (embedded Rust bridge).
 * - On Web / Ubuntu server: `/api/iai` (routed through ubuntu-gateway.mjs).
 */
export async function resolveIaiApiBaseUrl(): Promise<string> {
  if (!isTauriDesktop()) return DEFAULT_WEB_IAI_API;
  const bridgeBase = await resolveBridgeBaseUrl();
  if (/^http:\/\/127\.0\.0\.1:\d+$/i.test(bridgeBase)) {
    return `${bridgeBase}/v1`;
  }
  return DEFAULT_WEB_IAI_API;
}

function createTauriUpdaterBridge(): DesktopUpdaterBridge {
  let state: DesktopUpdaterState = {
    status: 'idle',
    currentVersion: '2.0.0',
    latestVersion: '',
    releaseUrl: GITHUB_RELEASES_PAGE_URL,
    releaseNotes: '',
    publishedAt: '',
    assetName: '',
    assetUrl: '',
    percent: 0,
    message: '',
  };

  let pendingUpdate: Awaited<
    ReturnType<typeof import('@tauri-apps/plugin-updater').check>
  > | null = null;
  const listeners = new Set<(next: DesktopUpdaterState) => void>();

  const emit = (patch: Partial<DesktopUpdaterState>) => {
    state = { ...state, ...patch };
    for (const cb of listeners) {
      try {
        cb(state);
      } catch {
        /* ignore listener errors */
      }
    }
    return state;
  };

  const loadVersion = async () => {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const ver = await invoke<string>('get_app_version');
      if (ver) emit({ currentVersion: ver });
    } catch {
      /* keep default */
    }
  };

  const checkForUpdates = async (manual = true): Promise<DesktopUpdaterState> => {
    if (state.status === 'downloading' || state.status === 'installing') {
      return state;
    }
    await loadVersion();
    emit({ status: 'checking', message: '' });
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const update = await check();
      if (!update) {
        pendingUpdate = null;
        return emit({
          status: 'up-to-date',
          latestVersion: state.currentVersion,
          percent: 0,
          message: '',
        });
      }
      pendingUpdate = update;
      return emit({
        status: 'available',
        currentVersion: update.currentVersion || state.currentVersion,
        latestVersion: update.version,
        releaseNotes: update.body || '',
        publishedAt: update.date || '',
        percent: 0,
        message: '',
      });
    } catch (error) {
      return emit({
        status: manual ? 'error' : 'up-to-date',
        message: manual
          ? error instanceof Error
            ? `檢查更新失敗：${error.message}`
            : '檢查更新失敗，請確認網路連線後再試。'
          : '',
      });
    }
  };

  const startUpdate = async (): Promise<DesktopUpdaterState> => {
    if (state.status === 'downloading' || state.status === 'installing') {
      return state;
    }
    if (!pendingUpdate) {
      return checkForUpdates(true);
    }
    emit({ status: 'downloading', percent: 0, message: '' });
    try {
      let totalBytes = 0;
      let downloadedBytes = 0;
      await pendingUpdate.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          totalBytes = event.data.contentLength ?? 0;
          downloadedBytes = 0;
          emit({ status: 'downloading', percent: 0 });
        } else if (event.event === 'Progress') {
          downloadedBytes += event.data.chunkLength;
          if (totalBytes > 0) {
            const pct = Math.min(
              99,
              Math.round((downloadedBytes / totalBytes) * 100),
            );
            emit({ status: 'downloading', percent: pct });
          }
        } else if (event.event === 'Finished') {
          emit({ status: 'installing', percent: 100 });
        }
      });
      return emit({
        status: 'installing',
        percent: 100,
        message: '更新已套用，請重新啟動應用程式。',
      });
    } catch (error) {
      return emit({
        status: 'error',
        percent: 0,
        message:
          error instanceof Error
            ? `下載或安裝更新失敗：${error.message}`
            : '下載更新時發生錯誤，請重試。',
      });
    }
  };

  // Run one silent background version check on desktop startup
  void loadVersion().then(() => checkForUpdates(false));

  return {
    getStatus: async () => {
      await loadVersion();
      return state;
    },
    checkForUpdates: () => checkForUpdates(true),
    startUpdate,
    onStatusChange: (callback) => {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
  };
}

export function getDesktopUpdaterBridge(): DesktopUpdaterBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  const legacy = (window as unknown as { desktopUpdater?: DesktopUpdaterBridge })
    .desktopUpdater;
  if (legacy) return legacy;
  if (!isTauriDesktop()) return undefined;
  if (!cachedTauriUpdater) {
    cachedTauriUpdater = createTauriUpdaterBridge();
  }
  return cachedTauriUpdater;
}
