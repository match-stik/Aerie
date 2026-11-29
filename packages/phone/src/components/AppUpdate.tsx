// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { useEffect, useState } from 'react';
import { Download, Loader2, Check, Smartphone } from 'lucide-react';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { cn } from '../lib/utils';
import { apiFetch } from '../aerie';
import type { ThemeConfig } from '../lib/theme';

interface Props {
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

interface StagedShell {
  available: boolean;
  versionCode?: number;
  versionName?: string;
  builtAt?: string;
  notes?: string;
  bytes?: number;
}

/** The shell's own updater (AppUpdaterPlugin.java, app 1.48 on). */
interface AppUpdaterBridge {
  install(options: { versionCode: number }): Promise<{ state: string }>;
  addListener(event: 'updateState', listener: (change: { state: string }) => void): Promise<PluginListenerHandle>;
}
const AppUpdater = registerPlugin<AppUpdaterBridge>('AppUpdater');

/** What the update button says while the shell's own updater works. */
const UPDATE_WORDS: Record<string, string> = {
  starting: 'Starting…',
  downloading: 'Downloading…',
  'installer-open': 'Installer opened, tap again if it closed',
  'needs-permission': 'Allow Aerie to install updates, then tap here again',
  failed: "That didn't work, tap to try again",
};

/**
 * The Android shell's update lane, with a button on it.
 *
 * /api/app/version and /api/app/download have existed since the shell did,
 * and nothing ever called them — so installing a new shell meant typing the
 * download URL in by hand. The routes were the hard part; this is the door.
 *
 * The served UI ships with every build, so this card only speaks up when the
 * NATIVE layer moved: it compares the running build number against the staged
 * one and stays quiet when they match. In a browser there is no shell to
 * update, so it offers the download instead of pretending to compare.
 */
export function AppUpdate({ themeConfig, themeMode }: Props) {
  const colors = themeConfig[themeMode];
  const [staged, setStaged] = useState<StagedShell | null>(null);
  const [installed, setInstalled] = useState<{ version: string; build: number } | null>(null);
  const [loading, setLoading] = useState(true);

  const native = Capacitor.isNativePlatform();
  // A shell that has its own updater fetches the update into its own storage
  // and opens the installer itself, so nothing lands in their person Downloads
  // (Danielle's idea, Oct 25 2026). An older shell still gets the link.
  const inApp = native && Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('AppUpdater');
  const [updateState, setUpdateState] = useState<string | null>(null);

  useEffect(() => {
    if (!inApp) return;
    let handle: PluginListenerHandle | null = null;
    let gone = false;
    AppUpdater.addListener('updateState', (change) => setUpdateState(change.state))
      .then((h) => { if (gone) h.remove(); else handle = h; })
      .catch(() => {});
    return () => { gone = true; handle?.remove(); };
  }, [inApp]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const res = await apiFetch('/api/app/version');
        // A phone build can reach a backend that predates this route, and the
        // SPA fallback answers those with 200 + HTML. Shape-check before use.
        const data: unknown = res.ok ? await res.json() : null;
        if (!cancelled && data && typeof data === 'object' && 'available' in data) {
          setStaged(data as StagedShell);
        }
      } catch {
        /* no shell staged, or no route — the card simply says nothing */
      }

      if (native) {
        try {
          const info = await CapApp.getInfo();
          const build = Number.parseInt(info.build, 10);
          if (!cancelled) {
            setInstalled({ version: info.version, build: Number.isNaN(build) ? 0 : build });
          }
        } catch {
          /* older shell without the App plugin — fall back to offering it */
        }
      }

      if (!cancelled) setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [native]);

  if (loading || !staged?.available) return null;

  const stagedCode = staged.versionCode ?? 0;
  const upToDate = installed !== null && installed.build >= stagedCode;
  const readableSize = staged.bytes ? `${Math.round(staged.bytes / 1024 / 1024)} MB` : null;

  return (
    <section className={cn('space-y-4 p-4 rounded-2xl border backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
      <h3 className={cn('micro-label', colors.accentText)}>Android App</h3>
      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <Smartphone size={16} className="mt-0.5 shrink-0" style={{ color: colors.accentInk }} />
          <div className="min-w-0 flex-1">
            <span className={cn('block text-sm font-medium', colors.textMain)}>
              {upToDate ? `Up to date — v${installed?.version}` : `Version ${staged.versionName} available`}
            </span>
            <span className={cn('block text-[11px] leading-relaxed', colors.textMuted)}>
              {installed && !upToDate && `You're on v${installed.version}. `}
              {!native && 'The house serves its own build. '}
              {readableSize}
            </span>
          </div>
        </div>

        {staged.notes && !upToDate && (
          <p className={cn('text-[10px] leading-relaxed', colors.textMuted)}>{staged.notes}</p>
        )}

        {upToDate ? (
          <div className={cn('flex items-center gap-1.5 text-[10px] uppercase tracking-wider', colors.textMuted)}>
            <Check size={12} style={{ color: colors.accentInk }} /> Nothing to install
          </div>
        ) : (
          inApp ? (
            <>
              <button
                type="button"
                disabled={updateState === 'starting' || updateState === 'downloading'}
                onClick={async () => {
                  setUpdateState('starting');
                  try {
                    const started = await AppUpdater.install({ versionCode: stagedCode });
                    setUpdateState(started.state);
                  } catch {
                    setUpdateState('failed');
                  }
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold active:scale-[0.99] disabled:opacity-70"
                style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
              >
                {updateState === 'starting' || updateState === 'downloading'
                  ? <Loader2 size={14} className="animate-spin" />
                  : <Download size={14} />}
                {(updateState && UPDATE_WORDS[updateState]) || 'Update'}
              </button>
              <p className={cn('text-[10px] leading-relaxed', colors.textMuted)}>
                Fetched straight into the app, so nothing lands in your Downloads,
                and the installer opens on its own. The first time, Android asks
                once whether Aerie may install updates.
              </p>
            </>
          ) : (
          <>
            {/* An ordinary link, deliberately. The route already answers with
                Content-Disposition, which is the one thing the shell's
                DownloadListener waits to hear — so this lands in Downloads
                with the session cookie attached, same as always. */}
            <a
              href="/api/app/download"
              className="flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold active:scale-[0.99]"
              style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
            >
              <Download size={14} />
              {native ? 'Download update' : 'Download the app'}
            </a>
            <p className={cn('text-[10px] leading-relaxed', colors.textMuted)}>
              Signed with the same key, so it installs over the top — nothing to
              uninstall. Android will ask you to confirm; open it from your
              notifications when the download finishes.
            </p>
          </>
          )
        )}
      </div>
    </section>
  );
}
