// Glow pulses: rings of light that start at random visible points and travel
// outward, each at its own speed. The CPU only schedules pulses (origin, start time, speed) into a few shader slots;
// the vertex shader lights every point near a ring front. Map units: positions span about -1..1.
import * as THREE from "three";

export const MAX_PULSES = 12;

export const PULSE_GLSL = `
uniform vec4 uPulse[${MAX_PULSES}];      // xyz origin, w start time (s); w < 0 = empty slot
uniform float uPulseSpd[${MAX_PULSES}];  // ring speed, map units per second
uniform float uPulseStr, uPulseW, uPulseLife;
float pulseAt(vec3 p) {
  float s = 0.0;
  if (uPulseStr <= 0.0) return s;
  for (int i = 0; i < ${MAX_PULSES}; i++) {
    float age = uTime - uPulse[i].w;
    if (uPulse[i].w < 0.0 || age < 0.0 || age > uPulseLife) continue;
    float x = (length(p - uPulse[i].xyz) - age * uPulseSpd[i]) / uPulseW;
    float fade = 1.0 - age / uPulseLife;
    s += exp(-x * x) * fade * fade;
  }
  return min(s, 1.5) * uPulseStr;
}`;

export interface PulseUniforms {
  uPulse: { value: THREE.Vector4[] };
  uPulseSpd: { value: number[] };
  uPulseStr: { value: number };
  uPulseW: { value: number };
  uPulseLife: { value: number };
  uPulseCol: { value: THREE.Color };
}

export function pulseUniforms(): PulseUniforms {
  return { uPulse: { value: Array.from({ length: MAX_PULSES }, () => new THREE.Vector4(0, 0, 0, -1)) },
    uPulseSpd: { value: new Array<number>(MAX_PULSES).fill(0) }, uPulseStr: { value: 0 }, uPulseW: { value: .05 },
    uPulseLife: { value: 4 }, uPulseCol: { value: new THREE.Color(0xffffff) } };
}

/** What Pulses needs from the engine: its uniforms and where a random point is right now. */
export interface PulseHost {
  uniforms: PulseUniforms;
  ready(): boolean;
  randomVisiblePoint(): [number, number, number] | null;
}

export class Pulses {
  rate = 1;      // new pulses per second
  speed = .25;   // mean ring speed, map units per second
  vary = .5;     // speed spread: each pulse runs at speed × (1 ± vary)
  private slot = 0;
  private next = 0;

  constructor(private host: PulseHost) {}

  tick(now: number): void {  // spawn pulses on schedule (Poisson-like: random gaps around 1/rate)
    const u = this.host.uniforms;
    if (u.uPulseStr.value <= 0 || this.rate <= 0 || !this.host.ready()) { this.next = now; return; }
    while (this.next <= now) {
      const o = this.host.randomVisiblePoint();
      if (o) {
        u.uPulse.value[this.slot]!.set(o[0], o[1], o[2], this.next);
        u.uPulseSpd.value[this.slot] = Math.max(.01, this.speed * (1 + this.vary * (Math.random() * 2 - 1)));
        this.slot = (this.slot + 1) % MAX_PULSES;
      }
      this.next += (-Math.log(1 - Math.random()) || 1) / this.rate;
    }
  }

  active(now: number): boolean {  // pulses on, or a ring still fading out
    const u = this.host.uniforms;
    if (u.uPulseStr.value > 0 && this.rate > 0) return true;
    return u.uPulse.value.some((v) => v.w >= 0 && now - v.w < u.uPulseLife.value);
  }

  clear(): void { this.host.uniforms.uPulse.value.forEach((v) => (v.w = -1)); }
}
