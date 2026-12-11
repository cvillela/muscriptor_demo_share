// Adaptive quality: when frames get slow, lower the pixel density step by step;
// when fast for a while, raise it again. Coarse-pointer (touch) devices start one step down. Plain three.js rendering.
const LEVELS = [2, 1.5, 1.25, 1];  // max pixel ratio per level
export const LEVEL_NAMES = ["high", "medium", "low", "lowest"];

export interface PixelRatioTarget { getPixelRatio(): number; setPixelRatio(px: number): void }

export class Quality {
  auto = true;
  level: number;
  onChange: ((px: number) => void) | null = null;
  private slow = 0;
  private fast = 0;
  private ema = 16.7;

  constructor(private renderer: PixelRatioTarget, coarse = matchMedia("(pointer: coarse)").matches) {
    this.level = coarse ? 1 : 0;
    this.apply();
  }

  apply(): void {
    const px = Math.min(devicePixelRatio, LEVELS[this.level]!);
    if (this.renderer.getPixelRatio() !== px) { this.renderer.setPixelRatio(px); this.onChange?.(px); }
  }

  setLevel(level: number, auto: boolean): void {
    this.auto = auto;
    if (level !== this.level) { this.level = level; this.apply(); }
  }

  /** A rendered frame came dt ms after the previous one: adapt after ~1.5 s slow or ~6 s fast. */
  frame(dt: number): void {
    if (!this.auto || !(dt > 0 && dt < 500)) return;
    this.ema += (dt - this.ema) * .05;
    this.slow = this.ema > 24 ? this.slow + 1 : 0;
    this.fast = this.ema < 14 ? this.fast + 1 : 0;
    if (this.slow > 90 && this.level < LEVELS.length - 1) { this.level++; this.slow = 0; this.ema = 16.7; this.apply(); }
    if (this.fast > 360 && this.level > 0) { this.level--; this.fast = 0; this.apply(); }
  }

  get fps(): number { return 1000 / this.ema; }
}
