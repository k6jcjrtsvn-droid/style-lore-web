/* The figure, alive.

   Everything the figure does between rebuilds happens here, and all of
   it happens on the GPU. A rebuild is about a second: a breath is not.
   So nothing in this file touches a vertex buffer -- the deformations
   are written into the vertex shader of every material the figure
   wears, driven by a handful of uniforms that one object owns, and a
   frame costs the cost of setting nine numbers.

   The three deformations that are purely geometric -- the head turning
   on the neck, the chest rising, an arm lifting -- need no per-vertex
   data at all. Where a vertex sits already says what it is: above the
   jaw it is head, near the sternum it is chest, out along the arm axis
   past the shoulder it is arm. Working that out in the shader from
   `position` rather than baking three attributes means the same code
   deforms the skin, every garment, the shoes and the outline hulls
   without any of them having to carry anything, and a garment cut after
   the masks were computed cannot disagree with the body under it.

   Expressions are the exception, because a smile is not a function of
   where a vertex is. Those are baked: three vec3 attributes holding the
   offset to a blink, a smile and a wide-eyed look, and three weights to
   mix them. They go on the skin and nowhere else. */

/* The uniform block every material shares. One object, handed to every
   onBeforeCompile, so one write moves the whole figure. */
export function makeDeform(THREE){
  const U = {
    uBreath: { value: 0 },                         // 0..1 through the breath
    uHeadA:  { value: new THREE.Vector2(0, 0) },   // yaw, pitch
    uNeck:   { value: new THREE.Vector3(0, 0, 0) },// the pivot it turns about
    uNeckY:  { value: new THREE.Vector2(0, 1) },   // where the neck becomes head
    uChestC: { value: new THREE.Vector3(0, 0, 0) },
    uChestR: { value: new THREE.Vector2(1, 0) },   // falloff, lift
    uArmA:   { value: new THREE.Vector2(0, 0) },   // shoulder: -x side, +x side
    uElbA:   { value: new THREE.Vector2(0, 0) },   // elbow:    -x side, +x side
    uElL:    { value: new THREE.Vector3(0, 0, 0) },
    uElR:    { value: new THREE.Vector3(0, 0, 0) },
    uShL:    { value: new THREE.Vector3(0, 0, 0) },
    uShR:    { value: new THREE.Vector3(0, 0, 0) },
    uArmD:   { value: new THREE.Vector3(1, 0, 0) },// arm axis, +x side
    uArmT:   { value: new THREE.Vector2(0, 1) },   // along-arm ramp
    uArmR:   { value: new THREE.Vector2(1, 2) },   // how far off the axis counts
    uExpr:   { value: new THREE.Vector3(0, 0, 0) },// blink, smile, wide
  };

  const DECL = [
    'uniform float uBreath;',
    'uniform vec2 uHeadA;  uniform vec3 uNeck; uniform vec2 uNeckY;',
    'uniform vec3 uChestC; uniform vec2 uChestR;',
    'uniform vec2 uArmA;   uniform vec3 uShL;  uniform vec3 uShR;',
    'uniform vec2 uElbA;   uniform vec3 uElL;  uniform vec3 uElR;',
    'uniform vec3 uArmD;   uniform vec2 uArmT; uniform vec2 uArmR;',
    '#ifdef LORE_EXPR',
    'uniform vec3 uExpr; attribute vec3 aBlink; attribute vec3 aSmile; attribute vec3 aWide;',
    '#endif',
    /* aArm is the relaxed arm weight that the posing code uses, signed
       by side: positive is the +x arm. It is baked rather than worked
       out here, because a weight derived from the distance to the arm's
       axis has a cliff wherever the flank comes close to the hanging
       arm, and the first wave built on one of those swung the whole
       torso and the shirt on it through the arc. */
    '#ifdef LORE_ARM',
    // x: the shoulder weight, signed by side. y: how much of it is
    // beyond the elbow. One attribute rather than two, because the
    // second bone needs the first one's side anyway.
    'attribute vec2 aArm;',
    '#endif',
    'vec3 loreSpin(vec3 q, float a, int axis){',
    '  float c = cos(a), s = sin(a);',
    '  if(axis == 0) return vec3(q.x * c + q.z * s, q.y, -q.x * s + q.z * c);',  // yaw
    '  if(axis == 1) return vec3(q.x, q.y * c - q.z * s, q.y * s + q.z * c);',   // pitch
    '  return vec3(q.x * c - q.y * s, q.x * s + q.y * c, q.z);',                 // roll
    '}',
  ].join('\n');

  // the position half: expressions, then breath, then arm, then head
  const POS = [
    '#ifdef LORE_EXPR',
    '  transformed += aBlink * uExpr.x + aSmile * uExpr.y + aWide * uExpr.z;',
    '#endif',
    '{',
    '  vec3 d = (transformed - uChestC) / max(uChestR.x, 1e-4);',
    '  float cw = exp(-dot(d, d));',
    '  transformed.xz += (transformed.xz - uChestC.xz) * (uBreath * 0.055 * cw);',
    '  transformed.y  += uBreath * uChestR.y * cw;',
    '}',
    '#ifdef LORE_ARM',
    'if(aArm.x != 0.0){',
    '  bool pos = aArm.x > 0.0;',
    /* Elbow first, shoulder second. That is the chain: the forearm
       turns in the upper arm's frame, so composing it the other way
       round would hinge the hand about a shoulder that had already
       moved and send it somewhere else entirely. */
    '  if(aArm.y > 0.001 && (uElbA.x != 0.0 || uElbA.y != 0.0)){',
    '    vec3 E = pos ? uElR : uElL;',
    '    transformed = E + loreSpin(transformed - E, (pos ? uElbA.y : uElbA.x) * aArm.y, 2);',
    '  }',
    '  if(uArmA.x != 0.0 || uArmA.y != 0.0){',
    '    vec3 S = pos ? uShR : uShL;',
    '    transformed = S + loreSpin(transformed - S, (pos ? uArmA.y : uArmA.x) * abs(aArm.x), 2);',
    '  }',
    '}',
    '#endif',
    '{',
    '  float hw = smoothstep(uNeckY.x, uNeckY.y, transformed.y);',
    '  if(hw > 0.001){',
    '    vec3 q = transformed - uNeck;',
    '    q = loreSpin(q, uHeadA.x * hw, 0);',
    '    q = loreSpin(q, uHeadA.y * hw, 1);',
    '    transformed = uNeck + q;',
    '  }',
    '}',
  ].join('\n');

  /* The normal gets the rotations and not the swelling. A chest that
     rises by a twentieth is a normal that turns by a fraction of a
     degree; a head that turns by twenty is a head whose every normal is
     twenty degrees wrong, and that reads as the face going flat and
     then lighting up again as it comes back. */
  const NRM = [
    '#ifdef LORE_ARM',
    'if(aArm.x != 0.0){',
    '  bool pos = aArm.x > 0.0;',
    '  if(aArm.y > 0.001)',
    '    objectNormal = loreSpin(objectNormal, (pos ? uElbA.y : uElbA.x) * aArm.y, 2);',
    '  objectNormal = loreSpin(objectNormal, (pos ? uArmA.y : uArmA.x) * abs(aArm.x), 2);',
    '}',
    '#endif',
    '{',
    '  float hw = smoothstep(uNeckY.x, uNeckY.y, position.y);',
    '  if(hw > 0.001){',
    '    objectNormal = loreSpin(objectNormal, uHeadA.x * hw, 0);',
    '    objectNormal = loreSpin(objectNormal, uHeadA.y * hw, 1);',
    '  }',
    '}',
  ].join('\n');

  /* Patch one material. `expr` says whether this part carries the baked
     expression attributes -- only the skin does, and declaring them on a
     garment would make three.js look for an attribute that is not there. */
  function attach(m, expr, arm){
    const prev = m.onBeforeCompile;
    const prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = sh => {
      if(prev) prev(sh);
      for(const k in U) sh.uniforms[k] = U[k];
      sh.vertexShader = (expr ? '#define LORE_EXPR\n' : '') +
                        (arm  ? '#define LORE_ARM\n'  : '') + sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + DECL)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + NRM)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + POS);
    };
    /* .call(this), because three.js's own default cache key reads
       this.onBeforeCompile and a detached function has no this. */
    m.customProgramCacheKey = function(){
      return (prevKey ? prevKey.call(this) : '') + '|lore' + (expr ? 'E' : '') + (arm ? 'A' : '');
    };
    return m;
  }

  return { uniforms: U, attach };
}


/* ------------------------------------------------------------- idle

   What a person looks like when they are not doing anything. Breath,
   a slow shift of weight, blinks at irregular intervals, and a head
   that drifts when there is nothing to look at and turns when there is.

   Every channel is a target and a spring, never a jump: a head that
   snaps to the cursor is a turret. */
export function Idle(){
  const S = {
    breath: 0, bPhase: 0,
    sway: 0, swayPhase: Math.random() * 6.28,
    headX: 0, headY: 0, tgtX: 0, tgtY: 0,
    eyeX: 0, eyeY: 0,
    blink: 0, blinkAt: 1.2 + Math.random() * 2.4, blinkT: -1,
    /* Nobody's face is at zero. A resting mouth with the corners
       exactly level reads as sullen, which is why every animated
       character is drawn with a trace of a smile even in repose. */
    rest: 0.30, smile: 0.30, smileTgt: 0.30,
    wide: 0, wideTgt: 0,
    armL: 0, armR: 0, elbL: 0, elbR: 0, waveT: -1,
    t: 0, wanderAt: 2.5, look: null, browLift: 0,
  };

  /* Ease toward a value with a half-life rather than a fixed step, so
     the motion is the same whatever the frame rate. */
  const ease = (a, b, half, dt) => a + (b - a) * (1 - Math.pow(0.5, dt / half));

  /* Breath is not a sine. Breathing in is quicker than breathing out,
     and there is a pause at the bottom; a sine makes a figure look like
     it is being inflated. */
  function breathCurve(u){
    if(u < 0.34) return Math.sin((u / 0.34) * Math.PI * 0.5);
    if(u < 0.80) return Math.cos(((u - 0.34) / 0.46) * Math.PI * 0.5);
    return 0;
  }

  S.step = function(dt){
    dt = Math.max(0, Math.min(0.1, dt));
    S.t += dt;

    S.bPhase = (S.bPhase + dt / 4.1) % 1;          // about fourteen a minute
    S.breath = breathCurve(S.bPhase);

    S.swayPhase += dt * 0.37;
    S.sway = Math.sin(S.swayPhase) * 0.55 + Math.sin(S.swayPhase * 0.41 + 1.1) * 0.45;

    // ---- where she is looking
    if(S.look){
      S.tgtX = S.look[0]; S.tgtY = S.look[1];
      S.wanderAt = S.t + 1.8;
    } else if(S.t > S.wanderAt){
      // a slow wander, never far, and never exactly where it was
      S.tgtX = (Math.random() - 0.5) * 0.55;
      S.tgtY = (Math.random() - 0.5) * 0.30;
      S.wanderAt = S.t + 2.2 + Math.random() * 3.4;
    }
    S.headX = ease(S.headX, S.tgtX * 0.40, 0.34, dt);
    S.headY = ease(S.headY, S.tgtY * 0.22, 0.34, dt);
    /* The eyes arrive before the head does. They always do -- it is one
       of the few bits of human motion everyone can spot being wrong. */
    S.eyeX = ease(S.eyeX, S.tgtX * 0.52 - S.headX, 0.09, dt);
    S.eyeY = ease(S.eyeY, S.tgtY * 0.34 - S.headY, 0.09, dt);

    // ---- blinking
    if(S.blinkT < 0 && S.t > S.blinkAt){ S.blinkT = 0; }
    if(S.blinkT >= 0){
      S.blinkT += dt;
      const DOWN = 0.075, HOLD = 0.035, UP = 0.115;
      if(S.blinkT < DOWN) S.blink = S.blinkT / DOWN;
      else if(S.blinkT < DOWN + HOLD) S.blink = 1;
      else if(S.blinkT < DOWN + HOLD + UP) S.blink = 1 - (S.blinkT - DOWN - HOLD) / UP;
      else {
        S.blink = 0; S.blinkT = -1;
        // people blink in bursts, not on a metronome
        S.blinkAt = S.t + (Math.random() < 0.22 ? 0.25 + Math.random() * 0.4
                                                : 2.0 + Math.random() * 4.5);
      }
    }

    S.smile = ease(S.smile, S.smileTgt, 0.13, dt);
    S.wide  = ease(S.wide,  S.wideTgt,  0.11, dt);
    S.browLift = S.wide * 0.9 + S.smile * 0.18;

    // ---- the wave, a one-shot
    if(S.waveT >= 0){
      S.waveT += dt;
      const T = 2.05;
      if(S.waveT >= T){ S.waveT = -1; S.armR = 0; S.elbR = 0; }
      else {
        const u = S.waveT / T;
        // up over the first fifth, four waves, down over the last fifth
        const lift = u < 0.20 ? smoothUnit(u / 0.20)
                   : u > 0.80 ? smoothUnit((1 - u) / 0.20) : 1;
        /* The shoulder does almost nothing and the elbow does the work.
           That is both how a wave actually looks and the only way this
           one is safe: the shoulder is where the sleeve is, and a
           fitted tee's armhole stops stretching and starts opening past
           about thirty degrees, while the elbow is bare skin and can
           hinge as far as an elbow hinges. */
        S.armR = lift * -0.46;
        S.elbR = lift * (2.26 + Math.sin(u * Math.PI * 2 * 4.2) * 0.22);
      }
    }
    return S;
  };

  S.lookAt = (x, y) => { S.look = (x == null) ? null : [clamp(x), clamp(y)]; };
  S.express = (name) => {
    S.smileTgt = name === 'smile' ? 0.62 : name === 'grin' ? 1
               : name === 'wide' ? 0.30 : name === 'flat' ? 0 : S.rest;
    S.wideTgt  = name === 'wide' ? 1 : name === 'grin' ? 0.22 : 0;
  };
  S.wave = () => { if(S.waveT < 0) S.waveT = 0; };
  S.poke = () => {
    S.wave();
    const back = S.smileTgt;
    S.smileTgt = Math.max(S.smileTgt, 0.88);
    // she looks up at whoever did it, and blinks once
    S.look = null; S.tgtX = 0; S.tgtY = -0.12; S.wanderAt = S.t + 2.2;
    if(S.blinkT < 0) S.blinkAt = S.t + 0.22;
    setTimeout(() => { S.smileTgt = back; }, 1900);
  };
  return S;
}

function clamp(v){ return Math.max(-1, Math.min(1, v)); }
function smoothUnit(t){ t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }


/* The morph targets each expression is made of. They are MakeHuman
   anatomy targets, not expression targets -- this base mesh has no
   expression set -- so a smile is assembled out of the corners of the
   mouth going up, the mouth widening and the cheeks filling, which is
   what a smile is anyway. */
export const EXPR = {
  blink: [['eyes/l-eye-height1-decr', 1], ['eyes/r-eye-height1-decr', 1],
          ['eyes/l-eye-height2-decr', 1], ['eyes/r-eye-height2-decr', 1],
          ['eyes/l-eye-height3-decr', 1], ['eyes/r-eye-height3-decr', 1],
          ['eyes/l-eye-eyefold-down', .35], ['eyes/r-eye-eyefold-down', .35]],
  smile: [['mouth/mouth-angles-up', 1], ['mouth/mouth-scale-horiz-incr', .42],
          ['mouth/mouth-laugh-lines-out', .55], ['mouth/mouth-dimples-out', .40],
          ['cheek/l-cheek-volume-incr', .34], ['cheek/r-cheek-volume-incr', .34],
          ['cheek/l-cheek-trans-up', .30], ['cheek/r-cheek-trans-up', .30],
          ['eyes/l-eye-height1-decr', .22], ['eyes/r-eye-height1-decr', .22],
          ['mouth/mouth-lowerlip-ext-up', .25]],
  wide:  [['eyes/l-eye-height2-incr', 1], ['eyes/r-eye-height2-incr', 1],
          ['eyes/l-eye-height1-incr', .70], ['eyes/r-eye-height1-incr', .70],
          ['eyes/l-eye-height3-incr', .70], ['eyes/r-eye-height3-incr', .70],
          ['eyebrows/eyebrows-trans-up', 1], ['mouth/mouth-scale-vert-incr', .45],
          ['forehead/forehead-scale-vert-incr', .20]],
};
