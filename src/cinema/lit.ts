import { INK, VERT } from '../ink/shader.ts';

/**
 * The same ink, filmed: a camera that can stand anywhere over the bath, rims that stand up and
 * catch light, focus that falls off with distance, waves where something landed and drops still
 * in the air. Colour stays flat and graphic; light only draws edges.
 */
export const MAX_BALLS = 18;
export const MAX_WAVES = 5;

export { VERT };

export const CINEMA_FRAG = `#version 300 es
${INK}
out vec4 o;
uniform vec4 uRect;
uniform vec3 uEye;
uniform mat3 uCam;
uniform float uLens;            // focal length, in screen heights
uniform vec4 uLook;             // relief, gloss, fog, vignette
uniform vec2 uFocus;            // distance in focus, how fast it is lost
uniform vec3 uFog;
uniform vec4 uBall[${MAX_BALLS}];     // centre, radius
uniform vec4 uBallInk[${MAX_BALLS}];  // three palette indices, spin
uniform int uBalls;
uniform vec4 uWave[${MAX_WAVES}];     // centre, age, height
uniform sampler2D uText;        // words printed on the water
uniform vec4 uTextAt;           // centre, width, height in ink units
uniform vec4 uTextInk;          // colour, opacity
uniform float uTextOver;        // 0 under the drops, 1 over them

// The light travels with the camera: always from the upper left, a little in front.
vec3 sun(){ return normalize(uCam * vec3(-.5, .6, -.625)); }

float textAt(vec2 p, vec2 dx, vec2 dy){
  if (uTextInk.a <= 0.) return 0.;
  vec2 uv = (p - uTextAt.xy) / uTextAt.zw + .5;
  if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) return 0.;
  return textureGrad(uText, uv, dx / uTextAt.zw, dy / uTextAt.zw).r * uTextInk.a;
}

// Colour of the ink, plus how the surface leans at its rims (in screen space).
vec4 inkLit(vec2 at, float blur, out vec2 lean){
  vec2 p = unstroke(at);
  vec2 dx = dFdx(p) * blur, dy = dFdy(p) * blur;
  vec3 acc = vec3(0.);
  float cover = 0., near = 1e3;
  lean = vec2(0.);
  if (uTextOver > .5) {
    float tx = textAt(p, dx, dy);
    acc += uTextInk.rgb * tx;
    cover += tx;
  }
  for (int i = uN - 1; i >= 0; i--) {
    vec4 d = uD[i];
    vec2 q = p - d.xy;
    float i2 = 1. / max(dot(q, q), 1e-9), m = d.z * i2;
    int tag = int(d.w);
    if (m < .06) { p = d.xy + q * (1. - m * (.5 + m * .125)); i -= tag >> 3; continue; }
    vec2 g = vec2(dot(q, dx), dot(q, dy));
    if (m < .28) i -= tag >> 3;
    else { if (tag > 7) d.z = uOwn[i >> 2][i & 3]; m = d.z * i2; }
    if (m > .4) {
      d.z = sqrt(d.z);
      float dist = 1. / sqrt(i2), gl = length(g) + 1e-9;
      near = min(near, abs(dist - d.z) / max(.02, d.z));
      float s = (1. / i2 - d.z * d.z) / (2. * gl);
      float size = d.z * dist / gl;
      float bevel = clamp(size * .13, 1.5, 34. * uRect.w / 1080.);
      lean += g / gl * (s > 0. ? -1. : 1.) * exp(-abs(s) / bevel) * (1. - cover);
      if (s < 4.) {
        float w = clamp(uVein.x * size, uVein.y, uVein.z);
        float line = (1. - smoothstep(w - .8, w + .8, abs(s))) * uTone.x * (1. - cover);
        acc += uPal[7] * line; cover += line;
        float fill = clamp(.5 - s, 0., 1.) * (1. - cover);
        acc += uPal[tag & 7] * mix(1. - uTone.y, 1., smoothstep(0., .30, near)) * fill; cover += fill;
        if (cover > .995) break;
      }
    }
    float k = sqrt(max(6e-4, 1. - m));
    vec2 b = q * (m * i2 / k);
    dx = k * dx + b * g.x;
    dy = k * dy + b * g.y;
    p = d.xy + q * k;
  }
  if (cover < .995 && uTextOver < .5) {
    float tx = textAt(p, dx, dy) * (1. - cover);
    acc += uTextInk.rgb * tx;
    cover += tx;
  }
  float water = (1. - cover) * uWater;
  acc += uPal[0] * water;
  return vec4(acc, cover + water);
}

// A window of light seen in a reflection; crisp, like a drawn highlight.
float panel(vec3 r, vec3 dir, vec2 size, float soft){
  float z = dot(r, dir);
  if (z <= 0.) return 0.;
  vec3 u = normalize(cross(vec3(0., 1., 0.), dir)), v = cross(dir, u);
  vec2 p = abs(vec2(dot(r, u), dot(r, v)) / z);
  vec2 e = smoothstep(size + soft, size - soft, p);
  return e.x * e.y;
}

vec4 ball(int i, vec3 from, vec3 rd, float px, float far, out float hit){
  vec4 b = uBall[i];
  hit = 1e5;
  vec3 oc = b.xyz - from;
  float t = dot(oc, rd);
  vec3 off = oc - rd * t;
  float d = dot(off, off), w = max(px * t * .75, 1e-5);
  if (t <= 0. || d > (b.w + w) * (b.w + w)) return vec4(0.);
  d = sqrt(d);
  float cov = smoothstep(b.w + w, b.w - w, d);
  hit = t - sqrt(max(0., b.w * b.w - d * d));
  if (hit > far) return vec4(0.);
  vec3 n = normalize(from + rd * hit - b.xyz);
  // Rings around a tilted axis, so each drop already carries a small painting.
  float a = uBallInk[i].w;
  vec3 axis = normalize(uCam * vec3(sin(a) * .55, .35 + .2 * cos(a * 1.3), -.8));
  vec3 a1 = normalize(cross(axis, vec3(.31, .2, .93))), a2 = cross(axis, a1);
  float c = acos(clamp(dot(n, axis), -1., 1.));
  c += .055 * sin(atan(dot(n, a1), dot(n, a2)) * 5. + a) * smoothstep(0., .5, c);
  float e = w / b.w * 1.3;
  vec3 k0 = uPal[int(uBallInk[i].x)], k1 = uPal[int(uBallInk[i].y)], k2 = uPal[int(uBallInk[i].z)];
  vec3 col = k2;
  col = mix(col, uPal[7], smoothstep(.15 - e, .15 + e, c));
  col = mix(col, k0, smoothstep(.2 - e, .2 + e, c));
  col = mix(col, k1, smoothstep(.36 - e, .36 + e, c));
  col = mix(col, k2, smoothstep(.56 - e, .56 + e, c));
  col = mix(col, uPal[7], smoothstep(.72 - e, .72 + e, c));
  col = mix(col, k0, smoothstep(.78 - e, .78 + e, c));
  float l = dot(n, sun());
  col *= mix(.56, 1., smoothstep(.1 - e, .1 + e, l));
  vec3 r = reflect(rd, n);
  col = mix(col, vec3(1., .99, .96), panel(r, normalize(uCam * vec3(-.5, .62, -.6)), vec2(.2, .3), .02) * .95);
  col = mix(col, uPal[7], smoothstep(b.w - w * 4., b.w - w * 2., d) * .9);
  return vec4(col, cov);
}

void main(){
  vec2 uv = (gl_FragCoord.xy - uRect.xy - .5 * uRect.zw) / uRect.w;
  vec3 rd = normalize(uCam * vec3(uv, uLens));
  float px = 1. / (uRect.w * uLens);
  float down = min(rd.z, -.004);
  float t = -uEye.z / down;
  vec2 p = uEye.xy + rd.xy * t;

  // Waves bend what is seen and how it shines.
  vec2 wave = vec2(0.);
  for (int i = 0; i < ${MAX_WAVES}; i++) {
    vec4 w = uWave[i];
    if (w.w <= 0.) continue;
    vec2 q = p - w.xy;
    float r = length(q), R = w.z * .62, band = (r - R) / (.05 + w.z * .06);
    float h = w.w * exp(-band * band) * cos(band * 4.2) / (1. + r * 3.);
    wave += q / max(r, 1e-4) * h;
  }
  vec2 lean;
  float coc = 1. + abs(1. - uFocus.x / t) * uFocus.y;
  vec4 c = inkLit(p - wave * .06, coc, lean);
  vec3 n = normalize(vec3(lean * uLook.x - wave * 2.2, 1.));
  vec3 L = sun();
  float l = dot(n, L) - L.z;
  c.rgb *= 1. + l * .95;
  // Flat ink stays flat: only what leans or moves catches the light.
  float tilt = smoothstep(.04, .3, length(n.xy));
  if (tilt > 0.) {
    vec3 r = reflect(rd, n);
    float shine = panel(r, normalize(vec3(-.36, .62, .7)), vec2(.16, .5), .05) + .5 * panel(r, normalize(vec3(.5, .72, .34)), vec2(.1, .2), .04);
    c.rgb += vec3(1., .97, .92) * shine * uLook.y * tilt * c.a;
  }

  // Drops in the air: their shade, and their image in the water below them
  float hit;
  vec3 from = vec3(p, 0.);
  vec3 rr = normalize(vec3(rd.xy + wave * 1.6, -down));
  float bare = 1. - smoothstep(.06, .3, dot(abs(c.rgb - uPal[0]), vec3(1.)));
  for (int i = 0; i < uBalls; i++) {
    vec4 m = ball(i, from, rr, px * 3., 1e4, hit);
    if (m.a > 0.) c.rgb = mix(c.rgb, m.rgb * .6, m.a * (.16 + .42 * bare) * smoothstep(1.5, .0, hit));
    vec4 b = uBall[i];
    vec2 q = p - b.xy - vec2(.3, -.36) * b.z * .3;
    float x = dot(q, q) / (b.w * b.w * (.8 + max(0., b.z) * 4.));
    if (x < 9. && b.z >= 0.) c.rgb *= 1. - .42 * exp(-x) / (1. + b.z * 2.);
  }
  if (uLook.z > 0.) {
    float haze = 1. - exp(-max(0., t - 1.2) * uLook.z);
    haze = max(haze, smoothstep(-.03, -.004, rd.z) * step(.001, uLook.z));
    c = mix(c, vec4(uFog, 1.), haze);
  }
  float nearT = rd.z < -.004 ? t : 1e4;
  for (int i = 0; i < uBalls; i++) {
    vec4 b = ball(i, uEye, rd, px * (1. + abs(1. - uFocus.x / max(.01, length(uBall[i].xyz - uEye))) * uFocus.y * 1.4), nearT, hit);
    if (b.a > 0.) { c.rgb = mix(c.rgb, b.rgb, b.a); c.a = max(c.a, b.a); if (b.a > .9) nearT = hit; }
  }
  c.rgb *= 1. - uLook.w * dot(uv, uv);
  c.rgb += (hash(gl_FragCoord.xy + fract(uTime) * 17.) - .5) * uTone.z * c.a;
  o = c;
}`;
