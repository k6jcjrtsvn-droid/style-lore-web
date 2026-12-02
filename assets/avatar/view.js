/* The 3D figure, mounted on a canvas.

   Everything heavy lives behind this module: three.js, the base bundle
   and the skin maps are about 3.7 MB together, and none of it is fetched
   until someone actually opens the 3D view. The app's own 2D figure is
   untouched and is still what the feed, the profile and Lorey use. */
import * as THREE from '../three.module.js';
import { loadBase, applyMix, groupCentre, styliseHead, shapeFor, sliderMix, MACRO_NEUTRAL,
         warp, toonBlobs }
  from './avatar.js';
import { makeBody, armsDown, armWeights, bodyNormals, refine, obscurance, relaxScalar,
         buildOcclusionGrid, sampleOcclusion } from './body.js';
import { top as mkTop, bottoms as mkBottom, skirt as mkSkirt, shoes as mkShoes }
  from './wardrobe.js';
import { scalp, buildHair, buildBrows, buildLashes, capFront, shellFor } from './hairgen.js';
import { makeDeform, Idle, EXPR } from './anim.js';
import { studioEnv } from './env.js';

/* The app's catalogue is not the pipeline's catalogue -- the drawn
   wardrobe has styles the mesh has no pattern for, and the other way
   round. These are the joins, in one place, so a style that has no 3D
   equivalent falls back to its nearest neighbour rather than vanishing. */
const HAIR = { short:'short', crop:'crop', bob:'bob', long:'long', curls:'curls',
               coils:'curls', updo:'crop', braids:'long', wavy:'wavy', bald:null };
const TOP  = { tee:'tee', blouse:'long-sleeve', sweater:'long-sleeve', tank:'tank',
               shirt:'long-sleeve', crop:'crop' };
const BOTTOM = { jeans:'leggings', trousers:'trousers', shorts:'shorts',
                 leggings:'leggings', capri:'capri' };
const SKIRT  = { skirt:'a-line', maxi:'maxi' };
const SHOE = { flats:'flat', heels:'pump', boots:'ankle-boot', sneakers:'sneaker',
               sandals:'sandal', loafers:'flat' };
const SKIN = { s1:[.97,.87,.80], s2:[.95,.80,.67], s3:[.90,.72,.56], s4:[.82,.60,.44],
               s5:[.66,.45,.32], s6:[.50,.33,.23], s7:[.36,.23,.16], s8:[.25,.16,.11] };
/* Flat skin needs its own palette.

   Those are LINEAR albedos, chosen so that a physical shader with
   scattering, a bounce and tone mapping on top of them lands on skin.
   A flat two-tone fill has none of that, so they land on mud -- and
   trying to rescue one by raising its HSL lightness in linear space
   only washes the colour out, which is how a warm mid-brown became
   grey. These are the sRGB colours a flat fill should actually BE,
   chosen as colours rather than derived from the others. */
const SKIN_FLAT = { s1:0xfbddc8, s2:0xf6cbac, s3:0xeeb188, s4:0xd9946a,
                    s5:0xb06f45, s6:0x8c5433, s7:0x653a25, s8:0x4a2a1b };
const HAIRC = { h1:0x1b1109, h2:0x2e1a0d, h3:0x5c3a1e, h4:0x7f5830, h5:0xa8834a,
                h6:0xc9a96c, h7:0x6e2310, h8:0x3a3a44, h9:0x9a9a9a, h10:0xd8d2c8,
                h11:0x8c4a7a, h12:0x3f5f8c };
/* And flat hair, for the same reason as SKIN_FLAT and by the same
   mistake first: lightening 0x2e1a0d toward white to stop it crushing
   to black turned it GREY, because a lerp toward white takes the
   saturation with it. Lighter AND still brown means choosing the
   colour, not adjusting the other one. */
const HAIR_FLAT = { h1:0x2b211c, h2:0x4a2f1d, h3:0x76491f, h4:0x9a6736,
                    h5:0xc0914c, h6:0xdcbd7c, h7:0xa84a22, h8:0x3f4254,
                    h9:0xadadad, h10:0xe4ded2, h11:0x9b5186, h12:0x4a6a9c };
const GARMC = { c1:0x2A2622, c2:0x4A4F5C, c3:0x3E5C76, c4:0x6E8CA0, c5:0x7D9D7A,
                c6:0xC2B49A, c7:0xE8DED1, c8:0xFFFFFF, c9:0xB9867A, c10:0xA14B5B,
                c11:0x8C5A2B, c12:0xD4A24C, c13:0x6B4C8C, c14:0x2F6B6B };

/* An eye is a sphere with the whole eye painted on it -- sclera, limbal
   ring, iris fibres and pupil -- plus a thin clear shell in front to
   catch the highlight. A catchlight is most of what makes a face look
   alive, and a face with none looks dead at any resolution. */
function eyeTex(THREE, hex, film){
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d');
  const col = new THREE.Color(hex);
  const hx = '#' + col.getHexString();
  const dark = '#' + col.clone().multiplyScalar(.30).getHexString();
  const lit  = '#' + col.clone().lerp(new THREE.Color(0xffffff), film ? .68 : .50).getHexString();

  /* The sclera is not white. It is a warm grey that goes pink into the
     corners, and it has vessels in it. A pure white eyeball is the
     single loudest tell in a rendered face -- it reads as a bead. */
  /* A drawn eye has a brighter, cleaner sclera and a much bigger iris
     than a real one. The iris is the single strongest lever there is on
     how appealing a face reads -- it is why every animated character
     from Snow White onward has eyes that would be a medical condition.
     The vessels stay, fainter: they are what stops it reading as a
     plastic bead. */
  g.fillStyle = film ? '#f8f4ee' : '#ded6cd'; g.fillRect(0, 0, N, N);
  const warm = g.createLinearGradient(0, 0, N, 0);
  warm.addColorStop(0,  'rgba(188,126,116,.62)');
  warm.addColorStop(.5, 'rgba(255,255,255,0)');
  warm.addColorStop(1,  'rgba(188,126,116,.62)');
  g.fillStyle = warm; g.fillRect(0, 0, N, N);
  const cx = N/2, cy = N/2, IR = N * (film ? 0.455 : 0.175);
  let seed = 0x9e3779b9;
  const rnd = () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 2246822507) ^ 0x165667b1) >>> 0;
    return seed / 4294967296;
  };
  g.lineCap = 'round';
  for(let i = 0; i < 46; i++){                       // vessels
    const side = i % 2 ? 1 : -1;
    let a2 = cx + side * (IR * (1.5 + rnd() * 2.4));
    let b2 = cy + (rnd() - .5) * N * .22;
    g.strokeStyle = 'rgba(176,70,62,' + ((film ? .05 : .10) + rnd() * (film ? .09 : .20)).toFixed(3) + ')';
    g.lineWidth = .6 + rnd() * 1.1;
    g.beginPath(); g.moveTo(a2, b2);
    let ang = side > 0 ? Math.PI : 0;
    for(let k = 0; k < 7; k++){
      ang += (rnd() - .5) * .9;
      a2 += Math.cos(ang) * (5 + rnd() * 11);
      b2 += Math.sin(ang) * (5 + rnd() * 11);
      g.lineTo(a2, b2);
    }
    g.stroke();
  }

  /* The iris, built from the back forwards: the dark pigment ring at the
     rim, the stroma, the collarette, then the fibres over all of it. */
  const rg = g.createRadialGradient(cx, cy, IR*.20, cx, cy, IR);
  /* A drawn iris is lit from the middle out: pale at the pupil,
     saturated through the body, dark at the rim. The photographic
     build is the other way round -- dark centre, light ring -- which
     is true of a real eye and reads as a flat disc at this size. */
  if(film){
    /* A SMALL pale centre and a saturated body. Making the whole inner
       half pale took the colour out of the eye entirely -- a grey iris
       is worse than a flat one. */
    rg.addColorStop(0,   lit);
    rg.addColorStop(.20, hx);
    rg.addColorStop(.62, hx);
    rg.addColorStop(.90, dark);
    rg.addColorStop(1,   dark);
  } else {
    rg.addColorStop(0,   dark);
    rg.addColorStop(.34, hx);
    rg.addColorStop(.62, lit);
    rg.addColorStop(.88, hx);
    rg.addColorStop(1,   dark);
  }
  g.fillStyle = rg; g.beginPath(); g.arc(cx, cy, IR, 0, 7); g.fill();

  for(let i = 0; i < 340; i++){                      // fibres
    const a2 = i / 340 * Math.PI * 2 + rnd() * .05;
    const r0 = IR * (.30 + rnd() * .10), r1 = IR * (.62 + rnd() * .34);
    g.strokeStyle = rnd() < .5
      ? 'rgba(0,0,0,' + (.10 + rnd() * .26).toFixed(3) + ')'
      : 'rgba(255,255,255,' + (.05 + rnd() * .16).toFixed(3) + ')';
    g.lineWidth = .5 + rnd() * 1.0;
    g.beginPath();
    g.moveTo(cx + Math.cos(a2)*r0, cy + Math.sin(a2)*r0);
    const mid = (r0 + r1) * .5, wob = (rnd() - .5) * .10;
    g.quadraticCurveTo(cx + Math.cos(a2 + wob)*mid, cy + Math.sin(a2 + wob)*mid,
                       cx + Math.cos(a2)*r1,        cy + Math.sin(a2)*r1);
    g.stroke();
  }
  // the collarette: the ruff where the pupil's muscle meets the stroma
  g.strokeStyle = 'rgba(255,255,255,.13)'; g.lineWidth = IR*.055;
  g.beginPath(); g.arc(cx, cy, IR*.42, 0, 7); g.stroke();
  // and the limbal ring, which is what makes an iris sit IN an eye
  g.lineWidth = IR * (film ? .10 : .16);
  g.strokeStyle = film ? 'rgba(10,8,18,.60)' : 'rgba(6,4,10,.85)';
  g.beginPath(); g.arc(cx, cy, IR*.945, 0, 7); g.stroke();
  g.fillStyle = '#05030a';
  g.beginPath(); g.arc(cx, cy, IR*.27, 0, 7); g.fill();

  /* The shadow the upper lid throws on the ball. The eye never rotates,
     so this can be baked: without it the sclera is as bright at the top,
     under the lid, as it is in the open, and the ball reads as sitting
     on the face rather than in it. */
  const lid = g.createLinearGradient(0, 0, 0, N*0.52);
  lid.addColorStop(0,   'rgba(28,20,24,.80)');
  lid.addColorStop(.55, 'rgba(32,24,28,.42)');
  lid.addColorStop(1,   'rgba(40,30,34,0)');
  g.fillStyle = lid; g.fillRect(0, 0, N, N*0.52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/* The cornea is a lens, and that is most of what an eye looks like.

   The iris sits about three millimetres behind it in fluid that bends
   light, so it is magnified, and it SHIFTS as the head turns -- when you
   look at someone from the side you are not looking at their iris
   straight on, you are looking at it through a prism. A flat painted
   iris on a sphere has none of that: it turns rigidly with the ball and
   reads as a printed decal, which is exactly what the eyes looked like.

   The offset is done in the surface's own tangent frame, derived from
   the screen derivatives, and it is faded out away from the iris so the
   sclera and its vessels do not slide about with it. */
function withIrisParallax(THREE, m, depth){
  m.onBeforeCompile = sh => {
    sh.uniforms.irisDepth = { value: depth };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float irisDepth;')
      .replace('#include <map_fragment>', [
        '{',
        '  vec3 V = normalize( vViewPosition );',
        '  vec3 Nn = normalize( vNormal );',
        '  vec3 dpx = dFdx( -vViewPosition ), dpy = dFdy( -vViewPosition );',
        '  vec2 dux = dFdx( vMapUv ),        duy = dFdy( vMapUv );',
        '  vec3 Tn = normalize( dpx * duy.y - dpy * dux.y );',
        '  vec3 Bn = normalize( -dpx * duy.x + dpy * dux.x );',
        '  vec2 vt = vec2( dot( V, Tn ), dot( V, Bn ) );',
        // how far into the iris we are: 0 at the limbus, 1 at the pupil
        '  float rr = length( vMapUv - vec2( 0.5 ) );',
        '  float inIris = 1.0 - smoothstep( 0.14, 0.20, rr );',
        '  vec2 uvp = vMapUv - vt * irisDepth * inIris;',
        '  vec4 sampledDiffuseColor = texture2D( map, uvp );',
        '  diffuseColor *= sampledDiffuseColor;',
        '}',
      ].join('\n'));
  };
  m.customProgramCacheKey = () => 'iris' + depth;
  return m;
}

/* Fine detail, generated rather than downloaded.

   The baked skin maps carry the shape of a face -- the socket, the lash
   line, the lip. What they cannot carry is pores: at 1024 across a whole
   body, one texel is about two millimetres of skin, so the pore is
   smaller than the texel that would have to hold it. Raising the bake to
   2048 would quadruple a map that is already the largest file the figure
   downloads, and still only halve the texel.

   So the fine detail is a small tiling map, built on a canvas at load
   time, repeated across the body and added to the baked normal. It costs
   no download at all, it is the same on every device because the
   generator is explicit, and because it tiles it has no resolution: the
   closer the camera gets, the more of it there is to see. */
export function detailNormal(THREE, kind, seed){
  const N = 256;
  const h = new Float32Array(N * N);
  let s0 = ((seed | 0) * 2654435761 + 1) >>> 0 || 1;
  const rnd = () => {
    let x = s0;
    x = (x ^ (x << 13)) >>> 0; x = (x ^ (x >>> 17)) >>> 0; x = (x ^ (x << 5)) >>> 0;
    s0 = x; return x / 4294967296;
  };
  const wrap = i => (i % N + N) % N;
  const dent = (cx, cy, r, depth) => {
    const r2 = r * r;
    for(let y = Math.floor(cy - r); y <= cy + r; y++){
      for(let x = Math.floor(cx - r); x <= cx + r; x++){
        const dx = x - cx, dy = y - cy, d2 = dx*dx + dy*dy;
        if(d2 > r2) continue;
        const f = 1 - d2 / r2;
        h[wrap(y) * N + wrap(x)] += depth * f * f;
      }
    }
  };
  if(kind === 'skin'){
    // pores: many small ones, a few larger, none of them round enough to
    // tile into a pattern the eye can lock on to
    for(let i = 0; i < 2600; i++)
      dent(rnd()*N, rnd()*N, 1.1 + rnd()*2.2, -(0.35 + rnd()*0.65));
    for(let i = 0; i < 260; i++)
      dent(rnd()*N, rnd()*N, 2.6 + rnd()*3.0, -(0.25 + rnd()*0.45));
    // and the faint creases between them, which is what stops skin
    // reading as orange peel
    for(let i = 0; i < 420; i++){
      let x = rnd()*N, y = rnd()*N;
      const a = rnd() * Math.PI * 2, len = 6 + rnd()*22, d = .18 + rnd()*.3;
      for(let t = 0; t < len; t++){
        x += Math.cos(a) + (rnd()-.5)*.6; y += Math.sin(a) + (rnd()-.5)*.6;
        dent(x, y, 0.9 + rnd()*0.6, -d);
      }
    }
  } else {
    // a weave: two sets of threads crossing, the over-under of them is
    // what makes cloth read as cloth instead of as painted plastic
    const pitch = 8;
    for(let y = 0; y < N; y++) for(let x = 0; x < N; x++){
      const u = (x % pitch) / pitch, v = (y % pitch) / pitch;
      const over = ((x / pitch | 0) + (y / pitch | 0)) % 2 === 0;
      const a = Math.sin(u * Math.PI), b = Math.sin(v * Math.PI);
      h[y*N+x] = (over ? a*a*1.0 + b*b*0.35 : b*b*1.0 + a*a*0.35) - 0.6;
    }
    for(let i = 0; i < 1400; i++) dent(rnd()*N, rnd()*N, 1 + rnd()*1.6, -(0.1 + rnd()*0.3));
  }
  const c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d');
  const img = g.createImageData(N, N);
  const S = kind === 'skin' ? 2.2 : 1.5;
  for(let y = 0; y < N; y++) for(let x = 0; x < N; x++){
    const gx = (h[y*N + wrap(x+1)] - h[y*N + wrap(x-1)]) * S;
    const gy = (h[wrap(y+1)*N + x] - h[wrap(y-1)*N + x]) * S;
    const L = Math.hypot(gx, gy, 1);
    const o = (y*N + x) * 4;
    img.data[o]   = Math.round((-gx/L * .5 + .5) * 255);
    img.data[o+1] = Math.round(( gy/L * .5 + .5) * 255);
    img.data[o+2] = Math.round(( 1/L  * .5 + .5) * 255);
    img.data[o+3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/* Add a tiling detail normal on top of whatever normal map a material
   already has, by rewriting the one chunk that consumes it. */
export function withDetail(THREE, m, map, repeat, scale){
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = sh => {
    if(prev) prev(sh);
    sh.uniforms.detailMap = { value: map };
    sh.uniforms.detailRepeat = { value: repeat };
    sh.uniforms.detailScale = { value: scale };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' +
        'uniform sampler2D detailMap; uniform float detailRepeat; uniform float detailScale;')
      .replace(
        'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;\n\tmapN.xy *= normalScale;',
        'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;\n' +
        '\tmapN.xy *= normalScale;\n' +
        '\tvec3 dN = texture2D( detailMap, vNormalMapUv * detailRepeat ).xyz * 2.0 - 1.0;\n' +
        '\tmapN.xy += dN.xy * detailScale;');
  };
  m.customProgramCacheKey = () => 'detail' + repeat + '_' + scale;
  return m;
}

/* ------------------------------------------------- pre-integrated skin

   Skin is not opaque. Light goes into it, bounces around inside and
   comes back out somewhere else, redder than it went in, because the
   blood and the dermis eat the blue first. Every surface shader without
   that reads as painted clay no matter how good its texture is, and that
   -- not the resolution of anything -- is what has been making this face
   look like a model of a face.

   Doing it properly means blurring irradiance across the surface, which
   on a phone is out of the question. Penner's pre-integrated skin gets
   most of it for the price of one texture lookup: the scattering over a
   sphere depends only on how the surface is lit and how sharply it is
   curved, so both can be integrated ahead of time into a small table.
   Flat skin lit head-on looks ordinary; skin that curves away from the
   light -- the edge of a nostril, the rim of an ear, the top of a lip --
   glows red into its own shadow, which is exactly where a person can
   tell flesh from plastic.

   The table is computed here rather than downloaded, from the six-
   Gaussian diffusion profile that is the standard fit to measured
   Caucasian dermis. It is 128x64 and costs nothing. */
const SKIN_PROFILE = [
  [0.0064, 0.233, 0.455, 0.649], [0.0484, 0.100, 0.336, 0.344],
  [0.1870, 0.118, 0.198, 0.000], [0.5670, 0.113, 0.007, 0.007],
  [1.9900, 0.358, 0.004, 0.000], [7.4100, 0.078, 0.000, 0.000],
];
const MM_PER_UNIT = 106;          // the figure is ~16 units for ~1.7 m
const MAX_CURV = 0.25;            // 1/mm, i.e. a radius of 4 mm

/* A terraced version of the same table.

   The physically scattered diffuse is a smooth curve from dark to light
   with a red terminator. An animated film does not use that curve -- it
   uses two or three terraces with a defined edge between them, a
   shadow that is lifted well off black, and the hue kept. So the
   stylised ramp is not a different model: it is this model's own answer
   put through a step function, which keeps the red in the terminator
   where it belongs and only changes how fast the value gets there. The
   alternative -- a hand-authored two-tone ramp -- throws away the one
   thing that makes rendered skin look like skin. */
function terrace(x){
  const sm = (a, b, t) => { t = Math.max(0, Math.min(1, (t - a) / (b - a)));
                            return t * t * (3 - 2 * t); };
  /* Tighter terraces. A wide soft ramp between two levels is just a
     smooth ramp with extra steps; what reads as drawn is a short, firm
     transition and a long flat plateau either side of it. */
  return 0.090 + 0.510 * sm(0.25, 0.38, x) + 0.410 * sm(0.57, 0.78, x);
}

/* Terracing the VALUE while keeping the profile's hue is right at the
   terminator and wrong everywhere darker. The scattering profile's red
   does not merely dominate in shadow, it dominates by a factor of five
   -- which is invisible while the whole value is near zero, and turns
   the face salmon the moment the shadow is lifted to something a
   cartoon can use. So the hue is kept where there is light to carry it
   and let go where there is not, and it is never allowed to run away
   from neutral by more than a little. */
function filmTint(v, lum, out){
  const t = terrace(lum);
  const keep = Math.max(0, Math.min(1, (lum - 0.015) / 0.17));
  for(let k = 0; k < 3; k++){
    const chroma = lum > 1e-4 ? Math.min(1.55, v[k] / lum) : 1;
    out[k] = t * (1 + (chroma - 1) * keep * 0.95);
  }
}

/* Terrace the light that actually leaves the surface.

   Putting the steps in the scattering table only terraces the DIRECT
   diffuse, and in a room bright enough for an animated feature the
   indirect term is half the picture -- so the steps were being filled
   back in by ambient and the face came out smoothly shaded after all.
   What reads as drawn is a short transition and a long flat plateau in
   the FINAL value, which means doing it after the two are summed.

   Mixed rather than replaced: all the way to hard levels throws away
   the scattering, the contact shadows and the form, and gives a face
   made of flat stickers. About three quarters of the way is where it
   stops looking like a photograph and still looks like a head. */
export function withToonLevels(THREE, m, amount){
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = sh => {
    if(prev) prev(sh);
    sh.uniforms.toonAmt = { value: amount };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' +
        'uniform float toonAmt;\n' +
        'float loreLevels(float x){\n' +
        '  return 0.115\n' +
        '    + 0.255 * smoothstep(0.14, 0.27, x)\n' +
        '    + 0.300 * smoothstep(0.42, 0.56, x)\n' +
        '    + 0.330 * smoothstep(0.72, 0.88, x);\n' +
        '}')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' +
        '{ vec3 d = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;\n' +
        '  float L = max(max(d.r, d.g), d.b);\n' +
        '  if(L > 1e-4){\n' +
        '    float q = mix(L, loreLevels(L), toonAmt);\n' +
        '    reflectedLight.directDiffuse = d * (q / L);\n' +
        '    reflectedLight.indirectDiffuse = vec3(0.0);\n' +
        '  } }');
  };
  m.customProgramCacheKey = function(){
    return (prevKey ? prevKey.call(this) : '') + '|toon' + amount;
  };
  return m;
}

/* The tone ladder for a flat cartoon render.

   A profile-photo avatar of the Facebook kind is not a soft-shaded
   figure: it is flat colour with ONE shadow, and the shadow has an
   edge. Everything this renderer spent weeks on -- subsurface
   scattering, pore normals, roughness maps, clearcoat, a float
   environment to reflect, cavity occlusion -- is in service of the
   opposite thing, and on a face built for a cartoon it is what makes
   the face look like a waxwork of a cartoon.

   So the flat look does not turn those down, it turns them OFF, and
   lights the figure through three.js's own toon material against this
   ramp instead. Two tones, with a short transition between them: hard
   enough to read as a drawn edge, soft enough not to crawl when the
   head turns. The ramp is the whole lighting model. */
function toonRamp(THREE, lo, at, width){
  const N = 128, d = new Uint8Array(N * 4);
  for(let i = 0; i < N; i++){
    const x = (i + .5) / N;
    let t = (x - (at - width * .5)) / width;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    t = t * t * (3 - 2 * t);
    const v = Math.round(255 * (lo + (1 - lo) * t));
    d[i*4] = d[i*4+1] = d[i*4+2] = v; d[i*4+3] = 255;
  }
  const t2 = new THREE.DataTexture(d, N, 1, THREE.RGBAFormat);
  t2.colorSpace = THREE.NoColorSpace;
  t2.minFilter = t2.magFilter = THREE.LinearFilter;
  t2.wrapS = t2.wrapT = THREE.ClampToEdgeWrapping;
  t2.generateMipmaps = false;
  t2.needsUpdate = true;
  return t2;
}

export function skinLUT(THREE, style){
  const W = 128, H = 64;
  const film = style === 'film';
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  const prof = (d, out) => {
    out[0] = out[1] = out[2] = 0;
    for(const [v, r, gg, b] of SKIN_PROFILE){
      const e = Math.exp(-(d*d) / (2*v)) / (2*Math.PI*v);
      out[0] += r*e; out[1] += gg*e; out[2] += b*e;
    }
  };
  const w = [0,0,0], lightAcc = [0,0,0], wAcc = [0,0,0];
  for(let y = 0; y < H; y++){
    const curv = (y + .5) / H * MAX_CURV;
    const R = curv > 1e-5 ? 1 / curv : 1e5;         // mm
    for(let x = 0; x < W; x++){
      const cosT = (x + .5) / W * 2 - 1;
      const theta = Math.acos(Math.max(-1, Math.min(1, cosT)));
      lightAcc[0] = lightAcc[1] = lightAcc[2] = 0;
      wAcc[0] = wAcc[1] = wAcc[2] = 0;
      for(let a = -Math.PI/2; a <= Math.PI/2; a += 0.0314){
        const diffuse = Math.max(0, Math.cos(theta + a));
        prof(Math.abs(2 * R * Math.sin(a * .5)), w);
        for(let k = 0; k < 3; k++){ wAcc[k] += w[k]; lightAcc[k] += diffuse * w[k]; }
      }
      const o = (y*W + x) * 4;
      const v3 = [0, 0, 0];
      for(let k = 0; k < 3; k++) v3[k] = wAcc[k] > 0 ? lightAcc[k]/wAcc[k] : 0;
      if(film) filmTint(v3, .30*v3[0] + .59*v3[1] + .11*v3[2], v3);
      for(let k = 0; k < 3; k++)
        img.data[o+k] = Math.round(255 * Math.min(1, v3[k]));
      img.data[o+3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return t;
}

/* Rewire a material's DIRECT diffuse to read the table instead of
   Lambert. The light loop lives in a chunk that has not been included
   yet when onBeforeCompile runs, so the chunk is expanded here, edited,
   and substituted for its own include -- which keeps the change on this
   material instead of on every physical material in the scene. */
export function withSkinScatter(THREE, m, lut){
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = sh => {
    if(prev) prev(sh);
    sh.uniforms.skinLUT = { value: lut };
    sh.uniforms.skinScatter = { value: 1.0 };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' +
        'uniform sampler2D skinLUT; uniform float skinScatter; float skinCurv;')
      /* Curvature from the GEOMETRIC normal, before the normal maps are
         applied. Taken after them, every pore counts as a fold and the
         whole face sits at maximum curvature. */
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n' +
        '{ vec3 gn = normal;\n' +
        '  float k = length(fwidth(gn)) / max(length(fwidth(vViewPosition)), 1e-5);\n' +
        '  skinCurv = clamp(k / ' + MM_PER_UNIT.toFixed(1) + ' / ' + MAX_CURV.toFixed(3) + ', 0.0, 1.0); }');
    const chunk = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
      'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
      'vec3 sss = texture2D( skinLUT, vec2( dot( geometryNormal, directLight.direction ) * 0.5 + 0.5, skinCurv ) ).rgb;\n' +
      '\treflectedLight.directDiffuse += directLight.color * mix( vec3( dotNL ), sss, skinScatter ) * BRDF_Lambert( material.diffuseColor );');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', chunk);
  };
  const key = m.customProgramCacheKey;
  m.customProgramCacheKey = () => 'sss|' + (key ? key.call(m) : '');
  return m;
}

/* ------------------------------------------------------- hair, backlit

   Hair is not opaque. A strand is a translucent tube, and light coming
   from behind a head goes THROUGH the hair and arrives at the eye as a
   warm halo round the silhouette -- which is most of what makes hair in
   a photograph look like hair and not like a dark shape. A surface
   shader gives none of it: light from behind means the normal faces
   away, which means nothing at all, so the rim light that is pointed at
   the back of this head has been doing nothing but outline it.

   The real thing is a three-lobe scattering model. This is the lobe
   that matters: the light transmitted straight through, which peaks when
   the viewer is looking back along the beam. It costs one dot product
   and one power, and it is what the rim light was for. */
export function withTransmit(THREE, m, tint, power, strength){
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = sh => {
    if(prev) prev(sh);
    sh.uniforms.ttTint = { value: new THREE.Color(tint) };
    sh.uniforms.ttPower = { value: power };
    sh.uniforms.ttStrength = { value: strength };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>',
      '#include <common>\nuniform vec3 ttTint; uniform float ttPower; uniform float ttStrength;');
    const chunk = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
      'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
      'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );\n' +
      '\t{ float tt = max( dot( geometryViewDir, -directLight.direction ), 0.0 );\n' +
      '\t  reflectedLight.directDiffuse += directLight.color * ttTint * ttStrength\n' +
      '\t                                * pow( tt, ttPower ) * material.diffuseColor; }');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', chunk);
  };
  const key = m.customProgramCacheKey;
  m.customProgramCacheKey = () => 'tt' + power + '_' + strength + '|' + (key ? key.call(m) : '');
  return m;
}

/* The eye, built once and shared by the view and by anything that
   needs to render the same eye -- a harness included, so what gets
   looked at is what ships. */
export function makeEye(THREE, film){
  const EYE = { tex: null, hex: null, film: null };
  return function eyeball(centre, radius, hex){
    if(EYE.hex !== hex || EYE.film !== film){
      if(EYE.tex) EYE.tex.dispose();
      EYE.tex = eyeTex(THREE, hex, film); EYE.hex = hex; EYE.film = film;
    }
    const grp = new THREE.Group();
    const R = radius * 0.96;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(R, 64, 44),
      withIrisParallax(THREE, new THREE.MeshPhysicalMaterial({
        map:EYE.tex, roughness:.26, clearcoat:.9, clearcoatRoughness:.08,
        envMapIntensity:.55 }), .030));
    ball.rotation.y = -Math.PI / 2;   // (u .5, v .5) sits on +x
    /* An eyeball that takes no shadow sits in its socket like a bead
       glued on: the lid above it is the one thing that should be
       darkening it, and the lashes with it. */
    ball.receiveShadow = true;
    grp.add(ball);
    /* A full shell, front faces only: the near hemisphere is all that
       draws, so there is no second highlight on the far side to worry
       about -- and a cap cut with phiStart lands on whichever side of
       the ball the sphere's seam happens to be, which on this one was
       the back, and the eyes had no catchlight at all. */
    const cornea = new THREE.Mesh(
      new THREE.SphereGeometry(R*1.035, 40, 28),
      /* The tear film, added rather than blended.
         Two things were wrong. Roughness .012 puts the catchlight in a
         spot smaller than a pixel, so at any sane resolution the eye has
         no highlight at all -- and an eye with no catchlight is a dead
         eye. And an alpha-blended shell at opacity .16 scales its OWN
         highlight to sixteen percent along with everything else, so even
         when the highlight was wide enough to see it was not bright
         enough. Black and additive instead: the diffuse contributes
         nothing, the specular and the environment add at full strength,
         which is what a film of water on an eye actually does. */
      new THREE.MeshPhysicalMaterial({ color:0x000000, roughness:.035, metalness:0,
        reflectivity:1, clearcoat:1, clearcoatRoughness:.02,
        transparent:true, opacity:1, blending:THREE.AdditiveBlending,
        envMapIntensity:1.2,
        depthWrite:false, side:THREE.FrontSide }));
    grp.add(cornea);
    grp.position.set(centre[0], centre[1], centre[2] - radius*0.26);
    return grp;
  };
}

export async function mount(canvas, opts){
  const o = opts || {};
  const W = o.width || 360, H = o.height || 560;
  const r = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:false });
  // Render above the display resolution and let the browser downscale.
  // Alpha-tested hair cards alias badly at 1:1 and a figure seen close up
  // is mostly edges; this is the cheapest sharpness there is.
  /* 'film' is the default: an animated-feature look -- a terraced skin
     ramp, a brighter and warmer key, a big fill so nothing goes to
     black, larger irises. 'real' is the photographic one everything was
     built against, kept because every change below is a lighting and
     shading choice and none of them threw any geometry away. */
  const LOOK = o.look === 'real' ? 'real' : 'film';
  const FILM = LOOK === 'film';
  const SS = o.supersample == null ? 1.9 : o.supersample;
  r.setPixelRatio(Math.min((window.devicePixelRatio || 1) * SS, 3.2));
  r.setSize(W, H, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  /* No tone mapping under the flat look either: ACES exists to roll
     highlights off a photographic range, and a flat fill has no
     highlights to roll off -- all it does is desaturate the one tone
     the whole figure is made of. */
  r.toneMapping = FILM ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = FILM ? 1.0 : .66;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  /* A light, flat plate. Every avatar of this kind is cut out against
     a pale ground, and a dark studio backdrop was doing half the work
     of making the figure look photographed. */
  scene.background = new THREE.Color(
    o.background != null ? o.background : (FILM ? 0xe9edf3 : 0x191c22));
  scene.environment = studioEnv(THREE, r, { look: LOOK });
  const cam = new THREE.PerspectiveCamera(22, W/H, .1, 400);

  const tl = new THREE.TextureLoader();
  const base = o.assets || './assets/avatar/';
  /* Awaited, not fired and forgotten. TextureLoader is asynchronous and
     the figure is rendered once per change: starting a render before the
     maps arrive samples an empty texture, and the face comes out with no
     eyebrows, no lip and no shading in the socket. It looks like a
     shader bug and is a race. */
  const tex = (f, srgb, o2) => new Promise((res, rej) => {
    tl.load(base + f, t => {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.flipY = (o2 && o2.flipY) || false; t.anisotropy = 8;
      if(o2 && o2.crisp){
        // Fine strands are two texels wide. One mip level averages them
        // into the gaps, the averaged alpha falls under alphaTest, and
        // every card loses its strands and renders as the solid core --
        // a rectangle. The cards are drawn once per change, not per
        // frame, so there is no shimmer to trade away by not mipping.
        t.generateMipmaps = false;
        t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
      }
      res(t);
    }, undefined, rej);
  });
  const [mask, warm, normal, rough, STRAND, B] = await Promise.all([
    tex('skin_mask.png'), tex('skin_warm.png'), tex('skin_normal.png'),
    /* flipY, because geom() flips V for the skin atlas and the hair
       texture goes through the same path: without this the cards are
       drawn upside down -- soft tapered roots and blunt square tips,
       which is the opposite of hair and was most of why the first pass
       looked like strips of tape. */
    tex('skin_rough.png'), tex('hair_strand.png', true, { flipY:true, crisp:true }),
    loadBase(o.bundle || './assets/avatar-base-v2.bin'),
  ]);
  const SK = { mask, warm, normal, rough };
  const PORE = detailNormal(THREE, 'skin', 5);
  const SSS  = skinLUT(THREE, LOOK);
  // skin keeps a touch more light in its shadow than cloth or hair does
  const RAMP_SKIN  = FILM ? toonRamp(THREE, .50, .46, .115) : null;
  const RAMP_CLOTH = FILM ? toonRamp(THREE, .44, .46, .105) : null;
  const RAMP_HAIR  = FILM ? toonRamp(THREE, .54, .44, .130) : null;
  const FABRIC = detailNormal(THREE, 'cloth', 9);
  FABRIC.repeat.set(115, 115);

  let group = null, yaw = .30, pitch = 0, raf = 0, alive = true;
  /* The figure hangs off a pivot so that turning and tilting happen
     about whatever the camera is looking at. Rotating about the FEET is
     fine for a full-length view and useless the moment the camera is
     close on a face: a few degrees of tilt and the head leaves the
     frame entirely. */
  let pivot = null, frameMode = 'full', bbMinY = 0, bbCx = 0, bbCz = 0;
  /* Everything that moves between rebuilds.

     Only the EYES ride on the head as rigid objects. Hair, brows and
     lashes go through the same weighted vertex deformation as the skin,
     which was not the first design: they were rigid on a head group
     too, and a head turning forty degrees swung a whole length of hair
     through a forty-degree arc about the neck, because every strand
     from the crown to the small of the back got the same rotation. Hair
     does not do that. Weighting it by height the way the neck is
     weighted leaves the ends roughly where they were and turns the top
     with the skull, which is what hair looks like. The eyes are the
     exception because they sit well above the ramp, where the weight is
     one anyway, and because they have to turn a second time on top of
     it to look at something. */
  let headGroup = null, eyeGroup = null, browMesh = null, lashMeshes = [];
  let lastExpr = null;
  let headY0 = 0, browY0 = 0, lashY0 = [], faceScale = 1, pivotY0 = 0, headCW = 0;
  const DEF = makeDeform(THREE);
  const drv = Idle();
  let living = o.animate !== false, raf2 = 0, lastT = 0;
  let refSpan = 0;
  let only = null;   // isolation: draw one part on its own
  const eyeball = makeEye(THREE, FILM);

  const geom = d => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(d.position, 3));
    if(d.normal) g.setAttribute('normal', new THREE.Float32BufferAttribute(d.normal, 3));
    if(d.color)  g.setAttribute('color', new THREE.Float32BufferAttribute(d.color, 3));
    if(d.uv){
      // The textures are loaded flipY:false, so V has to be flipped here
      // instead. Without this the skin maps sample the wrong part of the
      // atlas and the face comes out with no eyebrows at all -- which is
      // subtle enough at thumbnail size to ship unnoticed.
      const uv = new Float32Array(d.uv.length);
      for(let i = 0; i < d.uv.length; i += 2){ uv[i] = d.uv[i]; uv[i+1] = 1 - d.uv[i+1]; }
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    }
    if(d.__arm) g.setAttribute('aArm', new THREE.Float32BufferAttribute(d.__arm, 2));
    if(d.__expr){
      g.setAttribute('aBlink', new THREE.Float32BufferAttribute(d.__expr.blink, 3));
      g.setAttribute('aSmile', new THREE.Float32BufferAttribute(d.__expr.smile, 3));
      g.setAttribute('aWide',  new THREE.Float32BufferAttribute(d.__expr.wide,  3));
    }
    g.setIndex(Array.from(d.index));
    // Anisotropy needs a tangent frame. Without the attribute three.js
    // derives one from the UV derivatives per triangle, which is
    // discontinuous across every edge -- hair rendered as a woven basket.
    if(d.uv){ try{ g.computeTangents(); }catch(e){} }
    const m = new THREE.Mesh(g, null);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  };
  /* ---------------------------------------------------- the skin

     Two materials behind one name. The photographic one is a physical
     material with everything on it: roughness and normal maps, pore
     detail, clearcoat, sheen, an environment to reflect and the
     pre-integrated scattering table. The cartoon one is a toon
     material, a flat colour and a two-tone ramp, and NONE of that.

     Not "turned down" -- off. A profile avatar of the kind people
     recognise is flat colour with one shadow that has an edge, and
     every one of those features exists to do the opposite. Left on at
     a tenth of strength they are what made a cartoon face read as a
     waxwork of a cartoon: a smooth shape with specular crawling over
     it, a cavity shadow in the smile line and a painted blush under
     lighting flat enough to show exactly where it was painted. */
  const skinMat = (skinKey, browHex) => {
    /* Flat skin gets flat colours. See SKIN_FLAT. */
    const col = FILM
      ? new THREE.Color(SKIN_FLAT[skinKey] || SKIN_FLAT.s4)
      : new THREE.Color().setRGB(...(SKIN[skinKey] || SKIN.s4));
    const m = FILM
      ? new THREE.MeshToonMaterial({ color:col, gradientMap:RAMP_SKIN,
                                     vertexColors:true, side:THREE.DoubleSide })
      : new THREE.MeshPhysicalMaterial({
          color:col, vertexColors:true,
          roughness:1, metalness:0, roughnessMap:SK.rough, normalMap:SK.normal,
          normalScale:new THREE.Vector2(.34, .34),
          clearcoat:.18, clearcoatRoughness:.52,
          sheen:.5, sheenRoughness:.9, sheenColor:new THREE.Color(0xff9a80),
          envMapIntensity:.78, side:THREE.DoubleSide });

    /* The features that live in the atlas rather than in geometry:
       the lips, the nostril shadows, and a faint brow under the
       strands. The toon material has no normal map, so it declares no
       UV varying of its own and one has to be added -- reusing
       vNormalMapUv there compiles against a varying that is not
       there. */
    const UVV = FILM ? 'vLoreUv' : 'vNormalMapUv';
    m.onBeforeCompile = sh => {
      sh.uniforms.skinMask = { value: SK.mask };
      sh.uniforms.skinWarm = { value: SK.warm };
      sh.uniforms.browColor = { value: new THREE.Color(browHex) };
      sh.uniforms.lipColor  = { value: new THREE.Color(FILM ? 0xcf6a62 : 0xa8554f) };
      if(FILM){
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vLoreUv;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoreUv = uv;');
      }
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' +
          (FILM ? 'varying vec2 vLoreUv;\n' : '') +
          'uniform sampler2D skinMask; uniform sampler2D skinWarm;\n' +
          'uniform vec3 browColor; uniform vec3 lipColor;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n' +
          '{ vec4 mk = texture2D(skinMask, ' + UVV + ');\n' +
          '  vec3 b = diffuseColor.rgb;\n' +
          (FILM
            /* No painted shading and no painted blush at all. Flat light
               shows where a painted shadow was painted, and the ONE
               thing it cannot hide is a soft wedge with a border. */
            ? '  b = mix(b, lipColor, mk.b * 0.58);\n' +
              '  b = mix(b, browColor * 0.94, mk.r * 0.16);\n' +
              '  b = mix(b, b * vec3(0.72,0.58,0.56), mk.g * 0.55);\n'
            : '  vec3 wm = texture2D(skinWarm, ' + UVV + ').rgb;\n' +
              '  b = mix(b, b * vec3(1.10,0.74,0.70), wm.r * 0.42);\n' +
              '  b = mix(b, b * vec3(0.70,0.48,0.44), wm.g * 0.75);\n' +
              '  b *= (0.66 + 0.34 * mk.a);\n' +
              '  b = mix(b, lipColor, mk.b * 0.88);\n' +
              '  b = mix(b, browColor * 0.92, mk.r * 0.42);\n' +
              '  b = mix(b, vec3(0.10,0.07,0.07), mk.g * 0.70);\n') +
          '  diffuseColor.rgb = b; }');
    };
    m.customProgramCacheKey = () => 'skin' + (FILM ? 'F' : 'R') + skinKey;
    if(FILM) return m;
    return withSkinScatter(THREE, withDetail(THREE, m, PORE, 34, .95), SSS);
  };

  const cardMat = hex => withTransmit(THREE, new THREE.MeshPhysicalMaterial({
    color:hex, map:STRAND, alphaTest:.40, transparent:false, vertexColors:true,
    /* A drawn lock has one broad band of light along it. Smoother and
       more anisotropic than real hair, because the band is the point:
       it is what tells the eye this is a mass with a direction, and a
       rough surface spreads it until there is no band at all. */
    roughness:FILM ? .52 : .62, metalness:0,
    anisotropy:FILM ? .62 : .45, anisotropyRotation:Math.PI/2,
    /* The hair's highlight is the one place it can go wrong in a hurry.
       Left at the default specular strength the anisotropic lobe under a
       strong rim light turns the crown white, and a white crown on brown
       hair reads as a bald patch. */
    /* alphaTest alone gives every strand a hard binary edge, and at a
       head-and-shoulders framing a head of hair is almost entirely
       edges: the result is a black comb rather than hair. Handing the
       alpha to the multisample buffer instead lets each strand cover a
       fraction of a pixel, which is what a strand actually does. It
       costs nothing -- the samples are already there, the renderer is
       built with antialias on. */
    alphaToCoverage:true,
    sheen:0, specularIntensity:FILM ? .34 : .30,
    envMapIntensity:FILM ? .12 : .10, side:THREE.DoubleSide }),
    0xffb070, FILM ? 1.5 : 2.8, 2.00);
  /* The brow strands. Dark, slightly cooler than the hair, barely
     reflective -- a brow that catches the environment map reads as wet
     paint. Lit mostly by the key, which is what gives the strands their
     edge. */
  const browMat = hex => FILM ? new THREE.MeshBasicMaterial({
    // a brow is a shape, not a lit surface
    color:new THREE.Color(hex).multiplyScalar(.80), vertexColors:true,
    side:THREE.DoubleSide }) : new THREE.MeshPhysicalMaterial({
    color:new THREE.Color(hex).multiplyScalar(.88), vertexColors:true,
    roughness:.48, metalness:0, clearcoat:.30, clearcoatRoughness:.38,
    sheen:0, envMapIntensity:.20, side:THREE.DoubleSide });
  /* The cap under the cards is not hair, it is the absence of a gap: it
     exists so no scalp shows between the strands. At .45 of the hair
     colour it was lighter than the cards around it under a strong key,
     and it showed through as a bright tiled patch at the crown that read
     as a bald spot. It wants to be the darkest thing on the head. */
  /* Lashes are nearly black and nearly matt: a lash that catches a
     highlight reads as a stray hair on the lens. */
  const lashMat = () => FILM ? new THREE.MeshBasicMaterial({
    color:0x55403b, vertexColors:true, side:THREE.DoubleSide
  }) : new THREE.MeshPhysicalMaterial({
    /* Nearly black is right for a photograph of lashes and reads as
       eyeliner on a drawn face, where the lash line is a soft dark
       shape rather than a drawn stroke. */
    color:FILM ? new THREE.Color(0x3a2a28) : 0x15100f,
    vertexColors:true, roughness:.55, metalness:0,
    clearcoat:.25, clearcoatRoughness:.4, sheen:0, specularIntensity:.25,
    envMapIntensity:.14, side:THREE.DoubleSide });
  const capMat = hex => FILM ? new THREE.MeshToonMaterial({
    /* The hair, flat: its own colour and one lighter tone where the
       carved ridges face the key. A glossy anisotropic highlight is a
       photograph of hair; a drawn head of hair has a band, and the
       band is what the second tone of the ramp IS. */
    color:new THREE.Color(hex), gradientMap:RAMP_HAIR,
    side:THREE.DoubleSide }) : new THREE.MeshStandardMaterial({
    /* Dark, but not a hole. At .08 it was a black silhouette whose own
       outline read as the shape of the hair; now that it is cut back
       behind the fringe it only ever shows BETWEEN strands, so it can
       sit where dark hair in shadow actually sits.

       Under the film look it is not an under-layer at all, it is the
       HAIR: a puffed shell carrying the silhouette, with the locks laid
       over it for breakup. So it is lit like hair -- most of the hair
       colour, a highlight of its own -- rather than being the darkest
       thing on the head. */
    /* and it still has to be DARKER than the locks over it. At .74 it
       lit brighter than they did and read as a white skull cap worn
       under a wig -- the same mistake .45 made years ago, for the same
       reason: the locks are alpha-tested layers that eat light, and a
       smooth shell under them does not. */
        /* Under the film look this is the hair, not an under-layer, so it
       is the hair's own colour and it is lit like a surface that wants
       a highlight running across it. */
    color:new THREE.Color(hex).multiplyScalar(FILM ? 1.0 : .20),
    roughness:FILM ? .42 : .95, metalness:0,
    envMapIntensity:.06, side:THREE.DoubleSide });
  /* Cloth gets the weave as its normal map. The garments carry the
     body's UVs now, so it tiles across them properly instead of sampling
     one texel for the whole shirt, which is what the roughness map had
     been doing. */
  const clothMat = (hex, rough) => FILM ? new THREE.MeshToonMaterial({
    color:hex, gradientMap:RAMP_CLOTH, vertexColors:true, side:THREE.DoubleSide
  }) : (m2 => m2)(new THREE.MeshPhysicalMaterial({
    color:hex, vertexColors:true,
    roughness:rough == null ? .86 : rough, metalness:0,
    roughnessMap:SK.rough, normalMap:FABRIC,
    normalScale:new THREE.Vector2(FILM ? .09 : .20, FILM ? .09 : .20),
    sheen:FILM ? .45 : .7, sheenRoughness:.75,
    sheenColor:new THREE.Color(0xffffff), envMapIntensity:FILM ? .62 : .85,
    side:THREE.DoubleSide }));
  const leather = hex => FILM ? new THREE.MeshToonMaterial({
    color:hex == null ? 0x16161a : hex, gradientMap:RAMP_CLOTH,
    vertexColors:true, side:THREE.DoubleSide }) : new THREE.MeshPhysicalMaterial({
    color:hex == null ? 0x16161a : hex, vertexColors:true,
    roughness:.34, metalness:0, clearcoat:.85,
    clearcoatRoughness:.22, envMapIntensity:1.2, side:THREE.DoubleSide });

  /* What morph targets still do better than the warp: anything that is
     a feature's own shape rather than its size. The eye opening, the
     brow sitting high and arched, small ears, a short philtrum, slimmer
     limbs -- all of these exist as authored targets and all of them are
     part of the look. Offsets, not overrides: every slider still moves
     from here. */
  const TOON_MIX = [
    /* Wide open. A profile avatar has to read as friendly at thumbnail
       size, and a half-closed eye reads as tired at every size -- which
       is what the lid opening was tuned to while a photographic render
       still needed the lid to cut the iris for realism. */
    ['eyes/l-eye-height2-incr', .58], ['eyes/r-eye-height2-incr', .58],
    ['eyes/l-eye-height1-incr', .38], ['eyes/r-eye-height1-incr', .38],
    ['eyes/l-eye-height3-incr', .38], ['eyes/r-eye-height3-incr', .38],
    ['eyebrows/eyebrows-trans-up', .80], ['eyebrows/eyebrows-angle-up', .35],
    ['l-ear-scale-decr', 0], ['ears/l-ear-scale-decr', .45], ['ears/r-ear-scale-decr', .45],
    ['nose/nose-point-up', .40], ['nose/nose-hump-decr', .45],
    ['nose/nose-nostrils-width-decr', .55], ['nose/nose-base-up', .30],
    ['nose/nose-flaring-decr', .45], ['nose/nose-volume-decr', .25],
    ['mouth/mouth-upperlip-volume-incr', .30], ['mouth/mouth-lowerlip-volume-incr', .40],
    ['mouth/mouth-cupidsbow-incr', .45], ['mouth/mouth-angles-up', .34],
    ['mouth/mouth-scale-vert-decr', .25],
    ['chin/chin-bones-decr', .35], ['chin/chin-prominent-decr', .25],
    ['head/head-age-decr', .40], ['head/head-round', .30],
    ['neck/neck-scale-horiz-decr', .42], ['neck/neck-scale-vert-incr', .30],
    ['armslegs/l-upperarm-scale-horiz-decr', .22], ['armslegs/r-upperarm-scale-horiz-decr', .22],
    ['armslegs/l-lowerarm-scale-horiz-decr', .22], ['armslegs/r-lowerarm-scale-horiz-decr', .22],
    ['armslegs/l-upperleg-scale-horiz-decr', .18], ['armslegs/r-upperleg-scale-horiz-decr', .18],
    ['armslegs/l-lowerleg-scale-horiz-decr', .18], ['armslegs/r-lowerleg-scale-horiz-decr', .18],
    ['armslegs/l-hand-scale-decr', .20], ['armslegs/r-hand-scale-decr', .20],
  ].filter(t => t[1] > 0);

  function update(fig, kibbeTypeId, opt2){
    if(!alive) return 0;
    const t0 = performance.now();
    /* The Kibbe result is the starting shape; the member's own sliders
       are applied on top of it, which is the order the editor presents
       them in -- "these start from your result, move anything you like". */
    const vec = (B.head.kibbe.types || {})[kibbeTypeId] || { classic:1 };
    /* The one proportion the film look changes. Every animated face
       since Snow White has eyes that would be a medical condition, and
       it is the single strongest lever on whether a face reads as drawn
       or as scanned. It is an OFFSET, not an override: the eye-size
       slider still moves from here, it just starts further along. */
    const mix = MACRO_NEUTRAL
      .concat(shapeFor(B, vec))
      .concat(sliderMix(B, fig.body, fig.face))
      .concat(FILM ? TOON_MIX : []);
    const { body, helper } = applyMix(B, mix);
    const eL = groupCentre(B, helper, 'helper-l-eye');
    const eR = groupCentre(B, helper, 'helper-r-eye');
    const eyeY = (eL[1]+eR[1])*.5, eyeZ = (eL[2]+eR[2])*.5;
    const gap = Math.abs(eL[0]-eR[0]) || 1;
    /* The proportions, before anything is measured off them.

       An animated heroine is about six heads tall, not eight, and that
       one number does more for whether a figure reads as drawn than
       every shading choice put together. Growing the head about the
       chin by 1.40 takes this figure from 7.9 heads to 5.9. Then the
       face itself is reshaped -- a cranium that puts the eye line below
       the middle of the head, eyes a third wider, a button nose, a
       small round jaw -- because no morph target authored from human
       scans goes anywhere near those, and turning the eye slider up
       just makes a person with large eyes.

       Both arrays, every time: the body is the face, and the helper
       array is the eyeballs, the lashes and the teeth inside it. */
    const HEADK = FILM ? 1.40 : 1.12;
    if(FILM) warp([body, helper], toonBlobs(eL, eR, eyeY - gap * 2.0, { amount: 1 }));
    styliseHead(body, eyeY, eyeZ, gap, HEADK);
    styliseHead(helper, eyeY, eyeZ, gap, HEADK);

    /* The eye landmarks AFTER styliseHead: the head is scaled there, so
       anything measured before it is measured on a different head. */
    const eLs = groupCentre(B, helper, 'helper-l-eye');
    const eRs = groupCentre(B, helper, 'helper-r-eye');
    const gapS = Math.abs(eLs[0] - eRs[0]) || 1;
    const eyeY2 = (eLs[1] + eRs[1]) * .5;
    const headCut = eyeY2 - 1.55 * gapS;

    const Bd = makeBody(B, body);
    armsDown(Bd, 34);
    const Bd2 = makeBody(B, body);
    Bd2.adj = Bd.adj;        // the adjacency is the same mesh; build it once
    const nrm = bodyNormals(Bd2, B.index);

    /* The arm weight, as a field that can be sampled anywhere.

       Every part that an arm should carry -- the skin, the sleeve, the
       trouser leg a hand swings past -- has its own vertices, and only
       the skin's first few thousand line up with the base mesh. So the
       relaxed weight is computed once on the body and then handed to
       each part by nearest body vertex. A garment is an offset of the
       body by a centimetre or two, so its nearest body vertex is the
       one it was cut from. */
    const AW = armWeights(Bd2);
    const armField = (() => {
      const n0 = Bd2.n, v0 = body;
      const sgn = new Float32Array(n0), fore = new Float32Array(n0);
      for(let i = 0; i < n0; i++){
        const a = AW['1'].w[i], b2 = AW['-1'].w[i];
        if(a > b2){ sgn[i] = a;  fore[i] = AW['1'].fore[i]; }
        else      { sgn[i] = -b2; fore[i] = AW['-1'].fore[i]; }
      }
      // a uniform grid, so 'nearest' is a look at twenty-seven cells
      let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for(let i = 0; i < n0; i++) for(let k = 0; k < 3; k++){
        const q = v0[i*3+k]; if(q < lo[k]) lo[k] = q; if(q > hi[k]) hi[k] = q;
      }
      const CELL = Math.max(1e-3, (hi[1] - lo[1]) / 48);
      const dim = [0,0,0].map((_, k) => Math.max(1, Math.ceil((hi[k] - lo[k]) / CELL) + 1));
      const cellOf = (x, y, z) => {
        const a = Math.min(dim[0]-1, Math.max(0, (x - lo[0]) / CELL | 0));
        const b2 = Math.min(dim[1]-1, Math.max(0, (y - lo[1]) / CELL | 0));
        const c2 = Math.min(dim[2]-1, Math.max(0, (z - lo[2]) / CELL | 0));
        return (a * dim[1] + b2) * dim[2] + c2;
      };
      const bucket = new Map();
      for(let i = 0; i < n0; i++){
        const k = cellOf(v0[i*3], v0[i*3+1], v0[i*3+2]);
        let L = bucket.get(k); if(!L) bucket.set(k, L = []);
        L.push(i);
      }
      /* The nearest body vertex is not good enough. Across an armhole
         two neighbouring points on a sleeve can have nearest neighbours
         on either side of the seam, and the weight jumps from nearly one
         to nearly zero between them -- which tore a wedge out of the
         shoulder of the shirt the moment the arm went up. An
         inverse-square average over everything within a cell or two is
         continuous by construction, and the body's own field is already
         smooth, so averaging it costs nothing in sharpness. */
      const R2 = (CELL * 1.9) * (CELL * 1.9);
      return function at(x, y, z){
        const ax = Math.min(dim[0]-1, Math.max(0, (x - lo[0]) / CELL | 0));
        const ay = Math.min(dim[1]-1, Math.max(0, (y - lo[1]) / CELL | 0));
        const az = Math.min(dim[2]-1, Math.max(0, (z - lo[2]) / CELL | 0));
        let acc = 0, acc2 = 0, wsum = 0, best = -1, bd = Infinity;
        for(let i2 = -2; i2 <= 2; i2++) for(let j2 = -2; j2 <= 2; j2++) for(let k2 = -2; k2 <= 2; k2++){
          const x2 = ax+i2, y2 = ay+j2, z2 = az+k2;
          if(x2 < 0 || y2 < 0 || z2 < 0 || x2 >= dim[0] || y2 >= dim[1] || z2 >= dim[2]) continue;
          const L = bucket.get((x2*dim[1] + y2)*dim[2] + z2);
          if(!L) continue;
          for(const i3 of L){
            const dx = v0[i3*3]-x, dy = v0[i3*3+1]-y, dz = v0[i3*3+2]-z;
            const d2 = dx*dx + dy*dy + dz*dz;
            if(d2 < bd){ bd = d2; best = i3; }
            if(d2 > R2) continue;
            const w2 = 1 / (d2 + 1e-4);
            acc += sgn[i3] * w2; acc2 += fore[i3] * w2; wsum += w2;
          }
        }
        if(wsum > 0) return [acc / wsum, acc2 / wsum];
        return best < 0 ? [0, 0] : [sgn[best], fore[best]];
      };
    })();
    const armAttr = d => {
      const n2 = d.position.length / 3, a = new Float32Array(n2 * 2);
      for(let i = 0; i < n2; i++){
        const q = armField(d.position[i*3], d.position[i*3+1], d.position[i*3+2]);
        a[i*2]   = Math.abs(q[0]) < .004 ? 0 : q[0];
        a[i*2+1] = q[1] < .004 ? 0 : Math.min(q[1], Math.abs(q[0]));
      }
      return a;
    };

    if(group){ if(group.parent) group.parent.remove(group); disposeTree(group); }
    group = new THREE.Group();
    headGroup = new THREE.Group(); group.add(headGroup);
    eyeGroup = new THREE.Group(); headGroup.add(eyeGroup);   // eyes only
    lashMeshes = []; browMesh = null;
    const hairHex = (FILM ? HAIR_FLAT : HAIRC)[fig.hairColor] || (FILM ? HAIR_FLAT.h2 : HAIRC.h2);

    /* Every part is built first and drawn afterwards, because the
       occlusion has to see all of them at once: the shadow a sleeve
       throws on the arm inside it cannot be worked out from the sleeve
       alone or from the arm alone. */
    const fast2 = !!(opt2 && opt2.fast);
    const parts = [];
    /* The crease pass, smoothed and -- under the film look -- turned
       well down. It is a cavity term computed per vertex, and on a
       drawn head, whose cheek is now a hard round mass meeting a
       socket, it finds a deep crease where an artist would draw none:
       a grey wedge from under the eye to the jaw, on the LIT side,
       which is how it was eventually told apart from everything that
       depends on the light. Drawn faces get their form from the
       lighting, not from a cavity map. */
    const crease = (d, st, fl) => {
      if(!d) return d;
      /* No cavity term at all under the flat look. It is a shading
         trick that only works inside a photographic falloff; against
         two flat tones it is a grey stain with a border, and that was
         the wedge on the cheek that took six wrong suspects to find. */
      if(FILM){ d.__crease = null; return d; }
      const ao = obscurance(d.position, d.normal, d.index,
                            { strength: st == null ? .55 : st,
                              floor: fl == null ? .62 : fl });
      if(ao) relaxScalar(ao, d.index, d.position.length / 3, 2);
      d.__crease = ao;
      return d;
    };
    const add = (d, mat, tag, shaded, soft, onHead) => {
      if(!d) return; if(only && tag !== only) return;
      // the garments an arm has to take with it
      if(tag === 'top' || tag === 'bottom' || tag === 'shoes') d.__arm = armAttr(d);
      parts.push({ d, mat, tag, shaded: shaded !== false, soft: !!soft,
                   onHead: !!onHead });
    };

    if(!only || only === 'body'){
      // One level of subdivision, head only -- see refine() for why the
      // new vertices do not go at the midpoints of the edges.
      // The SAME predicate object goes to every refine below, so that
      // every one of them produces the same vertices in the same order
      // and the expression arrays line up with the face they belong to.
      const inHead = i => body[i*3+1] > headCut;
      const R = refine(body, B.index, nrm, B.uv, inHead);
      crease(R, .85, .42);
      /* A blink, a smile and a wide-eyed look, baked as offsets.
         applyMix gives the target's effect on the REST mesh, so the
         difference from rest is the offset itself -- which can then be
         added to whatever shape the sliders have made, because a morph
         target is a displacement and displacements add. The 1.12 is the
         head stylisation: it scales the head about the eyes, and a
         uniform scale scales a displacement by the same number. */
      if(!fast2){
        const exprOf = list => {
          const e = applyMix(B, list).body;
          const w = new Float32Array(body.length);
          for(let i = 0; i < w.length; i++) w[i] = body[i] + (e[i] - B.rest[i]) * 1.12;
          return refine(w, B.index, nrm, B.uv, inHead).position;
        };
        const base = R.position;
        const sub = q => { const d = new Float32Array(base.length);
                           for(let i = 0; i < d.length; i++) d[i] = q[i] - base[i];
                           return d; };
        R.__expr = { blink: sub(exprOf(EXPR.blink)),
                     smile: sub(exprOf(EXPR.smile)),
                     wide:  sub(exprOf(EXPR.wide)) };
        lastExpr = R.__expr;
      } else if(lastExpr && lastExpr.blink.length === R.position.length){
        // mid-drag: the face has moved a little, but a blink that is one
        // slider-step stale is not a thing anyone can see, and three more
        // subdivisions per frame is.
        R.__expr = lastExpr;
      }
      R.__arm = armAttr(R);
      parts.push({ d: R, mat: skinMat(fig.skin, hairHex), shaded: true, tag: 'body' });
    }
    const wear = fig.wear || {};
    const col = slot => GARMC[(wear[slot] || {}).color] == null ? 0x8a8f98 : GARMC[wear[slot].color];
    const sty = slot => (wear[slot] || {}).style;

    const bs = sty('bottom');
    if(bs && SKIRT[bs]) add(crease(mkSkirt(Bd2, B.index, nrm, SKIRT[bs])), clothMat(col('bottom')), 'bottom');
    else if(bs && BOTTOM[bs]) add(crease(mkBottom(Bd2, B.index, nrm, BOTTOM[bs])), clothMat(col('bottom'), .72), 'bottom');
    const ts = sty('top');
    if(ts && TOP[ts]) add(crease(mkTop(Bd2, B.index, nrm, TOP[ts])), clothMat(col('top')), 'top');
    const ss = sty('shoes');
    add(crease(mkShoes(Bd2, SHOE[ss] || 'flat'), .7, .5), leather(ss ? col('shoes') : 0x16161a), 'shoes');

    /* The brows, as strands on the skin rather than as a smudge in the
       texture. They are built from the same positions and normals the
       body mesh uses, so they stay seated through every slider. */
    // browThick is not a morph target -- the brows are strands -- so the
    // slider reaches them here instead.
    const browW = .55 + 1.05 * (fig.face && fig.face.browThick != null
                                ? Math.max(0, Math.min(1, +fig.face.browThick)) : .5);
    // A drawn brow is a thin high arch, not a hedge. The slider still
    // moves from here; it just starts a long way lighter.
    add(buildBrows(body, nrm, eLs, eRs, 11, { weight: browW * (FILM ? .62 : 1), hairs: FILM ? 1100 : 160 }),
        browMat(hairHex), 'brows', false, false, true);

    // the eyes, from the morphed helper spheres
    for(const g of ['helper-l-eye', 'helper-r-eye']){
      const ids = B.helpers[g];
      if(!ids || !ids.length) continue;
      let c = groupCentre(B, helper, g);
      let rad = 0;
      // (c is reseated below under the film look)
      for(const i of ids)
        rad = Math.max(rad, Math.hypot(helper[i*3]-c[0], helper[i*3+1]-c[1], helper[i*3+2]-c[2]));
      /* Each eye turns about its own centre, so the group holding them
         is placed at the eye and the ball is drawn at the origin.
         Rotating a ball that sits off to the side of its parent's origin
         swings it out of the socket instead of turning it. */
      /* The ball sits INSIDE the socket. The warp grows the eye region
         and the ball with it, and a ball grown to match a socket has
         no lid over it -- it reads as a sphere glued to the front of
         the face. Taking a tenth off it and setting it back a little
         puts the lid back on top of the iris, which is where every
         drawn eye keeps it. */
      if(FILM){ rad *= .93; c = [c[0], c[1], c[2] - gapS * .07]; }
      const eb = eyeball(c, rad, 0x5d7f52);
      eb.position.set(0, 0, 0);
      const socket = new THREE.Group();
      socket.position.set(c[0], c[1], c[2]);
      socket.add(eb);
      eyeGroup.add(socket);
      /* Lashes, rooted on the mesh's own lid rims. The side is whichever
         eye this is; the two strips are the lower and the upper lid. */
      const sd = g === 'helper-l-eye' ? 'l' : 'r';
      const lash = buildLashes(helper, [
        { ids: B.helpers['helper-' + sd + '-eyelashes-2'], upper:true,
          count:FILM ? 110 : 112, len:FILM ? .13 : .30, wid:FILM ? .026 : .022, up:.55, fwd:.80, sweep:.55, curl:.45 },
        { ids: B.helpers['helper-' + sd + '-eyelashes-1'], upper:false,
          count:FILM ? 0 : 62, len:.15, wid:.020, up:.70, fwd:.70, sweep:.35, curl:.10 },
      ], c, rad, 17, c[0]);
      add(lash, lashMat(), 'lashes', false, false, true);
    }

    const hs = HAIR[fig.hair];
    if(hs){
      const eL2 = groupCentre(B, helper, 'helper-l-eye');
      const eR2 = groupCentre(B, helper, 'helper-r-eye');
      /* Two scalps, not one. The cards grow from the full scalp, right
         down to the hairline. The dark cap under them is cut HIGHER, so
         its ragged edge sits a centimetre or so back under the fringe
         instead of being the hairline itself -- a cap whose own edge
         draws the hairline reads as a swimming cap however ragged it
         is, because at this distance the teeth are the better part of a
         centimetre across. */
      const mid = (eL2[1]+eR2[1])*.5;
      /* The hairline comes down on a drawn head. The cranium warp adds
         a third of a head of forehead above the brow, and a hairline
         left where it was turns that into a bare dome. */
      const SH = FILM ? shellFor(fig.hair, gapS) : null;
      const HL = FILM ? SH.front : .76;
      /* Under the film look the shell is not a cap, it is the HAIRSTYLE.

         Cards alone can only ever make separated strips, and a head of
         separated strips is a mop however wide each one is -- that is
         what the first two attempts at locks looked like. A drawn head
         of hair is a continuous mass with a clean outer edge, divided
         on the INSIDE by shape lines. So the mass is a surface and the
         locks are the division lines laid over it.

         scalp() already cuts by a hairline that falls away toward the
         back and the sides; dropping that line bodily with `lift`
         carries the same surface down past the ears into a bob, and
         `puff` gives it the volume a skull does not have. The face
         stays clear because `front` still governs the front. */
      const PUFF = FILM ? SH.puff : 0;
      /* A drawn hairline is a drawn LINE. The jitter exists because a
         smooth cut across a forehead reads as a swimming cap when the
         hair is made of strands -- but a sculpted shell is not strands,
         and at this vertex spacing the jitter is a staircase rather
         than a raggedness. */
      const SHP = FILM ? { drop: SH.drop, side: SH.side, undulate: SH.undulate,
                           undFreq: SH.undFreq, ragged: .015, smoothEdge: 9 } : {};
      const cap = scalp(body, B.index, nrm, mid, Object.assign(
        { front:HL, thick:FILM ? gapS * .055 : .030, puff:PUFF }, SHP));
      const und = scalp(body, B.index, nrm, mid, Object.assign(
        { front:capFront(fig.hair, HL), thick:FILM ? gapS * .055 : .030, puff:PUFF }, SHP));
      if(und){
        add({ position:und.pos, normal:und.nrm, index:und.tris, n:und.pos.length/3 },
            capMat(hairHex), 'cap', false, false, true);
      }
      /* Cards only at the hem now, and few of them: the shell carries
         the mass and the shape, and the loose ends at the bottom are
         the one place a hard silhouette would give it away. */
      /* No cards at all under the film look. They were there to soften
         the hem and every version of them read as debris stuck to the
         side of the head; the shell's own edge is cleaner than anything
         they added. */
      if(cap && !FILM)
        add(buildHair(cap.pos, cap.nrm, cap.tris, hs, 7, 8, null),
            cardMat(hairHex), 'hair', false, true, true);
    }

    /* Now that every part exists, the contact shadows. Everything is an
       occluder -- hair occludes a forehead, a sleeve occludes the arm in
       it, a shoe occludes an ankle -- but only the parts whose material
       reads a vertex colour take the result. */
    {
      /* The contact shadows are the one part of a rebuild that is not
         nearly free -- a couple of hundred milliseconds -- so a caller
         dragging a slider can ask for them to be skipped and put them
         back when the drag ends.
           v.update(fig, type, { fast: true })
         Hair is weighted down: a cell with hair cards in it is mostly
         air, and at full weight the head of hair round a face occludes
         the whole face rather than casting a fringe shadow on it. */
      const fast = fast2;
      const grid = (fast || FILM) ? null : buildOcclusionGrid(parts.map(p2 => ({
        position: p2.d.position, weight: p2.soft ? .40 : 1 })));
      for(const p2 of parts){
        if(!p2.shaded) continue;
        const g2 = sampleOcclusion(grid, p2.d.position, p2.d.normal,
                                   { strength:.70, floor:.44, reach:1.2 });
        // and smoothed over the part's own surface, or the voxel grid
        // shows through as blotches on a face seen close up
        if(g2) relaxScalar(g2, p2.d.index, p2.d.position.length / 3, 4);
        const cr = p2.d.__crease;
        const n2 = p2.d.position.length / 3;
        const c = new Float32Array(n2 * 3);
        for(let i = 0; i < n2; i++){
          const v2 = (g2 ? g2[i] : 1) * (cr ? cr[i] : 1);
          c[i*3] = c[i*3+1] = c[i*3+2] = v2;
        }
        p2.d.color = c;
      }
      for(const p2 of parts){
        const m = geom(p2.d);
        m.material = DEF.attach(p2.mat, !!p2.d.__expr, !!p2.d.__arm);
        /* Hair does not go in the shadow map under the film look.
           A thousand alpha-tested cards resolved at eight millimetres a
           texel do not cast a fringe shadow, they cast a handful of
           hard grey blobs, and on a turned cheek that is the single
           loudest thing in the picture. The contact-shadow pass already
           darkens a forehead under a fringe, smoothly and in the
           geometry's own neighbourhood, which is the shadow that was
           actually wanted. */
        if(FILM && (p2.tag === 'hair' || p2.tag === 'cap' ||
                    p2.tag === 'brows' || p2.tag === 'lashes'))
          m.castShadow = false;
        /* And skin does not RECEIVE the shadow map.

           A shadow map covering a whole figure resolves a cheek at
           about seven millimetres a texel, and a cheek on a turned head
           sits almost edge-on to the key -- which is the exact
           condition for shadow acne. It showed as a hard-edged grey
           lobe across the cheekbone, and it survived being blamed on
           the blush map, the painted shading, the crease pass, the
           occlusion grid, the curvature estimate and the hair's own
           shadow, every one of which was tested and exonerated before
           the light was.

           No amount of bias fixes a surface that is parallel to the
           light; what fixes it is not asking. The shadow that matters
           on skin is the contact shadow, which this renderer already
           computes per-vertex over the geometry's own neighbourhood --
           a sleeve on an arm, a fringe on a forehead, a chin on a neck
           -- and that pass sees every part, including the ones that no
           longer go in the map. The map keeps doing what it is good at:
           the figure on the floor, and cloth on cloth. */
        if(FILM && p2.tag === 'body') m.receiveShadow = false;
        /* The parts that ride on the head are rigid objects on a group
           that turns; everything else is deformed in its own vertex
           shader. Both use the same pivot and the same angles, so a
           vertex at full head weight lands in exactly the same place by
           either route and the hair does not slide off. */
        group.add(m);
        if(p2.tag === 'brows') browMesh = m;
        if(p2.tag === 'lashes') lashMeshes.push(m);
      }
    }

    /* Where the body's own joints are, handed to the deformer. All of
       it is measured off the posed figure rather than guessed, so a
       slider that lengthens the neck moves the pivot the head turns
       about along with it. */
    {
      const U = DEF.uniforms, A1 = Bd2.axis['1'], A2 = Bd2.axis['-1'];
      const nk = Bd2.neck;
      U.uNeck.value.set(0, nk[1] - Bd2.h * .012, Bd2.sz);
      // the ramp from 'this is the shoulder' to 'this is the head'
      U.uNeckY.value.set(nk[1] - Bd2.h * .035, eyeY2 - gapS * 1.02);
      U.uChestC.value.set(0, Bd2.sy - Bd2.h * .105, Bd2.sz + Bd2.h * .022);
      U.uChestR.value.set(Bd2.h * .105, Bd2.h * .0055);
      U.uShR.value.set(A1.S[0], A1.S[1], A1.S[2]);
      U.uShL.value.set(A2.S[0], A2.S[1], A2.S[2]);
      U.uArmD.value.set(Math.abs(A1.d[0]), A1.d[1], A1.d[2]);
      U.uArmT.value.set(A1.L * .03, A1.L * .26);
      U.uArmR.value.set(A1.L * .15, A1.L * .27);
      const ER = AW['1'].elbow, EL = AW['-1'].elbow;
      U.uElR.value.set(ER[0], ER[1], ER[2]);
      U.uElL.value.set(EL[0], EL[1], EL[2]);
    }

    /* headGroup turns about the neck, so it is PLACED at the neck and
       everything in it is pulled back by the same vector. The meshes'
       own coordinates are absolute, so this leaves them exactly where
       they were and makes the rotation happen about the right point. */
    {
      const nk = DEF.uniforms.uNeck.value;
      headGroup.position.copy(nk);
      for(const c of headGroup.children) c.position.sub(nk);
      browY0 = 0; lashY0 = lashMeshes.map(() => 0);
      headY0 = nk.y;
      {
        const C = DEF.uniforms.uChestC.value, R = DEF.uniforms.uChestR.value.x || 1;
        const dx = (nk.x - C.x) / R, dy = (nk.y - C.y) / R, dz = (nk.z - C.z) / R;
        headCW = Math.exp(-(dx*dx + dy*dy + dz*dz));
      }
      faceScale = gapS;
    }

    const bb = new THREE.Box3().setFromObject(group);
    const c0 = bb.getCenter(new THREE.Vector3());
    const span = bb.max.y - bb.min.y;
    group.position.set(-c0.x, -bb.min.y, -c0.z);
    /* Frame on a FIXED height, not on the figure's own. Fitting the
       camera to each figure normalises height straight back out -- the
       height slider moved the mesh and the picture never changed, which
       in a body editor is the one thing it must not do. The first figure
       built sets the reference and every later one is measured against
       it. */
    if(!refSpan) refSpan = span;
    rig(refSpan);
    bbMinY = bb.min.y; bbCx = c0.x; bbCz = c0.z;
    if(!pivot){ pivot = new THREE.Group(); scene.add(pivot); }
    pivot.add(group);
    camFor();
    render();
    return performance.now() - t0;
  }

  /* Three framings, measured off the FIXED reference height rather than
     the figure's own -- same reason the camera does not fit itself to
     each figure: a height slider that moves the mesh and not the picture
     is a height slider that does nothing. */
  const FRAMES = { full:[1.060, .520], torso:[.520, .720], head:[.245, .920] };
  function camFor(){
    const S = refSpan || 1;
    const f = FRAMES[frameMode] || FRAMES.full;
    const h = S * f[0], y = S * f[1];
    if(group) group.position.set(-bbCx, -bbMinY - y, -bbCz);
    if(pivot) pivot.position.set(0, y, 0);
    pivotY0 = y;
    const dist = (h * .56) / Math.tan(22*Math.PI/360);
    cam.position.set(0, y, dist); cam.lookAt(0, y, 0);
  }
  function setFrame(mode){
    frameMode = FRAMES[mode] ? mode : 'full';
    // a close framing tolerates more tilt than a full-length one
    if(frameMode === 'full') pitch = Math.max(-.26, Math.min(.26, pitch));
    camFor(); render();
  }

  let rigged = 0;
  function rig(span){
    if(rigged) return;
    rigged = 1;
    /* A toon material reads no environment, so without an ambient term
       there is no floor under the figure at all and the whole thing
       renders at whatever the ramp's bottom step happens to be -- which
       came out as mud. Flat shading wants the light split between a
       constant and ONE direction, and nothing else: a second direction
       puts a second terminator on the face and two soft-edged shadow
       shapes crossing each other is exactly what this look is not. */
    if(FILM) scene.add(new THREE.AmbientLight(0xffffff, .62));
    const key = new THREE.DirectionalLight(FILM ? 0xffffff : 0xfff1e2, FILM ? .64 : 1.45);
    /* Further round under the flat look. A nearly frontal key puts
       the whole face on one step of the ramp and the result is a
       sticker: what makes a flat face read as a head is one clean
       division between a lit side and a shade side. */
    if(FILM) key.position.set(-span*1.00, span*.86, span*.52);
    else     key.position.set(-span*.7,  span*1.05, span*.85);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -span*.45; key.shadow.camera.right = span*.45;
    key.shadow.camera.top = span*1.1; key.shadow.camera.bottom = -span*.1;
    key.shadow.camera.far = span*4; key.shadow.bias = -.0012;
    key.shadow.normalBias = span*.013; key.shadow.radius = FILM ? 10 : 6;
    scene.add(key);
    const fill = new THREE.DirectionalLight(FILM ? 0xffffff : 0xa8c4ec, FILM ? 0 : .50);
    fill.position.set(span*.9, span*.45, span*.7); scene.add(fill);
    const rimL = new THREE.DirectionalLight(FILM ? 0xffffff : 0xffeedc, FILM ? 0 : 1.65);
    rimL.position.set(span*.35, span*.9, -span*1.0); scene.add(rimL);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(span*6, span*6),
      new THREE.ShadowMaterial({ opacity: FILM ? .13 : .46 }));
    floor.rotation.x = -Math.PI/2; floor.receiveShadow = true; scene.add(floor);
  }
  /* One frame of being alive. Nine uniforms and four object transforms;
     no buffer is touched, which is the whole reason this can run at
     sixty while a rebuild takes a second. */
  function applyDrive(st){
    const U = DEF.uniforms;
    U.uBreath.value = st.breath;
    U.uHeadA.value.set(st.headX, st.headY);
    U.uExpr.value.set(st.blink, st.smile, st.wide);
    U.uArmA.value.set(st.armL, st.armR);
    U.uElbA.value.set(st.elbL, st.elbR);
    if(headGroup){
      // XYZ order is Rx * Ry, which is the order the shader turns the
      // skull in: yaw first, then pitch on the yawed head.
      headGroup.rotation.set(st.headY, st.headX, 0);
      /* The head lifts with the chest by exactly as much as the shader
         lifts the skull it sits on -- the same Gaussian, evaluated at
         the same point. Guessing a fraction here instead put four
         millimetres between the scalp and the hair on every breath. */
      headGroup.position.y = headY0 + st.breath * U.uChestR.value.y * headCW;
    }
    if(eyeGroup) for(const sk of eyeGroup.children){
      sk.rotation.y = st.eyeX; sk.rotation.x = st.eyeY;
    }
    // the lashes ride the lid down, and the brows ride a surprise up
    for(let i = 0; i < lashMeshes.length; i++)
      lashMeshes[i].position.y = lashY0[i] - st.blink * faceScale * .17;
    if(browMesh) browMesh.position.y = browY0 + st.browLift * faceScale * .15;
    if(pivot){
      pivot.position.y = pivotY0 + st.breath * (refSpan || 1) * .0012;
      pivot.rotation.z = st.sway * .0045;
    }
  }

  function tick(now){
    if(!alive) return;
    raf2 = requestAnimationFrame(tick);
    if(!living || !group) return;
    // a hidden tab should not be animating anything
    if(typeof document !== 'undefined' && document.hidden){ lastT = 0; return; }
    const dt = lastT ? (now - lastT) / 1000 : 1 / 60;
    lastT = now;
    applyDrive(drv.step(dt));
    render();
  }

  function render(){
    if(!alive) return;
    if(pivot){ pivot.rotation.y = yaw; pivot.rotation.x = pitch; }
    r.render(scene, cam);
  }
  function disposeTree(root){
    root.traverse(ob => {
      if(!ob.isMesh) return;
      ob.geometry.dispose();
      if(ob.material) ob.material.dispose();
    });
  }
  function spin(dx, dy){
    yaw += dx * .011;
    // a little tilt, firmly clamped: past about fifteen degrees a figure
    // standing on a shadow plane starts to look like it is falling over
    const lim = frameMode === 'full' ? 0.26 : 0.52;
    if(dy) pitch = Math.max(-lim, Math.min(lim, pitch + dy * .006));
    render();
  }
  function setYaw(a){ yaw = a; render(); }
  function snapshot(){ render(); return canvas.toDataURL('image/png'); }
  function dispose(){
    alive = false; cancelAnimationFrame(raf); cancelAnimationFrame(raf2);
    if(group) disposeTree(group);
    for(const k in SK) SK[k].dispose();
    STRAND.dispose(); PORE.dispose(); FABRIC.dispose(); SSS.dispose();
    if(scene.environment) scene.environment.dispose();
    r.dispose();
  }
  function setOnly(w){ only = w; }

  /* The canvas can change size -- the studio gives the figure the whole
     window and the window can be turned sideways. */
  function resize(w, h){
    if(!(w > 0 && h > 0)) return;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    r.setSize(w, h, false);
    cam.aspect = w / h; cam.updateProjectionMatrix();
    render();
  }

  /* The editor's whole layout -- which sliders exist, what they are
     called, which tab and group each one belongs to -- travels in the
     bundle. Handing it back here is what lets the panel build itself
     from the same table the morphs are applied from, so a slider added
     to sliders.py appears in the app with no JavaScript change. */
  /* Looking at something. x and y are -1..1 across the canvas, with y
     positive downward, and null means nothing in particular -- at which
     point she goes back to looking around the room on her own. */
  function look(x, y){ drv.lookAt(x, y); }
  function poke(){ drv.poke(); }
  function wave(){ drv.wave(); }
  function express(name){ drv.express(name); }
  function setLiving(on){
    living = !!on; lastT = 0;
    if(!living){ applyDrive(drv.step(0)); render(); }
  }

  raf2 = requestAnimationFrame(tick);

  return { update, spin, setYaw, setOnly, setFrame, snapshot, resize, dispose,
           look, poke, wave, express, setLiving,
           /* The idle state and a way to push it through by hand. A
              deformation that only ever happens inside a sixty-a-second
              loop is a deformation that can only be debugged by filming
              it; this makes every channel a thing a test can set and
              screenshot. */
           _drv: drv, _apply(){ applyDrive(drv); render(); },
           meta: B.head.sliders || null };
}
