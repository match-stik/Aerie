// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useCallback, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ChevronLeft, Download, Info, PenTool,
  Trash2, Users, X,
} from 'lucide-react';
import { askConfirm } from '../lib/ask-confirm';
import { cn } from '../lib/utils';
import { apiFetch } from '../aerie';
import { useBackHandler } from '../lib/use-back-handler';
import { SegmentedControl } from '../ui';
import { GifApp } from './GifApp';
import { CutoutApp } from './CutoutApp';
import {
  ACCENT_TEXT_COLOR_BY_THEME,
  CODEX_MODELS,
  OPENART_MODELS,
  DrawingCanvas,
  EditPanel,
  GenerationControls,
  GenerationResults,
  PROMPT_STYLES,
  RefsPanel,
  SIZE_PRESETS,
  useStudioState,
  type StudioAppProps,
  type GeneratedImage,
  type StudioSection,
} from './studio';
import { RecentGalleryRail } from './studio/RecentGalleryRail';
import { StudioGalleryView } from './studio/StudioGalleryView';
import { VideoToolsSheet } from './studio/VideoToolsSheet';
import { ZoomableImage } from './ZoomableImage';
import { FlipArrows, useFlip } from './studio/ViewerFlip';

export function StudioApp({ onClose, themeConfig, themeMode }: StudioAppProps) {
  const colors = themeConfig[themeMode];
  const [section, setSection] = useState<StudioSection>('create');
  // The file OpenArt's video tools are open on, if any.
  const [toolsFor, setToolsFor] = useState<GeneratedImage | null>(null);
  // The Stop sits on the queue row that is painting, theirs.
  const [stopping, setStopping] = useState<Set<string>>(() => new Set());
  const stopJob = useCallback(async (id: string) => {
    setStopping((prev) => new Set(prev).add(id));
    try {
      const res = await apiFetch(`/api/studio/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
      const body = await res.json().catch(() => null);
      if (body?.reason === 'painter-cannot-stop') {
        setStopping((prev) => { const n = new Set(prev); n.delete(id); return n; });
        setUnstoppable((prev) => new Set(prev).add(id));
      }
    } catch { /* the next poll shows the truth */ }
  }, []);
  // Jobs already in OpenArt's hands: they finish and charge either way, so the row says so instead of Stop.
  const [unstoppable, setUnstoppable] = useState<Set<string>>(() => new Set());

  const {
    backend, setBackend, backendStatus, windowWarning,
    drawers, selectedSubjects, refPicks, setRefPicks,
    viewMode, setViewMode,
    codexModel, setCodexModel,
    openartModel, setOpenartModel,
    size, setSize,
    painter,
    setGenerating,
    customWidth, setCustomWidth,
    customHeight, setCustomHeight,
    prompt, setPrompt,
    selectedStyle, setSelectedStyle,
    selectedDirective, setSelectedDirective,
    showDirectivePicker, setShowDirectivePicker,
    generating,
    activeJobs,
    failedJobs,
    clearFailed,
    enhancing,
    error,
    currentImage, setCurrentImage,
    history, deleteFromHistory,
    folders, setFolders,
    crop, setCrop,
    zoom, setZoom,
    rotation, setRotation,
    brightness, setBrightness,
    contrast, setContrast,
    hue, setHue,
    cropAspect, setCropAspect,
    canvasRef,
    drawColor, setDrawColor,
    brushSize, setBrushSize,
    drawTool, setDrawTool,
    drawHistory,
    showSettings, setShowSettings,
    showStylePicker, setShowStylePicker,
    showSubjects, setShowSubjects,
    viewingImage, setViewingImage,
    uploadingFor,
    newDrawerName, setNewDrawerName,
    creatingDrawer,
    refInputRefs,
    toggleSubject,
    loadDrawers,
    deleteRefImage,
    createDrawer,
    deleteDrawer,
    setDrawerKind,
    handleRefFileChange,
    handleGenerate,
    handleEnhance,
    handleDownload,
    selectFromHistory,
    reuseSetupFrom,
    onCropComplete,
    applyEdits,
    resetEditState,
    startDrawing,
    draw,
    stopDrawing,
    undoDraw,
    clearCanvas,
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
    reloadRecent,
  } = useStudioState({
    themeMode,
    codexModels: CODEX_MODELS,
    openartModels: OPENART_MODELS,
    promptStyles: PROMPT_STYLES,
    sizePresets: SIZE_PRESETS,
  });

  // Edit, Sketch and References step back to the generator, as the header arrow
  // does; the picture viewer and the backends sheet close first when open.
  useBackHandler(viewMode !== 'generate', () => setViewMode('generate'));
  useBackHandler(viewMode === 'generate' && section === 'create' && viewingImage !== null, () => setViewingImage(null));
  // Previous and next through the Recent tray while a picture is open big.
  const flip = useFlip<GeneratedImage>(history, viewMode === 'generate' && section === 'create' ? viewingImage : null, setViewingImage);
  useBackHandler(showSettings, () => setShowSettings(false));

  const focusPrompt = () => {
    window.setTimeout(() => document.getElementById('aerie-studio-prompt')?.focus(), 80);
  };

  const usePrompt = useCallback((image: GeneratedImage, includeSetup: boolean) => {
    if (includeSetup) reuseSetupFrom(image);
    setPrompt(image.sourcePrompt ?? image.prompt ?? '');
    // New assets retain the selected style separately. Legacy assets contain
    // only the already-expanded prompt, so clearing style prevents duplication.
    setSelectedStyle(image.sourcePrompt ? (image.styleId ?? '') : '');
    setViewMode('generate');
    setSection('create');
    focusPrompt();
  }, [reuseSetupFrom, setPrompt, setSelectedStyle, setViewMode]);

  const changeSection = (next: StudioSection) => {
    setViewMode('generate');
    setSection(next);
  };

  const sectionTabs = (
    <div className={cn('mb-4 rounded-2xl border p-2 backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
      <SegmentedControl
        options={[
          { value: 'create', label: 'Create' },
          { value: 'gif', label: 'GIF Lab' },
          { value: 'cutout', label: 'Cutout' },
          { value: 'gallery', label: 'Gallery' },
        ]}
        value={section}
        onChange={changeSection}
        colors={colors}
        className="justify-center"
      />
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      className={cn("absolute inset-0 flex flex-col z-20")}
    >
      {/* Header */}
      <header
        className={cn("aerie-shell-header flex items-center gap-3 px-4 pb-3", colors.pageBg)}
        style={{ paddingTop: 'calc(var(--sat) + 0.75rem)', borderBottom: 'none' }}
      >
        <button
          onClick={viewMode === 'generate' ? onClose : () => setViewMode('generate')}
          className={cn("p-1.5 rounded-full transition-colors", colors.textMuted, "hover:bg-black/10 dark:hover:bg-white/10")}
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="flex-1">
          <h1 className={cn("text-lg font-semibold", colors.textMain)}>
            {viewMode === 'edit' ? 'Edit Image' : viewMode === 'draw' ? 'Sketch' : viewMode === 'refs' ? 'References' : 'Studio'}
          </h1>
        </div>
        {viewMode === 'generate' && section === 'create' && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => { setViewMode('refs'); loadDrawers(); }}
              className={cn("p-2 rounded-full transition-colors", colors.textMuted, "hover:bg-black/10 dark:hover:bg-white/10")}
              title="References"
            >
              <Users className="w-5 h-5" />
            </button>
            <button
              onClick={() => setViewMode('draw')}
              className={cn("p-2 rounded-full transition-colors", colors.textMuted, "hover:bg-black/10 dark:hover:bg-white/10")}
              title="Sketch"
            >
              <PenTool className="w-5 h-5" />
            </button>
            <button
              onClick={() => setShowSettings(true)}
              className={cn("p-2 rounded-full transition-colors", colors.textMuted, "hover:bg-black/10 dark:hover:bg-white/10")}
              title="About the backends"
            >
              {/* Info, not a gear: the panel behind this explains what each backend
                  is and changes no setting. */}
              <Info className="w-5 h-5" />
            </button>
          </div>
        )}
        {viewMode === 'edit' && (
          <button
            onClick={applyEdits}
            className="px-4 py-1.5 rounded-[var(--shape-control)] text-sm font-medium"
            style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
          >
            Apply
          </button>
        )}
      </header>

      {/* Rendered INSIDE each section's scroll container rather than pinned above
          them, so it scrolls away with the page like every other app's nav row.
          Studio has four separate scrollers (create, gif, cutout, and the gallery
          component), which is why this is a variable handed to each of them
          instead of one element sitting up here. */}

      {/* Edit Mode */}
      {viewMode === 'edit' && currentImage && (
        <EditPanel
          colors={colors}
          themeMode={themeMode}
          currentImage={currentImage}
          crop={crop}
          setCrop={setCrop}
          zoom={zoom}
          setZoom={setZoom}
          rotation={rotation}
          setRotation={setRotation}
          brightness={brightness}
          setBrightness={setBrightness}
          contrast={contrast}
          setContrast={setContrast}
          hue={hue}
          setHue={setHue}
          cropAspect={cropAspect}
          setCropAspect={setCropAspect}
          onCropComplete={onCropComplete}
          resetEditState={resetEditState}
        />
      )}

      {/* Draw Mode */}
      {viewMode === 'draw' && (
        <DrawingCanvas
          colors={colors}
          themeMode={themeMode}
          canvasRef={canvasRef}
          drawTool={drawTool}
          setDrawTool={setDrawTool}
          drawColor={drawColor}
          setDrawColor={setDrawColor}
          brushSize={brushSize}
          setBrushSize={setBrushSize}
          drawHistory={drawHistory}
          startDrawing={startDrawing}
          draw={draw}
          stopDrawing={stopDrawing}
          undoDraw={undoDraw}
          clearCanvas={clearCanvas}
          attachSketchAsReference={attachSketchAsReference}
          sketchBusy={sketchBusy}
          sketchAttached={Boolean(sketchRef)}
        />
      )}

      {/* Refs Mode */}
      {viewMode === 'refs' && (
        <RefsPanel
          colors={colors}
          themeMode={themeMode}
          drawers={drawers}
          uploadingFor={uploadingFor}
          refInputRefs={refInputRefs}
          handleRefFileChange={handleRefFileChange}
          deleteRefImage={deleteRefImage}
          deleteDrawer={deleteDrawer}
          setDrawerKind={setDrawerKind}
          newDrawerName={newDrawerName}
          setNewDrawerName={setNewDrawerName}
          createDrawer={createDrawer}
          creatingDrawer={creatingDrawer}
          error={error}
        />
      )}

      {/* Create */}
      {viewMode === 'generate' && section === 'create' && (
        <div className="aerie-app-body flex-1 overflow-y-auto p-4 space-y-4">
          {sectionTabs}
          {/* The Codex window, said before the user writes a prompt rather than after
              the job dies. A line of text, never a gate — the meter is read off
              session transcripts and being wrong should cost the user a sentence. */}
          {windowWarning && backend === 'codex' && (
            <div className={cn('rounded-2xl border px-3 py-2 text-xs', colors.panelBg, colors.panelBorder, colors.textMuted)}>
              <span className={cn('font-semibold', colors.textMain)}>
                {windowWarning.limitReached
                  ? 'Codex is refusing right now.'
                  : `Codex window is at ${Math.round(windowWarning.remainingPercent)}% left.`}
              </span>
              {windowWarning.resetsAt && (
                <> Resets {new Date(windowWarning.resetsAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.</>
              )}
              <> Gemini and OpenArt are still open.</>
            </div>
          )}
          {/* An attached sketch is visible where the prompt is, because it
              silently changes what comes back and a reference you can't see is
              worse than no reference. */}
          {sketchRef && (
            <div className={cn('flex items-center gap-3 rounded-2xl border p-2', colors.panelBg, colors.panelBorder)}>
              <img src={sketchRef.preview} alt="Attached sketch" className="h-14 w-14 rounded-xl object-cover" />
              <div className="flex-1">
                <div className={cn('text-xs font-semibold', colors.textMain)}>Sketch attached</div>
                <div className={cn('text-[11px]', colors.textMuted)}>Its gesture, not its lines.</div>
              </div>
              <button
                onClick={clearSketchRef}
                className={cn('rounded-lg px-2 py-1 text-[11px]', colors.textMuted)}
              >
                Remove
              </button>
            </div>
          )}
          <GenerationControls
            colors={colors}
            themeMode={themeMode}
            backend={backend}
            setBackend={setBackend}
            backendStatus={backendStatus}
            codexModel={codexModel}
            setCodexModel={setCodexModel}
            openartModel={openartModel}
            setOpenartModel={setOpenartModel}
            size={size}
            setSize={setSize}
            customWidth={customWidth}
            setCustomWidth={setCustomWidth}
            customHeight={customHeight}
            setCustomHeight={setCustomHeight}
            drawers={drawers}
            selectedSubjects={selectedSubjects}
            refPicks={refPicks}
            setRefPicks={setRefPicks}
            toggleSubject={toggleSubject}
            showSubjects={showSubjects}
            setShowSubjects={setShowSubjects}
            prompt={prompt}
            setPrompt={setPrompt}
            selectedDirective={selectedDirective}
            setSelectedDirective={setSelectedDirective}
            showDirectivePicker={showDirectivePicker}
            setShowDirectivePicker={setShowDirectivePicker}
            selectedStyle={selectedStyle}
            setSelectedStyle={setSelectedStyle}
            showStylePicker={showStylePicker}
            setShowStylePicker={setShowStylePicker}
            generating={generating}
            handleGenerate={handleGenerate}
            enhancing={enhancing}
            handleEnhance={handleEnhance}
            error={error}
            painter={painter}
            oneOffs={oneOffs}
            canGenerate={canGenerate}
            addingOneOff={addingOneOff}
            addOneOff={addOneOff}
            setOneOffKind={setOneOffKind}
            removeOneOff={removeOneOff}
          />
          <GenerationResults
            colors={colors}
            themeMode={themeMode}
            currentImage={currentImage}
            setViewMode={setViewMode}
            setViewingImage={setViewingImage}
            handleDownload={handleDownload}
            setPrompt={setPrompt}
            onOpenTools={setToolsFor}
          />
          {toolsFor && (
            <VideoToolsSheet
              colors={colors}
              image={toolsFor}
              drawers={drawers}
              onClose={() => setToolsFor(null)}
              onStarted={() => setGenerating(true)}
            />
          )}
          {failedJobs.length > 0 && (
            <div className={cn("p-3 rounded-2xl border backdrop-blur-md", colors.panelBg, colors.panelBorder)}>
              <div className="flex items-center justify-between mb-2">
                <label className={cn("text-xs font-medium uppercase tracking-wide", colors.textMuted)}>
                  Didn't paint ({failedJobs.length})
                </label>
                <button
                  type="button"
                  onClick={() => clearFailed(failedJobs.map((j) => j.id))}
                  className="rounded-[var(--shape-chip)] border px-2 py-0.5 text-[11px] font-medium"
                  style={{ borderColor: 'color-mix(in srgb, var(--aerie-accent) 40%, transparent)', color: 'var(--aerie-accent-ink)' }}
                >
                  Clear
                </button>
              </div>
              <div className="space-y-1.5">
                {failedJobs.map((job) => (
                  <div key={job.id} className="px-2 py-1.5 rounded-lg text-xs" style={{ backgroundColor: 'rgba(0,0,0,0.1)' }}>
                    <div className={cn("truncate", colors.textMain)} title={job.prompt}>{job.prompt.slice(0, 60)}{job.prompt.length > 60 ? '...' : ''}</div>
                    <div className={cn("text-[11px]", colors.textMuted)}>{job.model ? `${job.model} · ` : ''}{job.reason}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {activeJobs.length > 0 && (
            <div className={cn("p-3 rounded-2xl border backdrop-blur-md", colors.panelBg, colors.panelBorder)}>
              <label className={cn("text-xs font-medium uppercase tracking-wide mb-2 block", colors.textMuted)}>
                Queue ({activeJobs.length})
              </label>
              <div className="space-y-1.5">
                {activeJobs.map((job, i) => (
                  <div
                    key={job.id}
                    className={cn("flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs", colors.panelBorder)}
                    style={{ backgroundColor: 'rgba(0,0,0,0.1)' }}
                  >
                    <div
                      className={cn("w-2 h-2 rounded-full", job.status === 'running' ? "animate-pulse" : "")}
                      style={{ backgroundColor: job.status === 'running' ? colors.accent : 'rgba(128,128,128,0.5)' }}
                    />
                    <span className={cn("flex-1 truncate", colors.textMuted)}>
                      {i === 0 && job.status === 'running' ? 'Generating...' : `#${i + 1} queued`}
                    </span>
                    <span className={cn("truncate max-w-[120px]", colors.textMuted)} title={job.prompt}>
                      {job.prompt.slice(0, 30)}{job.prompt.length > 30 ? '...' : ''}
                    </span>
                    {unstoppable.has(job.id) ? (
                      <span className={cn('shrink-0 text-[11px]', colors.textMuted)}>already painting, it will still land</span>
                    ) : (job.status === 'running' || job.status === 'pending') && (
                      <button
                        type="button"
                        onClick={() => { void stopJob(job.id); }}
                        disabled={stopping.has(job.id)}
                        className="shrink-0 rounded-[var(--shape-chip)] border px-2 py-0.5 text-[11px] font-medium disabled:opacity-50"
                        style={{ borderColor: 'color-mix(in srgb, var(--aerie-accent) 40%, transparent)', color: 'var(--aerie-accent-ink)' }}
                      >
                        {stopping.has(job.id) ? 'Stopping' : job.status === 'pending' ? 'Remove' : 'Stop'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          <RecentGalleryRail
            colors={colors}
            images={history}
            currentImage={currentImage}
            onSelect={selectFromHistory}
            onOpenGallery={() => setSection('gallery')}
          />
        </div>
      )}

      {/* GIF Lab stays mounted while Studio is open so a section switch does
          not tear down the working frame set or optimizer controls. */}
      {viewMode === 'generate' && (
        <>
          <div className={cn(section === 'gif' ? 'aerie-app-body min-h-0 flex-1 overflow-y-auto p-4' : 'hidden')}>
            {section === 'gif' && sectionTabs}
            <GifApp embedded active={section === 'gif'} onClose={() => setSection('create')} themeConfig={themeConfig} themeMode={themeMode} />
          </div>
          <div className={cn(section === 'cutout' ? 'aerie-app-body min-h-0 flex-1 overflow-y-auto p-4' : 'hidden')}>
            {section === 'cutout' && sectionTabs}
            <CutoutApp active={section === 'cutout'} themeConfig={themeConfig} themeMode={themeMode} />
          </div>
        </>
      )}

      {viewMode === 'generate' && section === 'gallery' && (
        <StudioGalleryView
          topSlot={sectionTabs}
          colors={colors}
          themeMode={themeMode}
          drawers={drawers}
          folders={folders}
          setFolders={setFolders}
          onUsePrompt={(image) => usePrompt(image, false)}
          onReuseSetup={(image) => usePrompt(image, true)}
          onDownload={handleDownload}
          onGalleryChanged={() => { void reloadRecent().catch(() => undefined); }}
        />
      )}

      {/* Full-screen preview for the current Create result. Gallery has its
          own metadata-rich viewer. */}
      <AnimatePresence>
        {viewMode === 'generate' && section === 'create' && viewingImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-40 flex flex-col bg-black/95 text-white"
          >
            <div className="flex items-center justify-between p-4" style={{ paddingTop: 'calc(var(--sat) + 0.75rem)' }}>
              <button type="button" onClick={() => setViewingImage(null)} className="rounded-full bg-white/10 p-2"><X className="h-5 w-5" /></button>
              <span className="text-xs text-white/60">{flip.position}</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => handleDownload(viewingImage)} className="rounded-full bg-white/10 p-2" title="Download"><Download className="h-4 w-4" /></button>
                {/* Delete here too, not only in the gallery. The next picture
                    takes its place, or the viewer closes on the last one. */}
                <button
                  type="button"
                  title="Delete"
                  onClick={() => {
                    const gone = viewingImage;
                    void askConfirm('Delete this picture? This cannot be undone.').then(async (yes) => {
                      if (!yes) return;
                      const at = history.findIndex((img) => img.id === gone.id);
                      const after = history[at + 1] ?? history[at - 1] ?? null;
                      await deleteFromHistory(gone.id);
                      setViewingImage(after && after.id !== gone.id ? after : null);
                    });
                  }}
                  className="rounded-full bg-red-500/20 p-2 text-red-300"
                ><Trash2 className="h-4 w-4" /></button>
              </div>
            </div>
            <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4">
              {viewingImage.mediaType === 'video'
                ? <video src={viewingImage.src} className="max-h-full max-w-full" controls loop playsInline autoPlay />
                : <ZoomableImage src={viewingImage.src} alt={viewingImage.prompt} className="rounded-xl" onSwipe={flip.go} />}
              <FlipArrows hasPrev={flip.hasPrev} hasNext={flip.hasNext} go={flip.go} />
            </div>
            <div className="space-y-3 border-t border-white/10 p-4 pb-[calc(var(--sab)+1rem)]">
              <p className="max-h-24 overflow-y-auto whitespace-pre-wrap text-sm">{viewingImage.prompt}</p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => { setViewingImage(null); usePrompt(viewingImage, false); }} className="rounded-xl py-2.5 text-xs font-semibold" style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}>Use prompt</button>
                <button type="button" onClick={() => { setViewingImage(null); usePrompt(viewingImage, true); }} className="rounded-xl bg-white/10 py-2.5 text-xs font-semibold">Reuse setup</button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Settings Modal */}
      <AnimatePresence>
        {showSettings && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-30 flex items-center justify-center p-6">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowSettings(false)} />
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className={cn("relative w-full max-w-sm rounded-2xl border p-6 space-y-4", colors.panelBg, colors.panelBorder)}>
              <div className="flex items-center justify-between">
                <h2 className={cn("text-lg font-semibold", colors.textMain)}>Backends</h2>
                <button onClick={() => setShowSettings(false)} className={colors.textMuted}><X className="w-5 h-5" /></button>
              </div>
              <div className={cn("p-3 rounded-lg text-xs space-y-2", colors.panelBorder, "border")}>
                <p className={colors.textMain}><strong>Codex:</strong> Free image generation using your ChatGPT subscription. Supports reference subjects from your drawers.</p>
                <p className={colors.textMain}><strong>OpenArt:</strong> Images and video against your OpenArt credits. Trained character models live here.</p>
              </div>
              <button onClick={() => setShowSettings(false)} className="w-full py-2.5 rounded-xl font-semibold text-sm" style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}>Done</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
