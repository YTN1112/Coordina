import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { AvailabilityResponse, SlotKey, SlotSummary } from '../../models/availability';
import {
  GroupSummary,
  SlotLayout,
  cellHeightPx,
  formatMinutes,
  formatSlotRange,
  gridCells,
  gridDays,
  gridTimes,
} from '../../services/slots';

interface Tooltip {
  key: SlotKey;
  left: number;
  top: number;
}

const TOOLTIP_WIDTH = 240;

/**
 * "Group availability": shades each slot by how many people can attend, marks the best
 * slots, and shows who is free on hover (mouse) or tap (touch). When `selectable`, a
 * click also selects the slot (used by the organizer to confirm a time).
 */
@Component({
  selector: 'app-availability-heatmap',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './availability-heatmap.component.html',
  styleUrl: './availability-heatmap.component.css',
  host: { '(document:pointerdown)': 'onDocumentPointerDown($event)' },
})
export class AvailabilityHeatmapComponent {
  readonly layout = input.required<SlotLayout>();
  readonly group = input.required<GroupSummary>();
  readonly responses = input.required<readonly AvailabilityResponse[]>();
  readonly selectable = input(false);
  readonly selected = model<SlotKey | null>(null);
  readonly confirmed = input<SlotKey | null>(null);

  readonly days = computed(() => gridDays(this.layout().dates));
  readonly times = computed(() => gridTimes(this.layout()));
  readonly cellHeight = computed(() => cellHeightPx(this.layout().slotMinutes));
  readonly endLabel = computed(() => formatMinutes(this.layout().dayEndMinutes));

  private readonly bySlot = computed(
    () => new Map<SlotKey, SlotSummary>(this.group().summary.map((s) => [s.slot, s])),
  );
  private readonly best = computed(() => new Set(this.group().best));
  /** Denominator for shading; never below the busiest slot so alpha stays within 0..1. */
  readonly total = computed(() =>
    Math.max(this.group().totalResponders, ...this.group().summary.map((s) => s.canAttend), 0),
  );

  readonly cells = computed(() => {
    const total = this.total();
    const bySlot = this.bySlot();
    const best = this.best();
    return gridCells(this.days(), this.times()).map((cell) => {
      const count = bySlot.get(cell.key)?.canAttend ?? 0;
      return {
        ...cell,
        best: best.has(cell.key),
        heat: count && total ? +(0.12 + 0.88 * (count / total)).toFixed(3) : 0,
      };
    });
  });

  readonly tooltip = signal<Tooltip | null>(null);
  readonly detail = computed(() => {
    const tip = this.tooltip();
    if (!tip) return null;
    const summary = this.bySlot().get(tip.key);
    const optimal = new Set(summary?.optimal ?? []);
    const couldWork = new Set(summary?.couldWork ?? []);
    const nameOf = (r: AvailabilityResponse) => r.user.name || 'Someone';
    const responders = this.responses();
    return {
      ...tip,
      label: formatSlotRange(tip.key, this.layout().slotMinutes),
      best: this.best().has(tip.key),
      count: summary?.canAttend ?? 0,
      optimal: responders.filter((r) => optimal.has(r.user._id)).map(nameOf),
      couldWork: responders.filter((r) => couldWork.has(r.user._id)).map(nameOf),
      unavailable: responders
        .filter((r) => !optimal.has(r.user._id) && !couldWork.has(r.user._id))
        .map(nameOf),
    };
  });

  private readonly wrapEl = viewChild.required<ElementRef<HTMLElement>>('wrap');

  onPointerOver(event: PointerEvent): void {
    if (event.pointerType !== 'mouse') return;
    const cell = this.cellFrom(event.target);
    if (cell) this.showTooltip(cell);
  }

  onPointerLeave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') this.tooltip.set(null);
  }

  onClick(event: MouseEvent): void {
    const cell = this.cellFrom(event.target);
    if (!cell) return;
    this.showTooltip(cell);
    const key = cell.dataset['key'];
    if (key && this.selectable()) this.selected.set(key);
  }

  onDocumentPointerDown(event: PointerEvent): void {
    if (this.tooltip() && !this.wrapEl().nativeElement.contains(event.target as Node)) {
      this.tooltip.set(null);
    }
  }

  private cellFrom(target: EventTarget | null): HTMLElement | null {
    return target instanceof HTMLElement ? target.closest<HTMLElement>('[data-key]') : null;
  }

  /** Places the tooltip beside the cell, or below it when neither side has room. */
  private showTooltip(cell: HTMLElement): void {
    const key = cell.dataset['key'];
    if (!key || this.tooltip()?.key === key) return;
    const wrap = this.wrapEl().nativeElement.getBoundingClientRect();
    const r = cell.getBoundingClientRect();
    const gap = 8;
    const right = r.right - wrap.left + gap;
    const left = r.left - wrap.left - gap - TOOLTIP_WIDTH;
    let pos: Tooltip;
    if (right + TOOLTIP_WIDTH <= wrap.width) {
      pos = { key, left: right, top: r.top - wrap.top };
    } else if (left >= 0) {
      pos = { key, left, top: r.top - wrap.top };
    } else {
      const centred = r.left - wrap.left + r.width / 2 - TOOLTIP_WIDTH / 2;
      pos = {
        key,
        left: Math.min(Math.max(0, centred), Math.max(0, wrap.width - TOOLTIP_WIDTH)),
        top: r.bottom - wrap.top + gap,
      };
    }
    this.tooltip.set(pos);
  }
}
