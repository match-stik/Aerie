// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import type { ChangeEvent, MouseEvent, MutableRefObject, RefObject, TouchEvent } from 'react';
import type { ThemeColors, ThemeConfig } from '../../lib/theme';

export type ThemeMode = 'light' | 'dark';
export type ViewMode = 'generate' | 'edit' | 'draw' | 'refs';
export type StudioSection = 'create' | 'gif' | 'cutout' | 'gallery';
export type Backend = 'codex' | 'openart';

/** One setting a painter's model takes, as the painter describes it. */
export interface PainterSetting {
  name: string;
  label: string;
  kind: 'choice' | 'toggle' | 'number';
  options?: string[];
  min?: number;
  max?: number;
  default?: string | number | boolean;
}
export type DrawTool = 'brush' | 'eraser';
export type CastSource = 'selected-references' | 'manual' | 'none' | 'unknown';
export type AspectRatioValue =
  | 'square' | 'portrait' | 'landscape'
  | '1:1' | '9:21'
  | '16:9' | '9:16' | '21:9'
  | '2:3' | '3:2' | '4:5' | '5:4' | '3:4' | '4:3'
  | 'custom';

export interface StudioPoint {
  x: number;
  y: number;
}

export interface GeneratedImage {
  id: string;
  src: string;
  prompt: string;
  model: string;
  backend: string;
  width: number;
  height: number;
  timestamp: number;
  folderId?: string;
  aspectRatio?: string;
  /** Legacy alias retained while older gallery metadata is migrated. */
  references?: string[];
  /** Exact drawers supplied to the renderer. Kept separate from visible cast. */
  referenceDrawers?: string[];
  /** Canonical people visible in the asset, used for exact-combination albums. */
  cast?: string[];
  castSource?: CastSource;
  /** Prompt before Studio appended a style preset. */
  sourcePrompt?: string;
  styleId?: string;
  mediaType?: 'image' | 'video';
  /** What the painter charged, in its own money, when it said. */
  spent?: { amount: number; unit: 'credits' | 'gems' };
  /** The model settings it was painted with. */
  settings?: Record<string, unknown>;
}

export interface GalleryCastGroup {
  cast: string[];
  count: number;
}

export interface GalleryGroups {
  groups: GalleryCastGroup[];
  unknown: number;
  none: number;
}

export interface StudioFolder {
  id: string;
  name: string;
}

/** What a drawer's pictures are for. Missing on a house older than kinds, which reads as a person. */
export type DrawerKind = 'person' | 'pet' | 'object' | 'place' | 'inspo' | 'style';
export const DRAWER_KIND_NAMES: Record<DrawerKind, string> = { person: 'Person', pet: 'Pet', object: 'Object', place: 'Place', inspo: 'Inspo', style: 'Style' };
/** A picture for this one only can also be the picture to EDIT: kept as it is, changed only where your words say. Never a drawer's kind. */
export type OneOffKind = DrawerKind | 'edit';
export const ONE_OFF_KIND_NAMES: Record<OneOffKind, string> = { ...DRAWER_KIND_NAMES, edit: 'Edit' };

export interface RefDrawer {
  slug: string;
  label: string;
  isDefault: boolean;
  emoji?: string;
  kind?: DrawerKind;
  refs: Array<{ filename: string; url: string }>;
}

/**
 * Readiness of one Studio backend, as reported by GET /api/studio/backends.
 * An empty list means the backend never answered — the picker then behaves
 * exactly as it did before this existed rather than dimming everything.
 */
export interface StudioBackendStatus {
  key: Backend;
  label: string;
  ready: boolean;
  reason?: string;
  fix?: string;
}

/**
 * The Codex window, when it is nearly gone. Rides on GET /api/studio/backends
 * so the user sees it before writing a prompt rather than after a job dies. Null
 * whenever there is nothing to say, and absent entirely from an older backend.
 */
export interface StudioWindowWarning {
  backend: 'codex';
  remainingPercent: number;
  usedPercent: number;
  window: 'primary' | 'secondary';
  windowMinutes: number | null;
  resetsAt: string | null;
  thresholdPercent: number;
  limitReached: boolean;
}

export interface StudioAppProps {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: ThemeMode;
}

export interface StudioPanelProps {
  colors: ThemeColors;
  themeMode: ThemeMode;
}

export interface GenerationControlsProps extends StudioPanelProps {
  backend: Backend;
  setBackend: (b: Backend) => void;
  backendStatus: StudioBackendStatus[];
  codexModel: string;
  setCodexModel: (m: string) => void;
  openartModel: string;
  setOpenartModel: (m: string) => void;
  size: AspectRatioValue;
  setSize: (s: AspectRatioValue) => void;
  customWidth: number;
  setCustomWidth: (w: number) => void;
  customHeight: number;
  setCustomHeight: (h: number) => void;
  drawers: RefDrawer[];
  selectedSubjects: string[];
  refPicks: Record<string, string[]>;
  setRefPicks: (slug: string, names: string[]) => void;
  toggleSubject: (slug: string) => void;
  showSubjects: boolean;
  setShowSubjects: (v: boolean) => void;
  prompt: string;
  setPrompt: (p: string) => void;
  selectedStyle: string;
  selectedDirective: string;
  setSelectedDirective: (d: string) => void;
  setSelectedStyle: (s: string) => void;
  showStylePicker: boolean;
  setShowStylePicker: (v: boolean) => void;
  showDirectivePicker: boolean;
  setShowDirectivePicker: (v: boolean) => void;
  generating: boolean;
  handleGenerate: () => void;
  enhancing: boolean;
  handleEnhance: () => void;
  error: string | null;
  painter: import('./use-painter-options').PainterOptions;
  /** Pictures for this generation only, each with what it is for. */
  oneOffs: Array<{ id: string; preview: string; kind: OneOffKind }>;
  canGenerate: boolean;
  addingOneOff: boolean;
  addOneOff: (file: File) => Promise<void>;
  setOneOffKind: (id: string, kind: OneOffKind) => void;
  removeOneOff: (id: string) => void;
}

export interface GenerationResultsProps extends StudioPanelProps {
  currentImage: GeneratedImage | null;
  setViewMode: (m: ViewMode) => void;
  setViewingImage: (img: GeneratedImage | null) => void;
  handleDownload: (img: GeneratedImage) => void;
  setPrompt: (p: string) => void;
  /** Open OpenArt's video tools on this file. */
  onOpenTools?: (img: GeneratedImage) => void;
}

export interface GalleryPanelProps extends StudioPanelProps {
  history: GeneratedImage[];
  filteredHistory: GeneratedImage[];
  currentImage: GeneratedImage | null;
  selectFromHistory: (img: GeneratedImage) => void;
  clearHistory: () => void;
  historyRef: RefObject<HTMLDivElement | null>;
  folders: StudioFolder[];
  currentFolderId: string | null;
  setCurrentFolderId: (id: string | null) => void;
  drawers: RefDrawer[];
  currentRefFilter: string | null;
  setCurrentRefFilter: (slug: string | null) => void;
  showFolders: boolean;
  setShowFolders: (v: boolean) => void;
  newFolderName: string;
  setNewFolderName: (n: string) => void;
  createFolder: () => void;
  deleteFolder: (id: string) => void;
  viewingImage: GeneratedImage | null;
  setViewingImage: (img: GeneratedImage | null) => void;
  viewerZoom: number;
  setViewerZoom: (z: number) => void;
  viewerPan: StudioPoint;
  setViewerPan: (p: StudioPoint) => void;
  handleDownload: (img: GeneratedImage) => void;
  setCurrentImage: (img: GeneratedImage | null) => void;
  setViewMode: (m: ViewMode) => void;
  setPrompt: (p: string) => void;
  confirmDelete: GeneratedImage | null;
  setConfirmDelete: (img: GeneratedImage | null) => void;
  deleteFromHistory: (id: string) => void;
}

export interface EditPanelProps extends StudioPanelProps {
  currentImage: GeneratedImage;
  crop: StudioPoint;
  setCrop: (c: StudioPoint) => void;
  zoom: number;
  setZoom: (z: number) => void;
  rotation: number;
  setRotation: (r: number) => void;
  brightness: number;
  setBrightness: (v: number) => void;
  contrast: number;
  setContrast: (v: number) => void;
  hue: number;
  setHue: (v: number) => void;
  saturation: number;
  setSaturation: (v: number) => void;
  grayscale: number;
  setGrayscale: (v: number) => void;
  sepia: number;
  setSepia: (v: number) => void;
  warmth: number;
  setWarmth: (v: number) => void;
  applyLook: (l: import('./edit-look').EditLook) => void;
  cropAspect: number;
  setCropAspect: (v: number) => void;
  onCropComplete: (croppedArea: unknown, croppedAreaPixels: unknown) => void;
  resetEditState: () => void;
}

export interface DrawingCanvasProps extends StudioPanelProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  drawTool: DrawTool;
  setDrawTool: (t: DrawTool) => void;
  drawColor: string;
  setDrawColor: (c: string) => void;
  brushSize: number;
  setBrushSize: (s: number) => void;
  drawHistory: string[];
  startDrawing: (e: MouseEvent<HTMLCanvasElement> | TouchEvent<HTMLCanvasElement>) => void;
  draw: (e: MouseEvent<HTMLCanvasElement> | TouchEvent<HTMLCanvasElement>) => void;
  stopDrawing: () => void;
  undoDraw: () => void;
  clearCanvas: () => void;
  /** Hand the canvas to the generator as a reference for the next picture. */
  attachSketchAsReference: () => void;
  sketchBusy: boolean;
  sketchAttached: boolean;
}

export interface RefsPanelProps extends StudioPanelProps {
  drawers: RefDrawer[];
  uploadingFor: string | null;
  refInputRefs: MutableRefObject<Record<string, HTMLInputElement | null>>;
  handleRefFileChange: (slug: string, e: ChangeEvent<HTMLInputElement>) => void;
  deleteRefImage: (slug: string, filename: string) => Promise<void>;
  deleteDrawer: (slug: string) => Promise<void>;
  setDrawerKind: (slug: string, kind: DrawerKind) => Promise<void>;
  newDrawerName: string;
  setNewDrawerName: (v: string) => void;
  createDrawer: () => void;
  creatingDrawer: boolean;
  error: string | null;
}

export interface UseStudioStateParams {
  themeMode: ThemeMode;
  codexModels: Array<{ id: string }>;
  openartModels: Array<{ key: string; id: string; media: 'image' | 'video'; name: string; desc: string }>;
  promptStyles: Array<{ name: string; style: string }>;
  sizePresets: Array<{ value: AspectRatioValue; dims?: string }>;
}
