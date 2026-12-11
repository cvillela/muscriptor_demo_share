// mulberry32, the PRNG shared with the Python reference (pipeline/navigation/rng.py), bit for bit.

const TWO_32 = 4294967296;

export class Mulberry32 {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  nextU32(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    const a = this.state;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }

  /** nextU32() / 2^32, in [0, 1). */
  random(): number {
    return this.nextU32() / TWO_32;
  }
}
