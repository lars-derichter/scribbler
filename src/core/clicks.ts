/**
 * Double-click detection for tree items. Tree views report every click as
 * a command run and no double clicks, so two clicks on the same item close
 * together count as one. The time runs from the end of the first click's
 * work (opening the file), so a slow open does not turn a double click into
 * two single ones.
 */
export class ClickTracker {
  private last: { key: string; time: number } | undefined;

  constructor(
    private readonly now: () => number = Date.now,
    readonly intervalMs = 500,
  ) {}

  /** Call when a click starts; true for the second click of a double click. */
  click(key: string): boolean {
    const double =
      this.last?.key === key && this.now() - this.last.time < this.intervalMs;
    this.last = undefined;
    return double;
  }

  /** Call when a single click's work is done. */
  done(key: string): void {
    this.last = { key, time: this.now() };
  }
}
