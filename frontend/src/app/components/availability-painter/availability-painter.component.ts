import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { AvailabilityLevel, AvailabilitySelection, SlotKey } from '../../models/availability';
import {
  SlotLayout,
  cellHeightPx,
  formatMinutes,
  gridCells,
  gridDays,
  gridTimes,
  slotKey,
} from '../../services/slots';

export type PaintMode = AvailabilityLevel | 'erase';

interface Stroke {
  pointerId: number;
  anchorRow: number;
  anchorCol: number;
  row: number;
  col: number;
  /** Level painted by this stroke; `null` erases. */
  action: AvailabilityLevel | null;
  /** Selection before the stroke started; the stroke's rectangle is applied on top of it. */
  base: AvailabilitySelection;
}

/**
 * "Your availability": press and drag to paint a rectangle of slots, when2meet style.
 * Uses pointer events with pointer capture so mouse, pen and touch behave the same.
 */
@Component({
  selector: 'app-availability-painter',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './availability-painter.component.html',
  styleUrl: './availability-painter.component.css',
})
export class AvailabilityPainterComponent {
  readonly layout = input.required<SlotLayout>();
  readonly selection = model.required<AvailabilitySelection>();
  readonly disabled = input(false);
  /** Emitted once per finished stroke, with the resulting selection. */
  readonly committed = output<AvailabilitySelection>();

  readonly modes: ReadonlyArray<{ value: PaintMode; label: string }> = [
    { value: 'optimal', label: 'Optimal' },
    { value: 'couldWork', label: 'Could work' },
    { value: 'erase', label: 'Erase' },
  ];
  readonly mode = signal<PaintMode>('optimal');
  readonly painting = signal(false);

  readonly days = computed(() => gridDays(this.layout().dates));
  readonly times = computed(() => gridTimes(this.layout()));
  readonly cells = computed(() => gridCells(this.days(), this.times()));
  readonly cellHeight = computed(() => cellHeightPx(this.layout().slotMinutes));
  readonly endLabel = computed(() => formatMinutes(this.layout().dayEndMinutes));
  readonly totals = computed(() => {
    let optimal = 0;
    let couldWork = 0;
    for (const level of Object.values(this.selection())) {
      if (level === 'optimal') optimal++;
      else couldWork++;
    }
    const hours = (n: number) => +((n * this.layout().slotMinutes) / 60).toFixed(2);
    return { optimal: hours(optimal), couldWork: hours(couldWork), any: optimal + couldWork > 0 };
  });

  private readonly cellsEl = viewChild.required<ElementRef<HTMLElement>>('paintArea');
  private stroke: Stroke | null = null;

  onPointerDown(event: PointerEvent): void {
    if (this.disabled() || this.stroke || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const cell = this.cellAt(event, false);
    if (!cell) return;
    event.preventDefault();
    this.cellsEl().nativeElement.setPointerCapture(event.pointerId);

    const base = this.selection();
    const mode = this.mode();
    const startLevel = base[this.keyAt(cell.row, cell.col)];
    // Starting on a slot already in the current mode erases, like when2meet.
    const action = mode === 'erase' || startLevel === mode ? null : mode;

    this.stroke = { pointerId: event.pointerId, anchorRow: cell.row, anchorCol: cell.col, ...cell, action, base };
    this.painting.set(true);
    this.applyStroke();
  }

  onPointerMove(event: PointerEvent): void {
    const stroke = this.stroke;
    if (!stroke || event.pointerId !== stroke.pointerId) return;
    const cell = this.cellAt(event, true);
    if (!cell || (cell.row === stroke.row && cell.col === stroke.col)) return;
    stroke.row = cell.row;
    stroke.col = cell.col;
    this.applyStroke();
  }

  onPointerEnd(event: PointerEvent): void {
    if (!this.stroke || event.pointerId !== this.stroke.pointerId) return;
    this.stroke = null;
    this.painting.set(false);
    this.committed.emit(this.selection());
  }

  private applyStroke(): void {
    const s = this.stroke;
    if (!s) return;
    const next: Record<SlotKey, AvailabilityLevel> = { ...s.base };
    const [r0, r1] = [Math.min(s.anchorRow, s.row), Math.max(s.anchorRow, s.row)];
    const [c0, c1] = [Math.min(s.anchorCol, s.col), Math.max(s.anchorCol, s.col)];
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const key = this.keyAt(r, c);
        if (s.action) next[key] = s.action;
        else delete next[key];
      }
    }
    this.selection.set(next);
  }

  private keyAt(row: number, col: number): SlotKey {
    return slotKey(this.days()[col].date, this.times()[row].minutes);
  }

  /**
   * Maps a pointer position to a cell from the grid's geometry, which works under
   * pointer capture and on touch. While dragging, positions outside are clamped to
   * the edge so a fast drag past the grid still fills to the border.
   */
  private cellAt(event: PointerEvent, clamp: boolean): { row: number; col: number } | null {
    const rect = this.cellsEl().nativeElement.getBoundingClientRect();
    const rows = this.times().length;
    const cols = this.days().length;
    if (!rows || !cols || !rect.width || !rect.height) return null;
    let col = Math.floor(((event.clientX - rect.left) / rect.width) * cols);
    let row = Math.floor(((event.clientY - rect.top) / rect.height) * rows);
    const inside = col >= 0 && col < cols && row >= 0 && row < rows;
    if (!inside && !clamp) return null;
    col = Math.min(cols - 1, Math.max(0, col));
    row = Math.min(rows - 1, Math.max(0, row));
    return { row, col };
  }
}
