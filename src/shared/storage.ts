import type { GameRecord, Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  autoPopup: true,
  exploreEval: true,
  depth: 'normal',
  boardTheme: 'slate',
  pieceSet: 'cburnett',
  sounds: true,
  soundVolume: 0.7,
};

export async function getSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.local.get('settings');
  const merged = { ...DEFAULT_SETTINGS, ...((settings ?? {}) as Partial<Settings>) };
  if (!(merged.depth === 'normal' || merged.depth === 'deep')) merged.depth = 'normal'; // "fast" was removed
  if (!(typeof merged.soundVolume === 'number' && merged.soundVolume >= 0 && merged.soundVolume <= 1)) merged.soundVolume = DEFAULT_SETTINGS.soundVolume;
  return merged;
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}

/* ---------- Finished games waiting to be reviewed (small, capped) ---------- */

const MAX_PENDING = 20;

export async function getPendingGames(): Promise<Record<string, GameRecord>> {
  const { pending } = await chrome.storage.local.get('pending');
  return (pending ?? {}) as Record<string, GameRecord>;
}

export async function putPendingGame(game: GameRecord, makeLast = true): Promise<void> {
  const pending = await getPendingGames();
  pending[game.id] = game;
  const ids = Object.keys(pending).sort((a, b) => pending[b].endedAt - pending[a].endedAt);
  for (const id of ids.slice(MAX_PENDING)) delete pending[id];
  const patch: Record<string, unknown> = { pending };
  if (makeLast) patch.lastGameId = game.id;
  await chrome.storage.local.set(patch);
}

export async function getPendingGame(id: string): Promise<GameRecord | undefined> {
  return (await getPendingGames())[id];
}

export async function getLastGame(): Promise<GameRecord | undefined> {
  const { lastGameId } = await chrome.storage.local.get('lastGameId');
  if (typeof lastGameId !== 'string') return undefined;
  return getPendingGame(lastGameId);
}

export async function clearPendingGames(): Promise<void> {
  await chrome.storage.local.remove(['pending', 'lastGameId', 'importState', 'batch']);
}

/* ---------- Import & background analysis state ---------- */

export interface ImportState {
  username?: string;
  lastSyncAt?: number;
}

export async function getImportState(): Promise<ImportState> {
  const { importState } = await chrome.storage.local.get('importState');
  return (importState ?? {}) as ImportState;
}

export async function setImportState(patch: Partial<ImportState>): Promise<void> {
  await chrome.storage.local.set({ importState: { ...(await getImportState()), ...patch } });
}

export interface BatchState {
  active: boolean;
  paused: boolean;
}

export async function getBatchState(): Promise<BatchState> {
  const { batch } = await chrome.storage.local.get('batch');
  return { active: false, paused: false, ...((batch ?? {}) as Partial<BatchState>) };
}

export async function setBatchState(s: BatchState): Promise<void> {
  await chrome.storage.local.set({ batch: s });
}

/* ---------- Fair play: is a game being played in any Chess.com tab? ---------- */

/** Tabs report "playing" with a heartbeat; stale entries are ignored. */
const PLAYING_TTL = 20_000;

export async function isAnyGameInProgress(): Promise<boolean> {
  const { playing } = await chrome.storage.session.get('playing');
  const now = Date.now();
  return Object.values((playing ?? {}) as Record<string, number>).some((t) => now - t < PLAYING_TTL);
}

/** Calls back whenever the in-progress status may have changed. */
export function watchGameInProgress(cb: (playing: boolean) => void): void {
  let last: boolean | undefined;
  const check = async () => {
    const now = await isAnyGameInProgress();
    if (now !== last) {
      last = now;
      cb(now);
    }
  };
  chrome.storage.session.onChanged.addListener((changes) => {
    if ('playing' in changes) void check();
  });
  setInterval(check, 5000);
  void check();
}
