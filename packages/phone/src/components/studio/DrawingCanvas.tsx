// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { PenTool, Eraser, Undo2, Trash2, ImagePlus, Check, Loader2 } from 'lucide-react';
import { cn, withAlpha } from '../../lib/utils';
import type { DrawingCanvasProps } from './types';
import { ACCENT_TEXT_COLOR_BY_THEME, DRAW_COLORS } from './constants';

export function DrawingCanvas({
  colors,
  themeMode,
  canvasRef,
  drawTool,
  setDrawTool,
  drawColor,
  setDrawColor,
  brushSize,
  setBrushSize,
  drawHistory,
  startDrawing,
  draw,
  stopDrawing,
  undoDraw,
  clearCanvas,
  attachSketchAsReference,
  sketchBusy,
  sketchAttached,
}: DrawingCanvasProps) {
  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className={cn("p-3 flex items-center gap-3 flex-wrap", colors.panelBg, "border-b", colors.panelBorder)}>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setDrawTool('brush')}
            className={cn("p-2 rounded-lg transition-colors", drawTool === 'brush' ? '' : colors.textMuted)}
            style={drawTool === 'brush' ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
          >
            <PenTool className="w-4 h-4" />
          </button>
          <button
            onClick={() => setDrawTool('eraser')}
            className={cn("p-2 rounded-lg transition-colors", drawTool === 'eraser' ? '' : colors.textMuted)}
            style={drawTool === 'eraser' ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
          >
            <Eraser className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center gap-1">
          {DRAW_COLORS.slice(0, 8).map(c => (
            <button
              key={c}
              onClick={() => { setDrawColor(c); setDrawTool('brush'); }}
              className="w-6 h-6 rounded-full border-2 transition-transform hover:scale-110"
              style={{ backgroundColor: c, borderColor: drawColor === c && drawTool === 'brush' ? colors.accent : 'transparent' }}
            />
          ))}
        </div>
        <div className="flex items-center gap-2 flex-1 min-w-[100px]">
          <input
            type="range"
            min={1}
            max={30}
            value={brushSize}
            onChange={(e) => setBrushSize(Number(e.target.value))}
            className="flex-1"
            style={{ accentColor: colors.accent }}
          />
          <span className={cn("text-xs w-6", colors.textMuted)}>{brushSize}</span>
        </div>
        <div className="flex items-center gap-1">
          <button aria-label="Undo" onClick={undoDraw} disabled={drawHistory.length <= 1} className={cn("p-2 rounded-lg", colors.textMuted, "disabled:opacity-30")}>
            <Undo2 className="w-4 h-4" />
          </button>
          <button aria-label="Clear the drawing" onClick={clearCanvas} className={cn("p-2 rounded-lg", colors.textMuted)}>
            <Trash2 className="w-4 h-4" />
          </button>
          {/* The canvas had nowhere to send what the user drew. This is where it
              goes: the sketch becomes a reference for the next generation and
              the view drops back to Create with it attached. */}
          <button
            onClick={attachSketchAsReference}
            disabled={sketchBusy}
            title="Use this sketch as a reference"
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium disabled:opacity-40",
              colors.textMain,
            )}
            style={{ backgroundColor: withAlpha(colors.accent, 0.13) }}
          >
            {sketchBusy
              ? <Loader2 className="w-4 h-4 animate-spin" />
              : sketchAttached
                ? <Check className="w-4 h-4" />
                : <ImagePlus className="w-4 h-4" />}
            {sketchAttached ? 'Attached' : 'Use as reference'}
          </button>
        </div>
      </div>
      <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
        <canvas
          ref={canvasRef}
          width={1024}
          height={1024}
          onMouseDown={startDrawing}
          onMouseMove={draw}
          onMouseUp={stopDrawing}
          onMouseLeave={stopDrawing}
          onTouchStart={startDrawing}
          onTouchMove={draw}
          onTouchEnd={stopDrawing}
          className={cn("max-w-full max-h-full rounded-lg shadow-lg cursor-crosshair", colors.panelBorder, "border")}
          style={{ touchAction: 'none' }}
        />
      </div>
    </div>
  );
}
