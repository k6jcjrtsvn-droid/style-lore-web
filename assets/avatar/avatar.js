/* The shared avatar bundle, on the client.

   One file is downloaded once and cached forever; a member is then forty
   weights and a handful of ids. Everything here is typed-array views
   straight onto the downloaded buffer -- nothing is parsed into objects,
   because at 13,380 vertices and 140,000 morph entries the parsing would
   cost more than the download. */
export async function loadBase(url){
  const buf = await (await fetch(url)).arrayBuffer();
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0),dv.getUint8(1),dv.getUint8(2),dv.getUint8(3));
  if(magic !== 'AVB1' && magic !== 'AVB2')
    throw new Error('not an avatar bundle');
  const hlen = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hlen)));
  const base = 8 + hlen;
  const at = k => { const b = head.blocks[k]; return { off: base + b.off, len: b.len }; };

  const pq = at('pos'), iq = at('idx'), uq = at('uv'), sq = at('src'), tq = at('targets');
  const posQ = new Uint16Array(buf, pq.off, pq.len / 2);
  const index = head.indexBytes === 2
    ? new Uint16Array(buf, iq.off, iq.len / 2)
    : new Uint32Array(buf, iq.off, iq.len / 4);
  const uvQ = new Uint16Array(buf, uq.off, uq.len / 2);
  const src = new Uint32Array(buf, sq.off, sq.len / 4);
  const tbuf = buf.slice(tq.off, tq.off + tq.len);   // own buffer: an entry is 8 or 10
  const tdv = new DataView(tbuf);                     // bytes, so views would be misaligned
  // AVB1 stored an absolute uint32 vertex index per entry. AVB2 stores
  // the gap from the previous one as a uint16, which is two bytes less
  // per entry and far more compressible -- the entries of a target are
  // in ascending order, so the gaps are small numbers.
  const tStride = head.targetStride || 10;
  const tDelta  = head.targetIndex === 'delta16';

  const n = head.n;
  // base-mesh vertex id -> our vertex. part() dedupes, so this is 1:1.
  let maxSrc = 0;
  for(let i = 0; i < n; i++) if(src[i] > maxSrc) maxSrc = src[i];
  const back = new Int32Array(maxSrc + 1).fill(-1);
  for(let i = 0; i < n; i++) back[src[i]] = i;

  const rest = new Float32Array(n * 3);
  const mn = head.posMin, sc = head.posScale;
  for(let i = 0; i < n; i++)
    for(let k = 0; k < 3; k++)
      rest[i*3+k] = mn[k] + posQ[i*3+k] / 65535 * sc[k];

  const uv = new Float32Array(n * 2);
  for(let i = 0; i < n * 2; i++) uv[i] = uvQ[i] / 65535;

  // the helper groups: eyes, lashes, jaw. Not drawn, but the client needs
  // them morphed -- they place the eyeballs, set the hairline the scalp is
  // cut at, and anchor the stylisation.
  const hq = at('hsrc'), hp = at('hpos');
  const hsrc = new Uint32Array(buf, hq.off, hq.len / 4);
  const hrest = new Float32Array(buf.slice(hp.off, hp.off + hp.len));
  const hn = head.hn;
  let maxH = 0;
  for(let i = 0; i < hn; i++) if(hsrc[i] > maxH) maxH = hsrc[i];
  const hback = new Int32Array(maxH + 1).fill(-1);
  for(let i = 0; i < hn; i++) hback[hsrc[i]] = i;

  // the arm classification, measured once on the neutral body at build
  // time and shipped. (t, r) along the arm for every vertex that is on
  // one; the scan that finds them is not ported, see body.js.
  const cq = at('cls');
  const cdv = new DataView(buf.slice(cq.off, cq.off + cq.len));
  const cls = Object.create(null);
  const cscale = head.ref.clsScale;
  for(let p = 0; p + 8 <= cq.len; p += 8){
    const bi = cdv.getUint32(p, true);
    const oi = bi < back.length ? back[bi] : -1;
    if(oi < 0) continue;
    cls[oi] = [cdv.getInt16(p+4, true)/cscale, cdv.getInt16(p+6, true)/cscale];
  }

  const byName = {};
  head.targets.forEach(t => { byName[t.name] = t; });

  return { head, n, index, uv, rest, back, tdv, byName, cls,
           hn, hrest, hback, helpers: head.helpers,
           tStride, tDelta, tScale: head.targetScale };
}

/* mix: [[targetName, weight], ...] -- the same shape the Python pipeline
   takes, so a figure built here and a figure built there are the same
   figure. */
export function applyMix(B, mix, out, hout){
  const v = out || new Float32Array(B.rest.length);
  const h = hout || new Float32Array(B.hrest.length);
  v.set(B.rest); h.set(B.hrest);
  for(const [name, w] of mix){
    if(!w) continue;
    const t = B.byName[name];
    if(!t) continue;
    let p = t.off, bi = 0;
    const st = B.tStride, dl = B.tDelta;
    for(let e = 0; e < t.count; e++, p += st){
      if(dl) bi += B.tdv.getUint16(p, true);
      else   bi  = B.tdv.getUint32(p, true);
      const q = p + (dl ? 2 : 4);
      const dx = B.tdv.getInt16(q,   true) / B.tScale * w;
      const dy = B.tdv.getInt16(q+2, true) / B.tScale * w;
      const dz = B.tdv.getInt16(q+4, true) / B.tScale * w;
      const oi = bi < B.back.length ? B.back[bi] : -1;
      if(oi >= 0){ v[oi*3] += dx; v[oi*3+1] += dy; v[oi*3+2] += dz; }
      const hi = bi < B.hback.length ? B.hback[bi] : -1;
      if(hi >= 0){ h[hi*3] += dx; h[hi*3+1] += dy; h[hi*3+2] += dz; }
    }
  }
  return { body: v, helper: h };
}

/* The centroid of a helper group, in the morphed pose. */
export function groupCentre(B, h, name){
  const ids = B.helpers[name];
  if(!ids || !ids.length) return null;
  const c = [0, 0, 0];
  for(const i of ids){ c[0] += h[i*3]; c[1] += h[i*3+1]; c[2] += h[i*3+2]; }
  return [c[0]/ids.length, c[1]/ids.length, c[2]/ids.length];
}

/* The same stylisation the pipeline bakes, so the client and the build
   agree. Landmarks come in rather than being found here, because the eye
   helpers are not part of the drawable body. */
export function styliseHead(v, eyeY, eyeZ, gap, headK){
  const chin = eyeY - gap * 7.0, neck = chin - gap * 3.4;
  const py = chin, pz = eyeZ;
  for(let i = 0; i < v.length; i += 3){
    let t = (v[i+1] - neck) / ((chin - neck) || 1);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    t = t * t * (3 - 2 * t);
    if(t <= 0) continue;
    const k = 1 + (headK - 1) * t;
    v[i]   *= k;
    v[i+1]  = py + (v[i+1] - py) * k;
    v[i+2]  = pz + (v[i+2] - pz) * k;
  }
  return v;
}

/* Reshape a region of the mesh by scaling it about a point.

   A morph target can only say more or less of something a human being
   varies by, and an animated face is not a human being with the dials
   turned up: its eyes are a third of the width of its head, its nose is
   a quarter the length of a real one, and its cranium is the size of
   the rest of the face again. No combination of targets authored from
   human scans reaches that, which is why turning the eye-size slider up
   made a person with large eyes rather than a drawn character.

   So the proportions are a warp instead. Each blob is a centre, three
   radii, and three scale factors, with an optional gate so a blob can
   take the skull without taking the jaw with it. Everything falls off
   smoothly to nothing at the edge of its ellipsoid, so no blob can tear
   the mesh however hard it is pushed -- and every array that describes
   the same head goes through the same warp, which is how the eyeballs,
   the lashes and the teeth stay in the face when the face changes. */
export function warp(arrays, blobs){
  const sm = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  for(const b of blobs){
    const c = b.c, r = b.r, k = b.s;
    const rx = r[0] || 1e-6, ry = r[1] || 1e-6, rz = r[2] || 1e-6;
    const g = b.gate;                       // [y0, y1]: 0 at y0, 1 at y1
    for(const v of arrays){
      if(!v) continue;
      for(let i = 0; i < v.length; i += 3){
        const dx = v[i] - c[0], dy = v[i+1] - c[1], dz = v[i+2] - c[2];
        const ax = dx / rx, ay = dy / ry, az = dz / rz;
        const d = Math.sqrt(ax*ax + ay*ay + az*az);
        if(d >= 1) continue;
        let w = 1 - sm(d);
        if(g) w *= sm((v[i+1] - g[0]) / ((g[1] - g[0]) || 1e-6));
        if(w <= 1e-4) continue;
        const t = b.t;
        v[i]   = c[0] + dx * (1 + (k[0] - 1) * w) + (t ? t[0] * w : 0);
        v[i+1] = c[1] + dy * (1 + (k[1] - 1) * w) + (t ? t[1] * w : 0);
        v[i+2] = c[2] + dz * (1 + (k[2] - 1) * w) + (t ? t[2] * w : 0);
      }
    }
  }
}

/* The blobs that turn a scanned adult face into a drawn one, in units
   of the distance between the eyes. Measured against the base head:
   eyes 0.571 apart, chin to crown 2.050, eyes half way down it.

   A modern animated heroine is about six heads tall rather than eight;
   her eyes sit BELOW the middle of her head because the cranium above
   them is enormous; her nose is a short upturned button with almost no
   bridge; her jaw and chin are small and round; her cheeks are full and
   carried high. Each of those is one blob. */
export function toonBlobs(eyeL, eyeR, chinY, opt){
  const o = opt || {};
  const g = Math.abs(eyeL[0] - eyeR[0]) || 1;
  const eyeY = (eyeL[1] + eyeR[1]) * .5, eyeZ = (eyeL[2] + eyeR[2]) * .5;
  const A = o.amount == null ? 1 : o.amount;      // 0 = off, 1 = full
  const mix = (a, b2) => 1 + (b2 - 1) * A;
  const face = eyeZ + g * .62;                    // roughly the facial plane
  return [
    // the cranium: wider and deeper more than taller, and only above
    // the brow, so the eye line ends up low on a round skull. Pushing
    // it up instead of out gave a lightbulb.
    { c:[0, eyeY + g * .12, eyeZ - g * .25], r:[g*2.9, g*3.2, g*2.9],
      gate:[eyeY + g * .02, eyeY + g * 1.05],
      s:[mix(1,1.21), mix(1,1.10), mix(1,1.26)] },
    // the jaw and chin: much shorter and narrower. A drawn face is
    // almost all cranium and eyes; what is left under them is small.
    { c:[0, eyeY - g * .55, eyeZ + g * .10], r:[g*2.6, g*3.0, g*2.6],
      gate:[eyeY - g * .14, eyeY - g * 1.25],
      /* Narrowing the jaw was overdone to begin with and gave an elf.
         A drawn face is ROUND: wide at the cheekbones, a soft curve
         down to a small chin, and short. The shortening is what does
         the work; the narrowing only has to stop the jaw being square. */
      s:[mix(1,0.92), mix(1,0.76), mix(1,0.91)] },
    // the eyes, each about its own ball. NOT pushed forward: scaling
    // one up in z as well turned the eyeball into a sphere stuck on
    // the front of the face with no lid over it.
    /* A drawn face has no brow ridge. The forehead curves straight
       into the socket, which is why the eyes sit ON the face instead of
       in two caves -- and the caves were most of what still read as a
       scanned adult however big the eyes got. */
    { c:[0, eyeY + g * .52, eyeZ + g * .62], r:[g*2.2, g*0.82, g*1.30],
      s:[mix(1,1.00), mix(1,1.00), mix(1,0.84)] },
    { c:eyeL, r:[g*1.34, g*1.18, g*1.30], t:[0, 0, g * .09 * A],
      s:[mix(1,1.56), mix(1,1.54), mix(1,0.98)] },
    { c:eyeR, r:[g*1.34, g*1.18, g*1.30], t:[0, 0, g * .09 * A],
      s:[mix(1,1.56), mix(1,1.54), mix(1,0.98)] },
    // the nose, scaled about its ROOT so the tip comes up and back --
    // which is what makes it a button rather than a small long nose
    { c:[0, eyeY - g * .08, eyeZ + g * .34], r:[g*0.95, g*1.25, g*1.15],
      s:[mix(1,0.70), mix(1,0.56), mix(1,0.64)] },
    // and a tip: a drawn nose is nothing but a small ball with two
    // dots under it, and shrinking the whole nose evenly took the ball
    // away with everything else and left a smudge.
    { c:[0, eyeY - g * .82, eyeZ + g * .74], r:[g*0.42, g*0.38, g*0.46],
      s:[mix(1,1.26), mix(1,1.22), mix(1,1.22)] },
    // cheeks, forward and up
    { c:[ g*0.80, eyeY - g*0.62, face - g*0.14], r:[g*1.15, g*1.20, g*1.10],
      s:[mix(1,1.14), mix(1,1.05), mix(1,1.16)] },
    { c:[-g*0.80, eyeY - g*0.62, face - g*0.14], r:[g*1.15, g*1.20, g*1.10],
      s:[mix(1,1.14), mix(1,1.05), mix(1,1.16)] },
    // the mouth: smaller, and lifted toward the nose. On a face whose
    // jaw has just been shortened, a mouth left where it was sits far
    // too low -- the gap under it is most of what still read as adult.
    { c:[0, eyeY - g * 1.02, eyeZ + g * .52], r:[g*0.92, g*0.78, g*0.95],
      t:[0, g * 0.07 * A, 0],
      s:[mix(1,0.80), mix(1,0.82), mix(1,0.96)] },
    // the muzzle. A human jaw carries the mouth forward on a mass of
    // bone that a drawn face does not have: under the nose it goes
    // almost straight down to the chin. Flattening it is what stops
    // the lower face reading as a snout.
    { c:[0, eyeY - g * 1.18, eyeZ + g * .42], r:[g*1.45, g*1.15, g*1.25],
      s:[mix(1,1.00), mix(1,1.00), mix(1,0.86)] },
    // and the chin itself: small and round, lifted toward the mouth
    { c:[0, eyeY - g * 1.62, eyeZ + g * .46], r:[g*1.05, g*0.95, g*1.05],
      t:[0, g * 0.10 * A, 0],
      s:[mix(1,0.86), mix(1,0.80), mix(1,0.90)] },
  ];
}

export function normals(v, index, out){
  const N = out || new Float32Array(v.length);
  N.fill(0);
  for(let f = 0; f < index.length; f += 3){
    const a = index[f]*3, b = index[f+1]*3, c = index[f+2]*3;
    const ux = v[b]-v[a], uy = v[b+1]-v[a+1], uz = v[b+2]-v[a+2];
    const wx = v[c]-v[a], wy = v[c+1]-v[a+1], wz = v[c+2]-v[a+2];
    const nx = uy*wz-uz*wy, ny = uz*wx-ux*wz, nz = ux*wy-uy*wx;
    N[a]+=nx; N[a+1]+=ny; N[a+2]+=nz;
    N[b]+=nx; N[b+1]+=ny; N[b+2]+=nz;
    N[c]+=nx; N[c+1]+=ny; N[c+2]+=nz;
  }
  for(let i = 0; i < N.length; i += 3){
    const L = Math.hypot(N[i], N[i+1], N[i+2]) || 1;
    N[i]/=L; N[i+1]/=L; N[i+2]/=L;
  }
  return N;
}

/* Kibbe type -> morph weights. A port of kibbe.shape_for(), reading the
   tables out of the bundle so there is only ever one copy of them. */
const CANCEL = [
  ['torso/torso-scale-vert-incr','torso/torso-scale-vert-decr'],
  ['torso/torso-scale-horiz-incr','torso/torso-scale-horiz-decr'],
  ['hip/hip-scale-horiz-incr','hip/hip-scale-horiz-decr'],
  ['stomach/stomach-tone-incr','stomach/stomach-tone-decr'],
  ['breast/breast-volume-vert-up','breast/breast-volume-vert-down'],
  ['hip/hip-waist-up','hip/hip-waist-down'],
  ['armslegs/lowerlegs-height-incr','armslegs/lowerlegs-height-decr'],
];
for(const side of ['l','r'])
  for(const [a,b] of [['upperleg-scale-vert-incr','upperleg-scale-vert-decr'],
                      ['upperarm-scale-horiz-incr','upperarm-scale-horiz-decr']])
    CANCEL.push(['armslegs/' + side + '-' + a, 'armslegs/' + side + '-' + b]);

export function shapeFor(B, vec){
  const K = B.head.kibbe;
  const out = {};
  for(const fam in vec){
    const w = vec[fam];
    if(fam === 'mod' || !w) continue;
    const tbl = K.family[fam];
    if(!tbl) continue;
    for(const t in tbl) out[t] = (out[t] || 0) + tbl[t] * w;
  }
  const mod = vec.mod || 0;
  if(mod){
    const src = mod > 0 ? K.modYang : K.modYin;
    for(const t in src) out[t] = (out[t] || 0) + src[t] * Math.abs(mod);
  }
  // Opposing targets cancel rather than fight: a blend that asks for both
  // a longer and a shorter torso should get neither, not both applied.
  for(const [a, b] of CANCEL){
    if(a in out && b in out){
      const d = out[a] - out[b];
      out[a] = Math.max(0, d); out[b] = Math.max(0, -d);
    }
  }
  const list = [];
  for(const t of Object.keys(out).sort())
    if(out[t] > 0.004) list.push([t, Math.min(1, Math.round(out[t]*1000)/1000)]);
  return list;
}

/* The macro blend the pipeline measures its landmarks against. */
export const MACRO_NEUTRAL = [
  ['macrodetails/caucasian-female-young', .50],
  ['macrodetails/african-female-young', .28],
  ['macrodetails/asian-female-young', .22],
];

/* The editor's own sliders, as morph weights.

   Twelve for the body and fifteen for the face, each 0..1 with 0.5
   neutral, each mapped to a list of targets for the way up and another
   for the way down. The table lives in the bundle, exported from
   sliders.py at pack time, so there is one copy of it. */
export function sliderMix(B, body, face){
  const S = B.head.sliders;
  if(!S) return [];
  const out = {};
  const take = (tbl, vals) => {
    if(!vals) return;
    for(const key in tbl){
      const v = +vals[key];
      if(vals[key] == null || !isFinite(v)) continue;
      // Most sliders are a pair with their neutral in the middle. A few
      // only add -- a face-shape blend has no opposite -- and those
      // carry their own origin of 0, so the whole range is the blend.
      const e = tbl[key];
      const o = e.length > 2 && e[2] != null ? +e[2] : 0.5;
      const d = v >= o ? (o < 1 ? (v - o) / (1 - o) : 0)
                       : (o > 0 ? -(o - v) / o : 0);
      if(Math.abs(d) < 0.02) continue;
      const list = d > 0 ? e[0] : e[1];
      if(!list) continue;
      for(const [t, w] of list) out[t] = (out[t] || 0) + w * Math.abs(d);
    }
  };
  take(S.body, body);
  take(S.face, face);
  const list = [];
  for(const t of Object.keys(out).sort())
    if(out[t] > 0.004) list.push([t, Math.min(1, Math.round(out[t]*1000)/1000)]);
  return list;
}
