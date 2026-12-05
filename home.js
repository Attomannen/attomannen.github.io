// The landing page's material ball: a sphere shaded with procedural PBR materials in a
// fragment shader (WebGL 1, no libraries), its channels viewable one by one as in a texture
// painter. It draws only while on screen, holds still under Reduce Motion, and leaves the
// app icon in its place where WebGL isn't there. It starts once the page has loaded and its
// shader is compiled off the main thread where the browser can, and it's kept cheap: the
// height's slope comes from screen derivatives (one material evaluation a pixel, not four),
// the outgoing material is only evaluated during a sweep, at most 1.5 pixels per CSS pixel
// and 30 frames a second. Drawn at full cost, slower GPUs fell behind, the page stalled with
// them and the ball showed bands of different frames.
(() => {
  const canvas = document.getElementById('ball');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const gl = canvas && canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) {
    if (canvas) { canvas.hidden = true; document.querySelector('.ball-fallback').hidden = false; }
    document.querySelectorAll('.toggles, .viewport figcaption').forEach(el => el.hidden = true);
    return;
  }

  const vertex = `attribute vec2 p; varying vec2 uv; void main(){ uv = p; gl_Position = vec4(p, 0., 1.); }`;
  const derivatives = !!gl.getExtension('OES_standard_derivatives');
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const fragment = (derivatives ? '#extension GL_OES_standard_derivatives : enable\n#define DERIVATIVES\n' : '') + `
precision highp float;
varying vec2 uv;
uniform float uTime, uMat, uPrevMat, uBlend, uView, uPixel;
uniform vec3 uLight;
uniform float uSpin;

// A hash without sin: sin of large numbers is imprecise on some GPUs.
float hash(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++){ s += a * noise(p); p = p * 2.03 + 11.7; a *= .5; } return s; }
// Distance to the nearest cell border, and the cell's own random value (stones).
vec2 cells(vec3 p){
  vec3 i = floor(p), f = fract(p); float d1 = 8., d2 = 8.; float id = 0.;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    vec3 g = vec3(x, y, z); vec3 o = vec3(hash(i + g), hash(i + g + 7.1), hash(i + g + 3.3));
    float d = length(g + o - f);
    if (d < d1){ d2 = d1; d1 = d; id = hash(i + g + 19.7); } else if (d < d2) d2 = d;
  }
  return vec2(d2 - d1, id);
}

// One material at a point: base color, roughness, metallic, height.
void material(float m, vec3 q, out vec3 base, out float rough, out float metal, out float h){
  if (m < .5){            // rusted iron
    float r = fbm(q * 2.4) + .35 * fbm(q * 9.);
    float rust = smoothstep(.6, .74, r);
    vec3 iron = vec3(.29, .3, .32) * (.85 + .3 * fbm(q * 30.));
    vec3 rc = mix(vec3(.26, .08, .03), vec3(.62, .28, .1), smoothstep(.3, .75, fbm(q * 14.))) * (.7 + .5 * fbm(q * 40.));
    base = mix(iron, rc, rust); metal = 1. - rust; rough = mix(.32 + .2 * fbm(q * 20.), .88, rust);
    h = rust * (.6 + .4 * fbm(q * 18.)) - .25 * smoothstep(.75, .9, fbm(q * 26.));
  } else if (m < 1.5){    // painted wood, the paint chipped off where it wore
    vec3 w = q * vec3(1., 5., 5.);
    float ring = fract(length(q.yz) * 7. + fbm(w) * 1.6);
    float grain = smoothstep(.0, .5, ring) * smoothstep(1., .55, ring);
    vec3 wood = mix(vec3(.36, .2, .1), vec3(.62, .42, .24), grain) * (.85 + .25 * noise(q * vec3(2., 60., 60.)));
    float chip = smoothstep(.66, .7, fbm(q * 3.2 + 4.) + .25 * fbm(q * 14.));
    vec3 paint = vec3(.06, .22, .24) * (.85 + .3 * fbm(q * 6.));
    base = mix(paint, wood, chip); metal = 0.; rough = mix(.62, .82, chip);
    h = (1. - chip) * .7 + chip * grain * .25;
  } else if (m < 2.5){    // worn gold, fine scratches running round it
    float s = noise(vec3(q.x * 2., q.y * 140. + fbm(q * 3.) * 30., q.z * 2.));
    float scratch = smoothstep(.72, .95, s) * smoothstep(.3, .7, fbm(q * 4.));
    float dirt = smoothstep(.55, .8, fbm(q * 3. + 9.));
    base = mix(vec3(1., .71, .29), vec3(.42, .28, .1), dirt * .8); metal = 1.;
    rough = clamp(.16 + .35 * scratch + .4 * dirt, 0., 1.);
    h = .35 * fbm(q * 3.5) - .3 * scratch;
  } else {                // stones with sunk joints
    vec2 c = cells(q * 4.4);
    float joint = 1. - smoothstep(.03, .12, c.x);
    vec3 stone = mix(vec3(.2, .19, .17), vec3(.42, .38, .32), c.y) * (.7 + .5 * fbm(q * 12.));
    base = mix(stone, vec3(.12, .11, .1), joint); metal = 0.; rough = mix(.82, .95, joint);
    h = (1. - joint) * (.6 + .25 * fbm(q * 9.)) + smoothstep(.12, .5, c.x) * .3;
  }
}
void blended(vec3 q, out vec3 base, out float rough, out float metal, out float h){
  material(uMat, q, base, rough, metal, h);
  if (uBlend >= 1.) return;
  vec3 b0; float r0, m0, h0; material(uPrevMat, q, b0, r0, m0, h0);
  // The new material sweeps in from below, like a mask growing.
  float edge = uBlend * 2.6 - 1.3;
  float t = 1. - smoothstep(edge - .08, edge + .08, q.y + .3 * fbm(q * 4.) - .15);
  base = mix(b0, base, t); rough = mix(r0, rough, t); metal = mix(m0, metal, t); h = mix(h0, h, t);
}
#ifndef DERIVATIVES
float heightAt(vec3 q){ vec3 b; float r, m, h; blended(q, b, r, m, h); return h; }
#endif

mat3 rotY(float a){ float c = cos(a), s = sin(a); return mat3(c, 0, -s, 0, 1, 0, s, 0, c); }
vec3 env(vec3 r, float rough){
  vec3 sky = mix(vec3(.05, .05, .06), vec3(.55, .58, .64), smoothstep(-.3, .9, r.y));
  sky += vec3(1., .72, .45) * pow(max(dot(r, normalize(vec3(.7, .5, .5))), 0.), mix(60., 3., rough)) * mix(2.2, .4, rough);
  sky += vec3(.5, .55, 1.) * pow(max(dot(r, normalize(vec3(-.8, .2, -.3))), 0.), mix(40., 3., rough)) * .5;
  return sky;
}

void main(){
  vec3 ro = vec3(0., 0., 3.1), rd = normalize(vec3(uv * .42, -1.));
  float b = dot(ro, rd), c = dot(ro, ro) - 1.;
  float disc = b * b - c;
  // A soft edge one pixel wide instead of a jagged one.
  float edge = clamp(disc / (uPixel * 1.6), 0., 1.);
  if (disc <= 0.) { gl_FragColor = vec4(0.); return; }
  float t = -b - sqrt(disc);
  vec3 p = ro + rd * t, n = normalize(p);

  mat3 R = rotY(uSpin);             // world → object
  vec3 q = R * p, nq = R * n;
  vec3 base; float rough, metal, h; blended(q, base, rough, metal, h);

  // Height into the normal: the height's slope across the surface tilts it.
#ifdef DERIVATIVES
  // The surface gradient from screen derivatives (Mikkelsen's bump mapping).
  vec3 dpx = dFdx(q), dpy = dFdy(q);
  vec3 r1 = cross(dpy, nq), r2 = cross(nq, dpx);
  float det = dot(dpx, r1);
  vec3 g = abs(det) > 1e-12 ? (dFdx(h) * r1 + dFdy(h) * r2) / det : vec3(0.);
#else
  float e = .004;
  vec3 g = vec3(heightAt(q + vec3(e,0,0)) - h, heightAt(q + vec3(0,e,0)) - h, heightAt(q + vec3(0,0,e)) - h) / e;
#endif
  g -= dot(g, nq) * nq;
  vec3 nb = normalize(nq - g * .018);

  vec3 V = R * -rd, L = normalize(R * uLight), H = normalize(L + V);
  float NdL = max(dot(nb, L), 0.), NdV = max(dot(nb, V), .001), NdH = max(dot(nb, H), 0.), VdH = max(dot(V, H), 0.);
  float a = max(rough * rough, .002), a2 = a * a;
  float D = a2 / (3.14159 * pow(NdH * NdH * (a2 - 1.) + 1., 2.));
  float k = (rough + 1.) * (rough + 1.) / 8.;
  float G = NdL / (NdL * (1. - k) + k) * NdV / (NdV * (1. - k) + k);
  vec3 F0 = mix(vec3(.04), base, metal);
  vec3 F = F0 + (1. - F0) * pow(1. - VdH, 5.);
  vec3 spec = D * G * F / (4. * NdL * NdV + .001);
  vec3 diff = (1. - metal) * base / 3.14159;
  vec3 col = (diff * (1. - F) + spec) * NdL * vec3(2.8, 2.6, 2.35);
  vec3 Fe = F0 + (max(vec3(1. - rough), F0) - F0) * pow(1. - NdV, 5.);
  float ao = .55 + .45 * clamp(h + .4, 0., 1.);
  col += (env(nb, 1.) * diff * 1.3 + env(reflect(-V, nb), rough) * Fe * 1.2) * ao;
  col = clamp((col * (2.51 * col + .03)) / (col * (2.43 * col + .59) + .14), 0., 1.);
  col = pow(col, vec3(1. / 2.2));

  if (uView > .5 && uView < 1.5) col = pow(base, vec3(1. / 2.2));
  else if (uView > 1.5 && uView < 2.5) col = vec3(rough);
  else if (uView > 2.5 && uView < 3.5) col = vec3(metal);
  else if (uView > 3.5) col = nb * .5 + .5;
  gl_FragColor = vec4(col * edge, edge);
}`;

  function fallBack(err) {
    console.warn(err); canvas.hidden = true; document.querySelector('.ball-fallback').hidden = false;
    document.querySelectorAll('.toggles, .viewport figcaption').forEach(el => el.hidden = true);
  }
  // Start after the page has loaded, so text and pictures come first.
  const start = () => (window.requestIdleCallback || setTimeout)(compile, { timeout: 1500 });
  if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });

  let program, vs, fs;
  function compile() {
    vs = gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(vs, vertex); gl.compileShader(vs);
    fs = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(fs, fragment); gl.compileShader(fs);
    program = gl.createProgram(); gl.attachShader(program, vs); gl.attachShader(program, fs);
    gl.linkProgram(program);
    // With parallel compiling, asking for the status before it's done would block: wait for it.
    const poll = () => {
      if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return setTimeout(poll, 50);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        return fallBack(gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(program));
      }
      setup();
    };
    poll();
  }

  let U, ready = false;
  function setup() {
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u = name => gl.getUniformLocation(program, name);
  U = { time: u('uTime'), mat: u('uMat'), prev: u('uPrevMat'), blend: u('uBlend'), view: u('uView'),
              pixel: u('uPixel'), light: u('uLight'), spin: u('uSpin') };
  ready = true; canvas.classList.add('ready'); dirty = true; wake();
  }

  const state = { mat: 0, prev: 0, blendStart: -1, view: 0, spin: .6, light: [.6, .55, .75], target: [.6, .55, .75] };
  let visible = true, frame = 0, last = performance.now(), dirty = true, drawn = 0;

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const size = Math.round(canvas.clientWidth * dpr);
    if (size && canvas.width !== size) { canvas.width = canvas.height = size; dirty = true; }
  }

  function draw(now) {
    frame = 0;
    // 30 frames a second is plenty for a slow turn.
    if (now - drawn < 31 && !dirty) { frame = requestAnimationFrame(draw); return; }
    drawn = now;
    const dt = Math.min((now - last) / 1000, .1); last = now;
    if (!still) state.spin += dt * .25;
    for (let i = 0; i < 3; i++) state.light[i] += (state.target[i] - state.light[i]) * Math.min(dt * 6, 1);
    let blend = 1;
    if (state.blendStart >= 0) {
      blend = still ? 1 : Math.min((now - state.blendStart) / 900, 1);
      if (blend >= 1) { state.blendStart = -1; state.prev = state.mat; }
    }
    resize();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(U.time, now / 1000);
    gl.uniform1f(U.mat, state.mat); gl.uniform1f(U.prev, state.prev); gl.uniform1f(U.blend, blend);
    gl.uniform1f(U.view, state.view); gl.uniform1f(U.pixel, 2 * .42 / canvas.height * 3.1 * 2);
    gl.uniform3fv(U.light, normalize(state.light)); gl.uniform1f(U.spin, state.spin);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    dirty = false;
    const settling = state.blendStart >= 0 || Math.abs(state.target[0] - state.light[0]) + Math.abs(state.target[1] - state.light[1]) > .002;
    if (visible && (!still || settling || dirty)) frame = requestAnimationFrame(draw);
  }
  const normalize = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
  const wake = () => { if (ready && !frame && visible) { last = performance.now(); frame = requestAnimationFrame(draw); } };

  // The light follows the pointer over the hero; touches on the ball move it too.
  const hero = document.querySelector('.intro');
  hero.addEventListener('pointermove', e => {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    const y = -(e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    state.target = [Math.max(-1.6, Math.min(1.6, x)), Math.max(-1.6, Math.min(1.6, y)), .9];
    wake();
  });

  function press(group, attr, set) {
    group.addEventListener('click', e => {
      const btn = e.target.closest('button'); if (!btn) return;
      group.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      set(Number(btn.dataset[attr])); wake();
    });
  }
  press(document.querySelector('[data-group=mat]'), 'mat', m => {
    if (m === state.mat) return;
    // Switched again mid-sweep: start from whichever material covers more of the sphere.
    const now = performance.now();
    if (state.blendStart < 0 || now - state.blendStart > 450) state.prev = state.mat;
    state.mat = m; state.blendStart = now;
  });
  press(document.querySelector('[data-group=view]'), 'view', v => { state.view = v; dirty = true; });

  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) { dirty = true; wake(); } }).observe(canvas);
  addEventListener('resize', () => { dirty = true; wake(); });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); visible = false; });
  wake();
})();
