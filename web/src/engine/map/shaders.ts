// Map point shaders. Colours are sRGB values written straight to the screen (no post chain; the HDR chain
// was rolled back). Per point: staggered, arced morph between two layers, drift (jitter or a divergence-free
// flow field), depth of field, fog, glow pulses (pulses.js).
import { PULSE_GLSL } from "./pulses";

const MORPH = `
attribute vec3 pos0; attribute vec3 pos1; attribute float delay; attribute float phase;
uniform float uT, uStagger, uArc;
float morphT() {  // this point's eased progress: starts after its delay, all points end together
  float t = clamp((uT - delay * uStagger) / max(1.0 - uStagger, 1e-3), 0.0, 1.0);
  return t < .5 ? 2.0 * t * t : 1.0 - pow(-2.0 * t + 2.0, 2.0) / 2.0;
}
vec3 morphPos(float e) {  // straight path plus an arc, bent to a side picked by the point's phase
  vec3 d = pos1 - pos0;
  float L = length(d);
  if (L < 1e-5 || uArc == 0.0) return pos0 + d * e;
  vec3 n = d / L, s1 = normalize(cross(n, abs(n.y) < .9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), s2 = cross(n, s1);
  float a = phase * 6.2832;
  return pos0 + d * e + (cos(a) * s1 + sin(a) * s2) * (uArc * L * sin(3.14159 * e));
}`;

const DRIFT = `
uniform float uDrift, uFlow, uFlowScale, uFlowSpeed;
vec3 curlFlow(vec3 p, float t) {  // curl of A = (sin(y), sin(z), sin(x)) at two octaves: smooth, swirling, no clumping
  vec3 q = p * uFlowScale, r = vec3(q.y + q.z, q.z - q.x, q.x + q.y) * 1.9;
  vec3 f = -vec3(cos(q.z + t * .7), cos(q.x + t * .9), cos(q.y + t * .5));
  return f - .5 * vec3(cos(r.z - t * .6), cos(r.x + t * .8), cos(r.y - t * .4));
}
vec3 drift(vec3 p, float ph) {
  if (uDrift <= 0.0) return vec3(0);
  if (uFlow > .5) return uDrift * .03 * curlFlow(p, uTime * uFlowSpeed);
  return uDrift * 0.012 * vec3(sin(uTime * .7 + ph * 6.283), cos(uTime * .53 + ph * 9.1), sin(uTime * .61 + ph * 4.7));
}`;

export const VERT = `
attribute vec3 col0; attribute vec3 col1; attribute float focus; attribute float hid0; attribute float hid1;
uniform float uSize, uTime, uShimmer, uPx, uDim;
uniform float uFocusDist, uAperture, uFog, uFogStart;
uniform vec3 uFogCol;
varying vec3 vCol; varying float vA; varying float vPulse; varying float vBlur;
${MORPH}
${DRIFT}
${PULSE_GLSL}
void main() {
  float e = morphT();
  vec3 p = morphPos(e);
  vPulse = pulseAt(p);
  p += drift(p, phase);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float z = -mv.z;
  float coc = uAperture * abs(z - uFocusDist) / max(z, .05);  // depth of field: circle of confusion
  float grow = 1.0 + 6.0 * coc;
  vBlur = clamp(coc * 3.0, 0.0, 1.0);
  gl_PointSize = min(uSize * uPx * 2.5 / max(z, .25) * grow * (1.0 + .8 * vPulse), 64.0);
  if (mv.z > -.02) gl_PointSize = 0.0;  // behind or at the camera
  float fog = uFog > 0.0 ? 1.0 - exp(-uFog * max(z - uFocusDist * uFogStart, 0.0)) : 0.0;
  vec3 c = mix(col0, col1, e) * (1.0 + uShimmer * .45 * sin(uTime * 2.3 + phase * 40.0));
  vCol = mix(c, uFogCol, fog);
  vA = mix(uDim, 1.0, focus) * (1.0 - mix(hid0, hid1, e)) * (1.0 - .8 * fog) / max(grow * grow * .5 + .5, 1.0);
}`;

export const FRAG = `
uniform float uOpacity, uGlow, uEdge;
uniform vec3 uEdgeCol, uPulseCol;
varying vec3 vCol; varying float vA; varying float vPulse; varying float vBlur;
void main() {
  float r = length(gl_PointCoord - .5) * 2.0;
  if (r > 1.0) discard;
  float core = 1.0 - smoothstep(mix(.65, 0.0, vBlur), 1.0, r), halo = exp(-r * r * 3.0);
  float g = clamp(uGlow + vPulse, 0.0, 1.0), lit = clamp(vPulse, 0.0, 1.0);
  float a = min((core + g * halo * (1.0 - core)) * uOpacity * (1.0 + lit), 1.0) * vA;  // glow: a halo added outside the core
  float e = uEdge > 0.0 ? smoothstep(1.0 - uEdge - .06, 1.0 - uEdge, r) * (1.0 - vBlur) : 0.0;
  a = max(a, e * (1.0 - smoothstep(.94, 1.0, r)) * uOpacity * vA);
  vec3 c = mix(vCol * (1.0 + uGlow * .6), uPulseCol, lit * .7);  // a pulse pulls the point toward its colour
  gl_FragColor = vec4(mix(c, uEdgeCol, e * (1.0 - lit)), a);
}`;
