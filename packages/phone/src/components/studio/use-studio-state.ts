// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { useState, useRef, useEffect, useCallback, type ChangeEvent, type MouseEvent, type TouchEvent } from 'react';
import { apiFetch } from '../../aerie';
import { currentCodexPick, DRAW_CANVAS_BACKGROUND_BY_THEME, clampDimension, PROMPT_DIRECTIVES, LEGACY_SIZE } from './constants';
import { usePainterOptions } from './use-painter-options';
import { galleryItemToImage } from './gallery-utils';
import { saveHref } from '../../lib/download';
import { swapOnToggle, type PendingSwap } from '../../lib/studio-name-swap';
import type { ViewMode, Backend, AspectRatioValue, DrawTool, GeneratedImage, StudioFolder, RefDrawer, StudioBackendStatus, StudioWindowWarning, UseStudioStateParams, DrawerKind, OneOffKind } from './types';
import { lookFilter, warmthTint, type EditLook } from './edit-look';

const BACKEND_KEYS: Backend[] = ['codex', 'openart'];

/**
 * A phone build can reach a backend that predates /api/studio/backends, and the
 * SPA fallback answers those with 200 + HTML. Validate the shape before trusting
 * it: anything unexpected leaves the list empty, which reads as "say nothing".
 */
/**
 * The window warning, validated the same way the backend list is: anything
 * unexpected reads as "nothing to say" so an older backend, or a shape change,
 * degrades to silence rather than to a wrong number on the user's screen.
 */
function parseWindowWarning(data: unknown): StudioWindowWarning | null {
  const raw = (data as { windowWarning?: unknown } | null)?.windowWarning;
  if (!raw || typeof raw !== 'object') return null;
  const w = raw as Record<string, unknown>;
  if (typeof w.remainingPercent !== 'number' || !Number.isFinite(w.remainingPercent)) return null;
  if (w.window !== 'primary' && w.window !== 'secondary') return null;
  return {
    backend: 'codex',
    remainingPercent: w.remainingPercent,
    usedPercent: typeof w.usedPercent === 'number' ? w.usedPercent : 100 - w.remainingPercent,
    window: w.window,
    windowMinutes: typeof w.windowMinutes === 'number' ? w.windowMinutes : null,
    resetsAt: typeof w.resetsAt === 'string' ? w.resetsAt : null,
    thresholdPercent: typeof w.thresholdPercent === 'number' ? w.thresholdPercent : 20,
    limitReached: w.limitReached === true,
  };
}

function parseBackendStatus(data: unknown): StudioBackendStatus[] {
  if (!data || typeof data !== 'object') return [];
  const list = (data as { backends?: unknown }).backends;
  if (!Array.isArray(list)) return [];
  const parsed: StudioBackendStatus[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') return [];
    const { key, label, ready, reason, fix } = entry as Record<string, unknown>;
    if (typeof key !== 'string' || !BACKEND_KEYS.includes(key as Backend)) return [];
    if (typeof ready !== 'boolean') return [];
    parsed.push({
      key: key as Backend,
      label: typeof label === 'string' ? label : key,
      ready,
      reason: typeof reason === 'string' ? reason : undefined,
      fix: typeof fix === 'string' ? fix : undefined,
    });
  }
  return parsed;
}

/** A painter's refusal in words you can read at a glance. */
export function plainFailure(error: string): string {
  if (/safety system|content policy|content safety/i.test(error)) return 'The painter\'s safety filter said no.';
  if (/rejected as invalid|openart_model_form_get/i.test(error)) return 'The painter would not take the request as sent.';
  if (/timed out/i.test(error)) return 'It took too long and was stopped.';
  if (/not enough|insufficient|credits/i.test(error)) return 'Not enough credits.';
  const cut = error.replace(/^OpenArt (generation failed|openart_generate_image):\s*/i, '').trim();
  return cut.length > 140 ? `${cut.slice(0, 140)}…` : (cut || 'No reason given.');
}

export function useStudioState({
  themeMode,
  codexModels,
  openartModels,
  promptStyles,
  sizePresets,
}: UseStudioStateParams) {
  const [drawers, setDrawers] = useState<RefDrawer[]>([]);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  // Which photos of each drawer to send. Kept on the phone; a drawer with none picked sends as it always has.
  const [refPicks, setRefPicksState] = useState<Record<string, string[]>>(() => {
    try { return JSON.parse(localStorage.getItem('aerie-studio-ref-picks') || '{}'); } catch { return {}; }
  });
  const setRefPicks = (slug: string, names: string[]) => setRefPicksState((prev) => {
    const next = { ...prev };
    if (names.length) next[slug] = names; else delete next[slug];
    try { localStorage.setItem('aerie-studio-ref-picks', JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  });
  const [backendStatus, setBackendStatus] = useState<StudioBackendStatus[]>([]);
  const [windowWarning, setWindowWarning] = useState<StudioWindowWarning | null>(null);

  // View mode
  const [viewMode, setViewMode] = useState<ViewMode>('generate');

  // Codex (GPT) model state — persist selection across sessions
  const [codexModel, setCodexModel] = useState(() => {
    // With nothing saved, start on the house's default image model, the same
    // one the backend uses when a request names none (DEFAULT_CODEX_IMAGE_MODEL).
    try { return currentCodexPick(localStorage.getItem('aerie-studio-codex-model') || 'gpt-6.1-terra'); } catch { return 'gpt-6.1-terra'; }
  });
  // OpenArt model state — holds the picker key (kling appears once per media)
  const [openartModel, setOpenartModel] = useState(() => {
    try { return localStorage.getItem('aerie-studio-openart-model') || openartModels[0].key; } catch { return openartModels[0].key; }
  });
  // Backend state persistence
  const [backend, setBackendState] = useState<Backend>(() => {
    // A saved painter this house does not have reads as Codex.
    try { const saved = localStorage.getItem('aerie-studio-backend') as Backend; return saved && BACKEND_KEYS.includes(saved) ? saved : 'codex'; } catch { return 'codex'; }
  });
  const setBackend = useCallback((b: Backend) => {
    setBackendState(b);
    try { localStorage.setItem('aerie-studio-backend', b); } catch {}
  }, []);

  // Generation state
  const [size, setSize] = useState<AspectRatioValue>('1:1');
  const [customWidth, setCustomWidth] = useState(1024);
  const [customHeight, setCustomHeight] = useState(1024);
  const [prompt, setPrompt] = useState('');
  const [selectedStyle, setSelectedStyle] = useState('');
  const [selectedDirective, setSelectedDirective] = useState('');
  const [generating, setGenerating] = useState(false);
  const [activeJobs, setActiveJobs] = useState<Array<{ id: string; status: string; prompt: string }>>([]);
  // Pictures that did not paint stay listed with their reason until somebody
  // clears them.
  const [failedJobs, setFailedJobs] = useState<Array<{ id: string; prompt: string; model: string; reason: string; at: number }>>([]);
  const clearFailed = useCallback((ids: string[]) => {
    try {
      const cleared = new Set<string>(JSON.parse(localStorage.getItem('aerie-studio-failed-cleared') || '[]'));
      for (const id of ids) cleared.add(id);
      localStorage.setItem('aerie-studio-failed-cleared', JSON.stringify([...cleared].slice(-200)));
    } catch { /* private mode */ }
    setFailedJobs((prev) => prev.filter((j) => !ids.includes(j.id)));
  }, []);
  const [enhancing, setEnhancing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Results state
  const [currentImage, setCurrentImage] = useState<GeneratedImage | null>(null);
  const [history, setHistory] = useState<GeneratedImage[]>([]);
  const [folders, setFolders] = useState<StudioFolder[]>([]);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [currentRefFilter, setCurrentRefFilter] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [historyLoaded, setHistoryLoaded] = useState(false);

  // Edit state
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [hue, setHue] = useState(0);
  const [saturation, setSaturation] = useState(100);
  const [grayscale, setGrayscale] = useState(0);
  const [sepia, setSepia] = useState(0);
  const [warmth, setWarmth] = useState(0);
  const [cropAspect, setCropAspect] = useState<number>(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<any>(null);

  // Draw state
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** A sketch the user has attached to the next generation, if any. The canvas has
   *  had nowhere to send its output since it was built; this is where it goes.
   *  Held as an opaque id — the server is the only thing that knows the path. */
  const [sketchRef, setSketchRef] = useState<{ id: string; preview: string } | null>(null);
  // Pictures for this generation only, each with what it is for. Kept as sketch ids, never in a drawer,
  // and let go once a generation with them has started.
  const [oneOffs, setOneOffs] = useState<Array<{ id: string; preview: string; kind: OneOffKind }>>([]);
  const [addingOneOff, setAddingOneOff] = useState(false);
  const [sketchBusy, setSketchBusy] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawColor, setDrawColor] = useState('#ffffff');
  const [brushSize, setBrushSize] = useState(5);
  const [drawTool, setDrawTool] = useState<DrawTool>('brush');
  const [drawHistory, setDrawHistory] = useState<string[]>([]);

  // UI state
  const [showSettings, setShowSettings] = useState(false);
  const [showStylePicker, setShowStylePicker] = useState(false);
  const [showDirectivePicker, setShowDirectivePicker] = useState(false);
  const [showFolders, setShowFolders] = useState(false);
  const [showSubjects, setShowSubjects] = useState(false);
  const [viewingImage, setViewingImage] = useState<GeneratedImage | null>(null);
  const [viewerZoom, setViewerZoom] = useState(1);
  const [viewerPan, setViewerPan] = useState({ x: 0, y: 0 });
  const [confirmDelete, setConfirmDelete] = useState<GeneratedImage | null>(null);
  const historyRef = useRef<HTMLDivElement>(null);

  // Refs management state
  const [uploadingFor, setUploadingFor] = useState<string | null>(null);
  const [newDrawerName, setNewDrawerName] = useState('');
  const [creatingDrawer, setCreatingDrawer] = useState(false);
  const refInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const painter = usePainterOptions({
    backend, openartKey: openartModel, setOpenartKey: setOpenartModel, typedOpenArt: openartModels,
    size, setSize, customWidth, customHeight,
    subjects: selectedSubjects, sketchIds: [...(sketchRef ? [sketchRef.id] : []), ...oneOffs.map((o) => o.id)], refPicks, history,
  });
  const currentOpenartModel = painter.currentOpenArt;

  const reloadRecent = useCallback(async () => {
    const response = await apiFetch('/api/studio/gallery?limit=30');
    if (!response.ok) throw new Error(`Gallery request failed (${response.status})`);
    const data = await response.json();
    const recent = Array.isArray(data.items) ? data.items.map(galleryItemToImage) : [];
    setHistory(recent.slice(0, 30));
    return recent;
  }, []);

  // Persist model selections to localStorage
  useEffect(() => { try { localStorage.setItem('aerie-studio-codex-model', codexModel); } catch {} }, [codexModel]);
  useEffect(() => { try { localStorage.setItem('aerie-studio-openart-model', openartModel); } catch {} }, [openartModel]);

  // Fetch reference drawers from backend
  useEffect(() => {
    const fetchDrawers = async () => {
      try {
        const r = await apiFetch('/api/studio/refs');
        if (r.ok) {
          const data = await r.json();
          if (data.drawers) setDrawers(data.drawers);
        }
      } catch { /* ignore */ }
    };

    fetchDrawers();
  }, []);

  // Which backends can actually run. Silent on failure by design.
  useEffect(() => {
    const fetchBackendStatus = async () => {
      try {
        const r = await apiFetch('/api/studio/backends');
        if (!r.ok) return;
        const payload = await r.json();
        setBackendStatus(parseBackendStatus(payload));
        setWindowWarning(parseWindowWarning(payload));
      } catch { /* ignore */ }
    };

    fetchBackendStatus();
  }, []);

  // Track job IDs we've already processed so we don't add duplicates to history
  const processedJobsRef = useRef<Set<string>>(new Set());

  // Poll for all active jobs. This handles both recovery on remount and
  // queueing multiple jobs — when a job completes, add it to history.
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    // A new array each tick re-rendered all of Studio, the hidden labs too, so
    // a list that hasn't changed keeps the one already in state.
    const same = <T,>(a: T, b: T) => JSON.stringify(a) === JSON.stringify(b);
    let nextDelay = 2000;
    const check = async () => {
      nextDelay = 2000;
      // Nothing to show while the page is hidden; look again when it's back.
      if (typeof document !== 'undefined' && document.hidden) {
        nextDelay = 4000;
        if (alive) timer = window.setTimeout(check, nextDelay);
        return;
      }
      try {
        const r = await apiFetch('/api/studio/jobs');
        if (!r.ok || !alive) return;
        const data = await r.json();
        const jobs = data.jobs || [];

        // Find active jobs to set generating state and display queue
        const active = jobs.filter((job: any) => job.status === 'pending' || job.status === 'running');
        setGenerating(active.length > 0);
        const nextActive = active.map((job: any) => ({ id: job.id, status: job.status, prompt: job.prompt || '' }));
        setActiveJobs((prev) => same(prev, nextActive) ? prev : nextActive);
        let cleared = new Set<string>();
        try { cleared = new Set(JSON.parse(localStorage.getItem('aerie-studio-failed-cleared') || '[]')); } catch { /* private mode */ }
        const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
        const nextFailed = (jobs
          .filter((job: any) => job.status === 'failed' && !cleared.has(job.id) && (job.completedAt || job.createdAt || 0) > dayAgo)
          .map((job: any) => ({
            id: job.id,
            prompt: job.sourcePrompt || job.prompt || '',
            model: String(job.model || job.backend || ''),
            reason: plainFailure(String(job.error || '')),
            at: job.completedAt || job.createdAt || 0,
          })));
        setFailedJobs((prev: typeof nextFailed) => same(prev, nextFailed) ? prev : nextFailed);

        // Find newly completed jobs and add to history. The jobs list is
        // newest-first, so the first collected image is the latest one.
        const completedNew: GeneratedImage[] = [];
        for (const job of jobs) {
          if (job.status === 'completed' && job.url && !processedJobsRef.current.has(job.id)) {
            processedJobsRef.current.add(job.id);
            const newImage: GeneratedImage = {
              id: job.filename || job.id,
              src: job.url,
              prompt: job.prompt || '',
              model: job.model || 'unknown',
              backend: job.backend || 'codex',
              width: Number(job.width) || 1024,
              height: Number(job.height) || 1024,
              timestamp: job.completedAt || Date.now(),
              sourcePrompt: job.sourcePrompt || undefined,
              styleId: job.styleId || undefined,
              references: job.referenceDrawers || [],
              referenceDrawers: job.referenceDrawers || [],
              cast: Array.isArray(job.cast) ? job.cast : undefined,
              castSource: job.castSource || undefined,
              aspectRatio: job.aspectRatio || undefined,
              mediaType: job.mediaType || 'image',
              spent: job.spent && typeof job.spent.amount === 'number' ? job.spent : undefined,
              settings: job.settings && typeof job.settings === 'object' ? job.settings : undefined,
            };
            setHistory(prev => {
              // Don't add if already in history (by id/filename)
              if (prev.some(img => img.id === newImage.id)) return prev;
              return [newImage, ...prev].slice(0, 30);
            });
            completedNew.push(newImage);
          }
        }
        // Preview lands on the newest finished image — on remount the sweep
        // recovers several at once and the oldest must not win the last write.
        if (completedNew.length > 0) setCurrentImage(completedNew[0]);

        // Quicker while a job runs, slower when idle to catch new ones.
        nextDelay = active.length > 0 ? 500 : 2000;
      } catch { /* the global tray will retry too */ } finally {
        // Always look again: a single failed fetch used to end the poll for good.
        if (alive) timer = window.setTimeout(check, nextDelay);
      }
    };
    void check();
    return () => { alive = false; if (timer) window.clearTimeout(timer); };
  }, []);

  // Load history from server gallery + folders
  useEffect(() => {
    const loadServerData = async () => {
      let serverLoaded = false;
      try {
        // Load gallery from server (persistent across devices)
        await reloadRecent();
        serverLoaded = true;
        // The server gallery is the source of truth. Keep only a small recent
        // rail on-device; the full archive is cursor-paged by Gallery.
        try { localStorage.removeItem('aerie-studio-history'); } catch {}

        // Load folders from server
        const foldersRes = await apiFetch('/api/studio/folders');
        if (foldersRes.ok) {
          const data = await foldersRes.json();
          if (data.folders && Array.isArray(data.folders)) {
            setFolders(data.folders);
          }
        }
      } catch (e) {
        console.error('Failed to load studio data from server:', e);
      }

      // Only fall back to localStorage if server didn't load
      if (!serverLoaded) {
        try {
          const saved = localStorage.getItem('aerie-studio-history');
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed)) setHistory(parsed.slice(0, 30));
          }
        } catch {}
      }
      setHistoryLoaded(true);
    };
    loadServerData();
  }, [reloadRecent]);

  // Folders are now synced to server, no localStorage save needed for them

  // Initialize drawing canvas
  useEffect(() => {
    if (viewMode === 'draw') {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = DRAW_CANVAS_BACKGROUND_BY_THEME[themeMode];
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      setDrawHistory([canvas.toDataURL()]);
    }
  }, [viewMode, themeMode]);

  // Swapping one person's chip for another's swaps the name in the words too,
  // so a carried-over prompt does not keep asking for the old face
  // (lib/studio-name-swap.ts).
  const pendingSwapRef = useRef<PendingSwap>({});
  const toggleSubject = (slug: string) => {
    const picked = !selectedSubjects.includes(slug);
    const label = drawers.find((d) => d.slug === slug)?.label || slug;
    const swapped = swapOnToggle(prompt, pendingSwapRef.current, label, picked);
    pendingSwapRef.current = swapped.pending;
    if (swapped.prompt !== prompt) setPrompt(swapped.prompt);
    setSelectedSubjects(prev =>
      prev.includes(slug) ? prev.filter(s => s !== slug) : [...prev, slug]
    );
  };

  // Refs management functions
  const loadDrawers = async () => {
    try {
      const r = await apiFetch('/api/studio/refs');
      if (r.ok) {
        const data = await r.json();
        if (data.drawers) {
          setDrawers(data.drawers);
          const live = new Set<string>(data.drawers.map((drawer: RefDrawer) => drawer.slug));
          setSelectedSubjects((current) => current.filter((slug) => live.has(slug)));
        }
      } else {
        const data = await r.json().catch(() => ({}));
        setError(data.error || 'References could not be refreshed');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'References could not be refreshed');
    }
  };

  const uploadRefImage = async (slug: string, file: File) => {
    const maxBytes = 25 * 1024 * 1024;
    if (file.size > maxBytes) {
      setError(`${file.name} is larger than the 25 MB reference limit.`);
      return;
    }
    // Android document providers frequently omit or generalize MIME. The
    // backend validates the actual byte signature and returns a clear 415.
    setUploadingFor(slug);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const r = await apiFetch(`/api/studio/refs/${encodeURIComponent(slug)}`, {
        method: 'POST',
        body: formData,
      });
      if (r.ok) {
        await loadDrawers();
      } else {
        const data = await r.json().catch(() => ({}));
        setError(data.error || 'Upload failed');
      }
    } catch (err: any) {
      setError(err.message || 'Upload failed');
    } finally {
      setUploadingFor(null);
    }
  };

  const deleteRefImage = async (slug: string, filename: string) => {
    setError(null);
    try {
      const r = await apiFetch(`/api/studio/refs/${encodeURIComponent(slug)}/${encodeURIComponent(filename)}`, {
        method: 'DELETE',
      });
      if (r.ok) {
        const data = await r.json().catch(() => ({ success: true }));
        if (data.success === false) throw new Error(data.error || 'Reference was not found');
        await loadDrawers();
      } else {
        const data = await r.json().catch(() => ({}));
        throw new Error(data.error || `Delete failed (${r.status})`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Reference could not be deleted');
    }
  };

  const createDrawer = async () => {
    if (!newDrawerName.trim() || creatingDrawer) return;
    setCreatingDrawer(true);
    try {
      const r = await apiFetch('/api/studio/drawers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: newDrawerName.trim() }),
      });
      if (r.ok) {
        setNewDrawerName('');
        await loadDrawers();
      } else {
        const data = await r.json();
        setError(data.error || 'Could not create drawer');
      }
    } catch (err: any) {
      setError(err.message || 'Could not create drawer');
    } finally {
      setCreatingDrawer(false);
    }
  };

  // What a drawer is for. An older house answers its page instead of JSON, which means the
  // backend has not been restarted onto kinds yet; say that plainly rather than a status code.
  const setDrawerKind = async (slug: string, kind: DrawerKind) => {
    try {
      const r = await apiFetch(`/api/studio/drawers/${slug}/kind`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind }),
      });
      const isJson = (r.headers.get('content-type') || '').includes('json');
      if (r.ok && isJson) { await loadDrawers(); return; }
      if (!isJson || r.status === 404) { setError('Drawer kinds start working after the house restarts.'); return; }
      const data = await r.json().catch(() => ({}));
      setError(data.error || `Could not set the kind (${r.status})`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not set the kind');
    }
  };

  const deleteDrawer = async (slug: string) => {
    try {
      const r = await apiFetch(`/api/studio/drawers/${slug}`, {
        method: 'DELETE',
      });
      if (r.ok) {
        setSelectedSubjects((current) => current.filter((subject) => subject !== slug));
        await loadDrawers();
      } else {
        const data = await r.json().catch(() => ({}));
        setError(data.error || 'Drawer could not be deleted');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Drawer could not be deleted');
    }
  };

  const handleRefFileChange = async (slug: string, e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      await uploadRefImage(slug, file);
    }
    e.target.value = '';
  };

  // With an Inspo picture in, the words are optional: the house says what an Inspo picture is for, so an empty box asks for the recreation.
  // Plain and specific on purpose: a first run with vaguer words came back as a stranger at a gray wall.
  const inspoAt = oneOffs.findIndex((o) => o.kind === 'inspo');
  const castNames = selectedSubjects.map((slug) => drawers.find((d) => d.slug === slug)?.label ?? slug);
  const castWords = castNames.length > 1 ? `${castNames.slice(0, -1).join(', ')} and ${castNames[castNames.length - 1]}` : castNames[0];
  // An Edit picture keeps everything and changes only what you type, so it needs your words.
  const editAt = oneOffs.findIndex((o) => o.kind === 'edit');
  const effectivePrompt = editAt >= 0
    ? (prompt.trim() ? `Edit Picture ${editAt + 1}. Keep everything in it exactly as it is, and change only this: ${prompt.trim()}` : '')
    : prompt.trim()
    || (inspoAt >= 0
      ? (castWords
        ? `Use Picture ${inspoAt + 1} for the scene only: its pose, angle, crop, lighting, setting and mood. The person in it is ${castWords}, with ${castNames.length > 1 ? 'their own faces' : 'the face'}, eyes and coloring from ${castNames.length > 1 ? 'their own references' : 'their own reference'}, not the face from Picture ${inspoAt + 1}.`
        : `Use Picture ${inspoAt + 1} for the scene only: its pose, angle, crop, lighting, setting and mood.`)
      : '');
  const canGenerate = effectivePrompt.length > 0;

  const buildFullPrompt = () => {
    let fullPrompt = effectivePrompt;
    if (selectedStyle) {
      const style = promptStyles.find(s => s.name === selectedStyle);
      if (style && style.style) {
        fullPrompt = `${fullPrompt}, ${style.style}`;
      }
    }
    // A directive goes in FRONT of everything. It is an instruction about how
    // to treat the input rather than a description of the output, so appending
    // it after the style would bury it behind the picture's own adjectives.
    // It composes with a style rather than replacing one.
    if (selectedDirective) {
      const found = PROMPT_DIRECTIVES.find(d => d.name === selectedDirective);
      if (found?.directive) fullPrompt = `${found.directive}\n\n${fullPrompt}`;
    }
    return fullPrompt;
  };

  const getImageDimensions = (): { width: number; height: number } => {
    // Clamped here as well as in the field: the field holds what the user typed
    // until it loses focus, so an in-progress number must never leave the phone.
    if (size === 'custom') return { width: clampDimension(customWidth), height: clampDimension(customHeight) };
    const preset = sizePresets.find(p => p.value === size);
    if (preset?.dims) {
      const [w, h] = preset.dims.split('×').map(Number);
      return { width: w, height: h };
    }
    // Fallbacks for legacy values
    if (size === 'portrait') return { width: 1024, height: 1536 };
    if (size === 'landscape') return { width: 1536, height: 1024 };
    return { width: 1024, height: 1024 };
  };

  const handleEnhance = async () => {
    if (!prompt.trim() || enhancing) return;
    setEnhancing(true);
    setError(null);

    try {
      // If using Codex backend, pass the model so we use that for enhancement
      const body: Record<string, string> = { prompt: prompt.trim() };
      // Their picked style goes along so the wand writes the scene in it (theirs,
      // Nov 6 2026); it is still added again when they paint, as before.
      const pickedStyle = selectedStyle ? promptStyles.find(s => s.name === selectedStyle)?.style : '';
      if (pickedStyle) body.style = pickedStyle;
      if (backend === 'codex' && codexModel) {
        body.backend = 'codex';
        body.codexModel = codexModel;
      }

      const res = await apiFetch('/api/studio/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      const { enhanced } = await res.json();
      if (enhanced) setPrompt(enhanced);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Enhancement failed');
    } finally {
      setEnhancing(false);
    }
  };

  // A double tap is one tap. Queueing another is still a tap away, a second later.
  const lastGenerateTap = useRef(0);
  const handleGenerate = async () => {
    if (!canGenerate) return;
    const now = Date.now();
    if (now - lastGenerateTap.current < 1000) return;
    lastGenerateTap.current = now;
    setError(null);

    try {
      // Every backend runs through our async job pipeline. Submit and return
      // immediately — the polling effect will pick up completion.
      const startRes = await apiFetch('/api/studio/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: buildFullPrompt(),
          sourcePrompt: prompt.trim() || effectivePrompt,
          styleId: selectedStyle || undefined,
          subjects: selectedSubjects.length > 0 ? selectedSubjects : undefined,
          size,
          backend,
          ...(backend === 'codex' ? { codexModel } : {}),
          ...(backend === 'openart' && currentOpenartModel
            ? { openartModel: currentOpenartModel.id, openartMedia: currentOpenartModel.media, openartSettings: painter.picked }
            : {}),
          ...(size === 'custom' ? { customWidth: clampDimension(customWidth), customHeight: clampDimension(customHeight) } : {}),
          ...(sketchRef || oneOffs.length ? { sketchIds: [...(sketchRef ? [sketchRef.id] : []), ...oneOffs.map((o) => o.id)] } : {}),
          ...(oneOffs.length ? { sketchKinds: Object.fromEntries(oneOffs.map((o) => [o.id, o.kind])) } : {}),
          ...(selectedSubjects.some((s) => refPicks[s]?.length) ? { refPicks: Object.fromEntries(selectedSubjects.filter((s) => refPicks[s]?.length).map((s) => [s, refPicks[s]])) } : {}),
        }),
      });

      if (!startRes.ok) {
        const data = await startRes.json();
        throw new Error(data.error || `HTTP ${startRes.status}`);
      }

      const { jobId } = await startRes.json();
      if (!jobId) throw new Error('No job ID returned');

      // Job submitted — the polling effect will handle completion. One-off pictures stay until you take them off
      //.
      setGenerating(true);
      return;
    } catch (err: any) {
      setError(err.message || 'Failed to generate');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownload = (img: GeneratedImage) => {
    const a = document.createElement('a');
    // Ask for the file, not the view — the native shell only saves what the
    // server marks as an attachment (it ignores the download attribute).
    a.href = saveHref(img.src);
    // Get backend type from model name for the prefix
    let backendPrefix = 'studio';
    const modelLower = img.model.toLowerCase();
    if (modelLower.includes('gemini')) backendPrefix = 'gemini';
    else if (modelLower.includes('codex')) backendPrefix = 'codex';
    else if (modelLower.includes('nano')) backendPrefix = 'nano';
    // Sequential counter per backend, stored in localStorage
    const counterKey = `aerie-studio-dl-counter-${backendPrefix}`;
    let counter = 1;
    try {
      const stored = localStorage.getItem(counterKey);
      if (stored) counter = parseInt(stored, 10) + 1;
      localStorage.setItem(counterKey, String(counter));
    } catch {}
    // Clean filename: backend-NNNN.png (no prompt, no double extension)
    const ext = img.mediaType === 'video' ? '.mp4' : '.png';
    a.download = `${backendPrefix}-${String(counter).padStart(4, '0')}${ext}`;
    a.click();
  };

  // Tapping through the pictures only shows them. Reuse setup is the one that loads a picture's
  // painter, model, shape and people into the pickers.
  const selectFromHistory = (img: GeneratedImage) => setCurrentImage(img);

  const reuseSetupFrom = (img: GeneratedImage) => {
    setCurrentImage(img);
    // Load the image's settings into the pickers
    if (img.aspectRatio) {
      const validSizes: AspectRatioValue[] = ['1:1', '16:9', '9:16', '21:9', '9:21', '2:3', '3:2', '4:5', '5:4', '3:4', '4:3', 'custom'];
      const shape = LEGACY_SIZE[img.aspectRatio] ?? img.aspectRatio;
      if (validSizes.includes(shape as AspectRatioValue)) {
        setSize(shape as AspectRatioValue);
        if (img.aspectRatio === 'custom') {
          if (Number.isFinite(img.width) && img.width > 0) setCustomWidth(img.width);
          if (Number.isFinite(img.height) && img.height > 0) setCustomHeight(img.height);
        }
      }
    }
    // A picture from a painter this house does not have remixes on whatever
    // painter is picked now.
    if (img.backend && BACKEND_KEYS.includes(img.backend as Backend)) {
      setBackend(img.backend as Backend);
    }
    if (img.model) {
      // Set the appropriate model based on backend
      if (img.backend === 'codex') setCodexModel(img.model);
      else if (img.backend === 'openart') {
        // Meta stores the OpenArt model id; the picker keys on media + id
        setOpenartModel(`${img.mediaType === 'video' ? 'video' : 'image'}:${img.model}`);
      }
    }
    const replayDrawers = img.referenceDrawers ?? img.references ?? [];
    const liveDrawers = new Set(drawers.map((drawer) => drawer.slug));
    // A retired scratch drawer (`<person>-temp`) replays onto that person's
    // real drawer, so old images still restore their cast.
    const mergedDrawer = (slug: string) => {
      if (liveDrawers.has(slug)) return slug;
      const base = slug.replace(/-temp$/, '');
      return base !== slug && liveDrawers.has(base) ? base : slug;
    };
    setSelectedSubjects(Array.from(new Set(replayDrawers
      .map(mergedDrawer)
      .filter((slug) => liveDrawers.has(slug)))));
  };

  const clearHistory = () => {
    setHistory([]);
    setCurrentImage(null);
    try { localStorage.removeItem('aerie-studio-history'); } catch {}
  };

  const deleteFromHistory = async (id: string) => {
    // Remove from local state immediately
    setHistory(prev => prev.filter(img => img.id !== id));
    if (currentImage?.id === id) setCurrentImage(null);
    // Delete from server (id is the filename)
    try {
      await apiFetch(`/api/studio/gallery/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch (e) {
      console.error('Failed to delete from server:', e);
    }
  };

  // Edit functions
  const onCropComplete = useCallback((_croppedArea: any, cropPixels: any) => {
    setCroppedAreaPixels(cropPixels);
  }, []);

  const applyEdits = async () => {
    if (!currentImage || !croppedAreaPixels) return;

    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = currentImage.src;

    // A picture that won't load says so, instead of leaving Apply hanging.
    try {
      await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('The picture would not load')); });
    } catch (err: any) {
      setError(err.message);
      return;
    }

    // react-easy-crop measures its crop box against the picture already turned,
    // so turn the whole picture onto its own bounding box first and cut the box
    // out of that; rotating the cut itself turned it about the wrong centre.
    const rad = (rotation * Math.PI) / 180;
    const w = image.naturalWidth;
    const h = image.naturalHeight;
    const turnedW = Math.round(Math.abs(Math.cos(rad)) * w + Math.abs(Math.sin(rad)) * h);
    const turnedH = Math.round(Math.abs(Math.sin(rad)) * w + Math.abs(Math.cos(rad)) * h);
    const turned = document.createElement('canvas');
    turned.width = turnedW;
    turned.height = turnedH;
    const tctx = turned.getContext('2d');
    if (!tctx) return;
    tctx.translate(turnedW / 2, turnedH / 2);
    tctx.rotate(rad);
    tctx.drawImage(image, -w / 2, -h / 2);

    const canvas = document.createElement('canvas');
    canvas.width = croppedAreaPixels.width;
    canvas.height = croppedAreaPixels.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const look = { brightness, contrast, hue, saturation, grayscale, sepia, warmth };
    ctx.filter = lookFilter(look);
    ctx.drawImage(
      turned,
      croppedAreaPixels.x,
      croppedAreaPixels.y,
      croppedAreaPixels.width,
      croppedAreaPixels.height,
      0,
      0,
      canvas.width,
      canvas.height
    );
    const tint = warmthTint(warmth);
    if (tint) {
      ctx.filter = 'none';
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = tint.alpha;
      ctx.fillStyle = tint.color;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // Keep the edit in the house, not only in this phone's memory. The gallery takes it as a
    // picture of its own; a house that predates that door gets it as a file instead, which saves the same way.
    let dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > 7_500_000) dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    let newSrc = dataUrl;
    const fromMatch = /\/api\/studio\/gallery\/([^?#]+)/.exec(currentImage.src);
    try {
      const res = await apiFetch('/api/studio/gallery/edited', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl, from: fromMatch ? decodeURIComponent(fromMatch[1]) : undefined }),
      });
      const body = res.ok ? await res.json().catch(() => null) : null;
      if (body && typeof body.url === 'string' && body.url.startsWith('/api/studio/gallery/')) {
        newSrc = body.url;
      } else {
        const blob = await (await fetch(dataUrl)).blob();
        const form = new FormData();
        form.append('file', blob, `edit-${Date.now()}.${blob.type === 'image/jpeg' ? 'jpg' : 'png'}`);
        const up = await apiFetch('/api/files', { method: 'POST', body: form });
        const meta = up.ok ? await up.json().catch(() => null) : null;
        if (meta?.fileId) newSrc = `/api/files/${meta.fileId}`;
        else setError("The edit is on screen but didn't save to the house, so it can't be downloaded yet.");
      }
    } catch {
      setError("The edit is on screen but didn't save to the house, so it can't be downloaded yet.");
    }
    const newImage: GeneratedImage = {
      ...currentImage,
      id: Date.now().toString(),
      src: newSrc,
      timestamp: Date.now(),
    };
    setCurrentImage(newImage);
    setHistory(prev => [newImage, ...prev].slice(0, 30));
    setViewMode('generate');
    resetEditState();
  };

  const applyLook = (l: EditLook) => {
    setBrightness(l.brightness); setContrast(l.contrast); setHue(l.hue);
    setSaturation(l.saturation); setGrayscale(l.grayscale); setSepia(l.sepia); setWarmth(l.warmth);
  };

  const resetEditState = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
    setBrightness(100);
    setContrast(100);
    setHue(0);
    setSaturation(100);
    setGrayscale(0);
    setSepia(0);
    setWarmth(0);
    setCropAspect(1);
  };

  // Draw functions
  const startDrawing = (e: MouseEvent | TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (('touches' in e) ? e.touches[0].clientX - rect.left : (e as MouseEvent).clientX - rect.left) * scaleX;
    const y = (('touches' in e) ? e.touches[0].clientY - rect.top : (e as MouseEvent).clientY - rect.top) * scaleY;

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.strokeStyle = drawTool === 'eraser' ? DRAW_CANVAS_BACKGROUND_BY_THEME[themeMode] : drawColor;
    ctx.lineWidth = brushSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    setIsDrawing(true);
  };

  const draw = (e: MouseEvent | TouchEvent) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (('touches' in e) ? e.touches[0].clientX - rect.left : (e as MouseEvent).clientX - rect.left) * scaleX;
    const y = (('touches' in e) ? e.touches[0].clientY - rect.top : (e as MouseEvent).clientY - rect.top) * scaleY;

    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    const canvas = canvasRef.current;
    if (canvas) {
      setDrawHistory(prev => [...prev, canvas.toDataURL()].slice(-20));
    }
  };

  const undoDraw = () => {
    if (drawHistory.length <= 1) return;
    const newHistory = drawHistory.slice(0, -1);
    setDrawHistory(newHistory);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = new Image();
    img.src = newHistory[newHistory.length - 1];
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
    };
  };

  /** Add a picture for the next generation only: scaled down on the phone, kept as a sketch id, with a kind. */
  const addOneOff = async (file: File) => {
    if (addingOneOff || oneOffs.length >= 3) return;
    setAddingOneOff(true);
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; });
      const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const dataUrl = c.toDataURL('image/jpeg', 0.9);
      const res = await apiFetch('/api/studio/sketch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dataUrl }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data?.id !== 'string') throw new Error(data?.error || `The picture didn't go through (${res.status})`);
      setOneOffs((list) => [...list, { id: data.id, preview: dataUrl, kind: 'inspo' }]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The picture could not be added');
    } finally {
      setAddingOneOff(false);
    }
  };
  const setOneOffKind = (id: string, kind: OneOffKind) => setOneOffs((list) => list.map((o) => (o.id === id ? { ...o, kind } : o)));
  const removeOneOff = (id: string) => setOneOffs((list) => list.filter((o) => o.id !== id));

  /** Hand what's on the canvas to the generator as a reference for the next
   *  picture. Uploads it and keeps only the id; the preview is local. */
  const attachSketchAsReference = async () => {
    const canvas = canvasRef.current;
    if (!canvas || sketchBusy) return;
    const dataUrl = canvas.toDataURL('image/png');
    setSketchBusy(true);
    try {
      const res = await apiFetch('/api/studio/sketch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (typeof data?.id === 'string') {
        setSketchRef({ id: data.id, preview: dataUrl });
        // Attaching a sketch and then not telling the model it IS a sketch is
        // the mistake this exists to prevent. Only fills an empty choice — a
        // directive the user picked is never overwritten.
        setSelectedDirective(prev => (prev ? prev : 'Sketch'));
        setViewMode('generate');
      }
    } catch (e) {
      console.error('Failed to attach sketch:', e);
    } finally {
      setSketchBusy(false);
    }
  };

  const clearSketchRef = () => setSketchRef(null);

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = DRAW_CANVAS_BACKGROUND_BY_THEME[themeMode];
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setDrawHistory([canvas.toDataURL()]);
  };

  // Folder functions (synced to server)
  const createFolder = async () => {
    if (!newFolderName.trim()) return;
    try {
      const res = await apiFetch('/api/studio/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newFolderName.trim() }),
      });
      if (res.ok) {
        const data = await res.json();
        setFolders(prev => [...prev, data.folder]);
      }
    } catch (e) {
      console.error('Failed to create folder:', e);
    }
    setNewFolderName('');
  };

  const deleteFolder = async (id: string) => {
    try {
      await apiFetch(`/api/studio/folders/${id}`, { method: 'DELETE' });
    } catch (e) {
      console.error('Failed to delete folder:', e);
    }
    setFolders(prev => prev.filter(f => f.id !== id));
    setHistory(prev => prev.map(img => img.folderId === id ? { ...img, folderId: undefined } : img));
    if (currentFolderId === id) setCurrentFolderId(null);
  };

  const moveToFolder = async (imageId: string, folderId: string | null) => {
    const img = history.find(h => h.id === imageId);
    if (!img) return;
    try {
      await apiFetch(`/api/studio/gallery/${encodeURIComponent(img.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId }),
      });
      setHistory(prev => prev.map(h => h.id === imageId ? { ...h, folderId: folderId || undefined } : h));
    } catch (e) {
      console.error('Failed to move to folder:', e);
    }
  };

  const filteredHistory = history.filter(img => {
    // Folder filter is optional; the default recent rail spans every folder.
    const folderMatch = currentFolderId ? img.folderId === currentFolderId : true;
    // Ref filter: if a ref is selected, only show images that used that reference
    const refMatch = currentRefFilter
      ? img.references?.includes(currentRefFilter)
      : true;
    return folderMatch && refMatch;
  });

  return {
    backend, setBackend,
    backendStatus,
    windowWarning,
    drawers, setDrawers,
    selectedSubjects, setSelectedSubjects,
    refPicks, setRefPicks,
    viewMode, setViewMode,
    codexModel, setCodexModel,
    openartModel, setOpenartModel,
    size, setSize,
    painter,
    customWidth, setCustomWidth,
    customHeight, setCustomHeight,
    prompt, setPrompt,
    selectedStyle, setSelectedStyle,
    generating, setGenerating,
    activeJobs,
    failedJobs,
    clearFailed,
    enhancing, setEnhancing,
    error, setError,
    currentImage, setCurrentImage,
    history, setHistory,
    folders, setFolders,
    currentFolderId, setCurrentFolderId,
    currentRefFilter, setCurrentRefFilter,
    newFolderName, setNewFolderName,
    historyLoaded, setHistoryLoaded,
    crop, setCrop,
    zoom, setZoom,
    rotation, setRotation,
    brightness, setBrightness,
    contrast, setContrast,
    hue, setHue,
    saturation, setSaturation,
    grayscale, setGrayscale,
    sepia, setSepia,
    warmth, setWarmth,
    applyLook,
    cropAspect, setCropAspect,
    croppedAreaPixels, setCroppedAreaPixels,
    canvasRef,
    selectedDirective,
    setSelectedDirective,
    showDirectivePicker,
    setShowDirectivePicker,
    sketchRef,
    sketchBusy,
    oneOffs,
    canGenerate,
    addingOneOff,
    addOneOff,
    setOneOffKind,
    removeOneOff,
    attachSketchAsReference,
    clearSketchRef,
    isDrawing, setIsDrawing,
    drawColor, setDrawColor,
    brushSize, setBrushSize,
    drawTool, setDrawTool,
    drawHistory, setDrawHistory,
    showSettings, setShowSettings,
    showStylePicker, setShowStylePicker,
    showFolders, setShowFolders,
    showSubjects, setShowSubjects,
    viewingImage, setViewingImage,
    viewerZoom, setViewerZoom,
    viewerPan, setViewerPan,
    confirmDelete, setConfirmDelete,
    historyRef,
    uploadingFor, setUploadingFor,
    newDrawerName, setNewDrawerName,
    creatingDrawer, setCreatingDrawer,
    refInputRefs,
    toggleSubject,
    loadDrawers,
    uploadRefImage,
    deleteRefImage,
    createDrawer,
    deleteDrawer,
    setDrawerKind,
    handleRefFileChange,
    buildFullPrompt,
    getImageDimensions,
    handleGenerate,
    handleEnhance,
    handleDownload,
    selectFromHistory,
    reuseSetupFrom,
    clearHistory,
    deleteFromHistory,
    onCropComplete,
    applyEdits,
    resetEditState,
    startDrawing,
    draw,
    stopDrawing,
    undoDraw,
    clearCanvas,
    createFolder,
    deleteFolder,
    moveToFolder,
    filteredHistory,
    reloadRecent,
  };
}
