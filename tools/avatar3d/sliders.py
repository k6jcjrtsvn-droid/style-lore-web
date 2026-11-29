"""The app's sliders, as MakeHuman targets.

   Every slider is 0..1. Most sit at 0.5 in the middle, and each one is
   a pair of lists -- what to apply going up from the middle, and what
   to apply going down -- so a slider in the middle contributes nothing
   and a slider at either end contributes its full list. A few sliders
   only add (a head-shape blend has no opposite); those carry a third
   element, their origin, which is 0.

   This table ships inside the bundle rather than being retyped in
   JavaScript, for the same reason the Kibbe tables do: a second copy is
   a copy that drifts, and the first browser-side attempt at one invented
   target names that do not exist, so every weight was silently dropped.

   The twenty-seven sliders the app shipped with are all still here under
   their original ids, because a figure saved last week has to come back
   looking the way its owner left it. Everything after them is new."""

def _lr(name, w=1.0):
    """A target that exists once per side."""
    return [('armslegs/l-' + name, w), ('armslegs/r-' + name, w)]

def _face_lr(folder, name, w=1.0):
    return [(folder + '/l-' + name, w), (folder + '/r-' + name, w)]

def _pair(folder, stem, up, dn, w=1.0):
    """The common case: one target up, one down, in one folder."""
    return ([('%s/%s-%s' % (folder, stem, up), w)],
            [('%s/%s-%s' % (folder, stem, dn), w)])

def _pair_lr(folder, stem, up, dn, w=1.0):
    return (_face_lr(folder, '%s-%s' % (stem, up), w),
            _face_lr(folder, '%s-%s' % (stem, dn), w))

def _pair_al(stem, up, dn, w=1.0):
    return (_lr('%s-%s' % (stem, up), w), _lr('%s-%s' % (stem, dn), w))

def _add(target, w=1.0):
    """A slider with no opposite: neutral at 0, full at 1."""
    return ([(target, w)], [], 0.0)


# ---------------------------------------------------------------- body

BODY = {
 # --- frame
 'height':      ([('armslegs/lowerlegs-height-incr', 1.0), ('armslegs/upperlegs-height-incr', 1.0),
                  ('torso/torso-scale-vert-incr', .35)],
                 [('armslegs/lowerlegs-height-decr', 1.0), ('armslegs/upperlegs-height-decr', 1.0),
                  ('torso/torso-scale-vert-decr', .35)]),
 'shoulders':   ([('torso/torso-scale-horiz-incr', 1.0), ('torso/torso-vshape-incr', .55)],
                 [('torso/torso-scale-horiz-decr', 1.0), ('torso/torso-vshape-decr', .55)]),
 'chest':       ([('breast/breast-volume-vert-up', .85), ('breast/breast-point-incr', .45),
                  ('torso/torso-muscle-pectoral-incr', .35)],
                 [('breast/breast-volume-vert-down', .85), ('breast/breast-point-decr', .45),
                  ('torso/torso-muscle-pectoral-decr', .35)]),
 'torso':       _pair('torso', 'torso', 'scale-vert-incr', 'scale-vert-decr'),
 'waist':       ([('stomach/stomach-pregnant-incr', .55), ('hip/hip-waist-up', .70),
                  ('stomach/stomach-tone-decr', .40)],
                 [('stomach/stomach-pregnant-decr', .55), ('hip/hip-waist-down', .70),
                  ('stomach/stomach-tone-incr', .40)]),
 'hips':        ([('hip/hip-scale-horiz-incr', 1.0), ('buttocks/buttocks-volume-incr', .70),
                  ('hip/hip-scale-depth-incr', .35)],
                 [('hip/hip-scale-horiz-decr', 1.0), ('buttocks/buttocks-volume-decr', .70),
                  ('hip/hip-scale-depth-decr', .35)]),
 'legs':        ([('armslegs/upperlegs-height-incr', 1.0), ('armslegs/lowerlegs-height-incr', 1.0)],
                 [('armslegs/upperlegs-height-decr', 1.0), ('armslegs/lowerlegs-height-decr', 1.0)]),
 # the knee rides up when the thigh is short and the shin long
 'knees':       ([('armslegs/upperlegs-height-decr', .70), ('armslegs/lowerlegs-height-incr', .70)],
                 [('armslegs/upperlegs-height-incr', .70), ('armslegs/lowerlegs-height-decr', .70)]),
 'arms':        (_lr('upperarm-scale-vert-incr') + _lr('lowerarm-scale-vert-incr'),
                 _lr('upperarm-scale-vert-decr') + _lr('lowerarm-scale-vert-decr')),
 'hands':       _pair_al('hand', 'scale-incr', 'scale-decr'),
 'feet':        _pair_al('foot', 'scale-incr', 'scale-decr'),
 'neck':        ([('neck/neck-scale-horiz-incr', 1.0), ('neck/neck-scale-depth-incr', .60)],
                 [('neck/neck-scale-horiz-decr', 1.0), ('neck/neck-scale-depth-decr', .60)]),

 # --- torso, in detail
 'torsoDepth':  _pair('torso', 'torso', 'scale-depth-incr', 'scale-depth-decr'),
 'vShape':      _pair('torso', 'torso', 'vshape-incr', 'vshape-decr'),
 'lats':        _pair('torso', 'torso', 'muscle-dorsi-incr', 'muscle-dorsi-decr'),
 'pecs':        _pair('torso', 'torso', 'muscle-pectoral-incr', 'muscle-pectoral-decr'),

 # --- stomach
 'belly':       _pair('stomach', 'stomach', 'pregnant-incr', 'pregnant-decr'),
 'abs':         _pair('stomach', 'stomach', 'tone-incr', 'tone-decr'),
 'navelHeight': _pair('stomach', 'stomach', 'navel-up', 'navel-down'),
 'navelDepth':  _pair('stomach', 'stomach', 'navel-out', 'navel-in'),

 # --- hips and seat
 'hipDepth':    _pair('hip', 'hip', 'scale-depth-incr', 'scale-depth-decr'),
 'hipHeight':   _pair('hip', 'hip', 'scale-vert-incr', 'scale-vert-decr'),
 'waistLine':   _pair('hip', 'hip', 'waist-up', 'waist-down'),
 'glutes':      _pair('buttocks', 'buttocks', 'volume-incr', 'volume-decr'),
 'seatTone':    _pair('pelvis', 'pelvis', 'tone-incr', 'tone-decr'),

 # --- bust
 'bustVolume':  _pair('breast', 'breast', 'volume-vert-up', 'volume-vert-down'),
 'bustLift':    _pair('breast', 'breast', 'trans-up', 'trans-down'),
 'bustProject': _pair('breast', 'breast', 'point-incr', 'point-decr'),
 'bustSpacing': _pair('breast', 'breast', 'dist-incr', 'dist-decr'),

 # --- legs, in detail
 'thighLength': _pair('armslegs', 'upperlegs', 'height-incr', 'height-decr'),
 'calfLength':  _pair('armslegs', 'lowerlegs', 'height-incr', 'height-decr'),
 'thighWidth':  _pair_al('upperleg', 'scale-horiz-incr', 'scale-horiz-decr'),
 'thighDepth':  _pair_al('upperleg', 'scale-depth-incr', 'scale-depth-decr'),
 'thighMuscle': _pair_al('upperleg', 'muscle-incr', 'muscle-decr'),
 'thighFat':    _pair_al('upperleg', 'fat-incr', 'fat-decr'),
 'calfWidth':   _pair_al('lowerleg', 'scale-horiz-incr', 'scale-horiz-decr'),
 'calfDepth':   _pair_al('lowerleg', 'scale-depth-incr', 'scale-depth-decr'),
 'calfMuscle':  _pair_al('lowerleg', 'muscle-incr', 'muscle-decr'),
 'calfFat':     _pair_al('lowerleg', 'fat-incr', 'fat-decr'),
 'legBow':      _pair_al('leg', 'valgus-incr', 'valgus-decr'),

 # --- arms, in detail
 'upperArmLen':   _pair_al('upperarm', 'scale-vert-incr', 'scale-vert-decr'),
 'upperArmWidth': _pair_al('upperarm', 'scale-horiz-incr', 'scale-horiz-decr'),
 'upperArmDepth': _pair_al('upperarm', 'scale-depth-incr', 'scale-depth-decr'),
 'biceps':        _pair_al('upperarm', 'muscle-incr', 'muscle-decr'),
 'upperArmFat':   _pair_al('upperarm', 'fat-incr', 'fat-decr'),
 'delts':         _pair_al('upperarm', 'shoulder-muscle-incr', 'shoulder-muscle-decr'),
 'forearmLen':    _pair_al('lowerarm', 'scale-vert-incr', 'scale-vert-decr'),
 'forearmWidth':  _pair_al('lowerarm', 'scale-horiz-incr', 'scale-horiz-decr'),
 'forearmDepth':  _pair_al('lowerarm', 'scale-depth-incr', 'scale-depth-decr'),
 'forearmMuscle': _pair_al('lowerarm', 'muscle-incr', 'muscle-decr'),
 'forearmFat':    _pair_al('lowerarm', 'fat-incr', 'fat-decr'),
 'fingerLength':  _pair_al('hand', 'fingers-length-incr', 'fingers-length-decr'),
 'fingerThick':   _pair_al('hand', 'fingers-diameter-incr', 'fingers-diameter-decr'),
 'fingerSpread':  _pair_al('hand', 'fingers-distance-incr', 'fingers-distance-decr'),

 # --- neck, in detail
 'neckWidth':   _pair('neck', 'neck', 'scale-horiz-incr', 'scale-horiz-decr'),
 'neckLength':  _pair('neck', 'neck', 'scale-vert-incr', 'scale-vert-decr'),
 'neckDepth':   _pair('neck', 'neck', 'scale-depth-incr', 'scale-depth-decr'),
 'nape':        _pair('neck', 'neck', 'back-scale-depth-incr', 'back-scale-depth-decr'),
 'underChin':   _pair('neck', 'neck', 'double-incr', 'double-decr'),
}


# ---------------------------------------------------------------- face

FACE = {
 # --- the twenty-seven, unchanged
 'headSize':   ([('head/head-scale-horiz-incr', .85), ('head/head-scale-vert-incr', .85),
                 ('head/head-scale-depth-incr', .60)],
                [('head/head-scale-horiz-decr', .85), ('head/head-scale-vert-decr', .85),
                 ('head/head-scale-depth-decr', .60)]),
 'forehead':   ([('forehead/forehead-scale-vert-incr', 1.0), ('forehead/forehead-trans-forward', .45)],
                [('forehead/forehead-scale-vert-decr', 1.0), ('forehead/forehead-trans-backward', .45)]),
 'cheeks':     (_face_lr('cheek', 'cheek-bones-incr') + _face_lr('cheek', 'cheek-volume-incr', .55),
                _face_lr('cheek', 'cheek-bones-decr') + _face_lr('cheek', 'cheek-volume-decr', .55)),
 'jaw':        ([('chin/chin-jaw-drop-incr', .55), ('chin/chin-width-incr', 1.0),
                 ('chin/chin-bones-incr', .70)],
                [('chin/chin-jaw-drop-decr', .55), ('chin/chin-width-decr', 1.0),
                 ('chin/chin-bones-decr', .70)]),
 'chin':       ([('chin/chin-height-incr', 1.0), ('chin/chin-prominent-incr', .55)],
                [('chin/chin-height-decr', 1.0), ('chin/chin-prominent-decr', .55)]),
 'eyeSize':    _pair_lr('eyes', 'eye', 'scale-incr', 'scale-decr'),
 'eyeSpace':   _pair_lr('eyes', 'eye', 'trans-out', 'trans-in'),
 'eyeTilt':    (_face_lr('eyes', 'eye-corner1-up') + _face_lr('eyes', 'eye-corner2-down', .65),
                _face_lr('eyes', 'eye-corner1-down') + _face_lr('eyes', 'eye-corner2-up', .65)),
 'browThick':  ([], []),   # the brows are strands, not a morph; view.js reads this
 'browHeight': _pair('eyebrows', 'eyebrows', 'trans-up', 'trans-down'),
 'noseWidth':  ([('nose/nose-scale-horiz-incr', 1.0), ('nose/nose-nostrils-width-incr', .60)],
                [('nose/nose-scale-horiz-decr', 1.0), ('nose/nose-nostrils-width-decr', .60)]),
 'noseLength': _pair('nose', 'nose', 'scale-vert-incr', 'scale-vert-decr'),
 'mouthWidth': _pair('mouth', 'mouth', 'scale-horiz-incr', 'scale-horiz-decr'),
 'lips':       ([('mouth/mouth-upperlip-volume-incr', 1.0), ('mouth/mouth-lowerlip-volume-incr', 1.0),
                 ('mouth/mouth-scale-vert-incr', .40)],
                [('mouth/mouth-upperlip-volume-decr', 1.0), ('mouth/mouth-lowerlip-volume-decr', 1.0),
                 ('mouth/mouth-scale-vert-decr', .40)]),
 'ears':       _pair_lr('ears', 'ear', 'scale-incr', 'scale-decr'),

 # --- skull
 'headWidth':  _pair('head', 'head', 'scale-horiz-incr', 'scale-horiz-decr'),
 'headHeight': _pair('head', 'head', 'scale-vert-incr', 'scale-vert-decr'),
 'headDepth':  _pair('head', 'head', 'scale-depth-incr', 'scale-depth-decr'),
 'backHead':   _pair('head', 'head', 'back-scale-depth-incr', 'back-scale-depth-decr'),
 'headAngle':  _pair('head', 'head', 'angle-out', 'angle-in'),
 'headAge':    _pair('head', 'head', 'age-incr', 'age-decr'),
 'headFat':    _pair('head', 'head', 'fat-incr', 'fat-decr'),

 # --- face shape, as blends with no opposite
 'shapeOval':     _add('head/head-oval'),
 'shapeRound':    _add('head/head-round'),
 'shapeSquare':   _add('head/head-square'),
 'shapeRect':     _add('head/head-rectangular'),
 'shapeTriangle': _add('head/head-triangular'),
 'shapeHeart':    _add('head/head-invertedtriangular'),
 'shapeDiamond':  _add('head/head-diamond'),

 # --- forehead
 'foreheadHeight': _pair('forehead', 'forehead', 'scale-vert-incr', 'scale-vert-decr'),
 'foreheadSlope':  _pair('forehead', 'forehead', 'trans-forward', 'trans-backward'),
 'browRidge':      _pair('forehead', 'forehead', 'nubian-incr', 'nubian-decr'),
 'temples':        _pair('forehead', 'forehead', 'temple-incr', 'temple-decr'),

 # --- brows
 'browAngle':  _pair('eyebrows', 'eyebrows', 'angle-up', 'angle-down'),
 'browDepth':  _pair('eyebrows', 'eyebrows', 'trans-forward', 'trans-backward'),

 # --- eyes, in detail
 'eyeHeight':    _pair_lr('eyes', 'eye', 'trans-up', 'trans-down'),
 'eyeOpenOuter': _pair_lr('eyes', 'eye', 'height1-incr', 'height1-decr'),
 'eyeOpenMid':   _pair_lr('eyes', 'eye', 'height2-incr', 'height2-decr'),
 'eyeOpenInner': _pair_lr('eyes', 'eye', 'height3-incr', 'height3-decr'),
 'eyeCornerOut': _pair_lr('eyes', 'eye', 'corner1-up', 'corner1-down'),
 'eyeCornerIn':  _pair_lr('eyes', 'eye', 'corner2-up', 'corner2-down'),
 'epicanthus':   _pair_lr('eyes', 'eye', 'epicanthus-out', 'epicanthus-in'),
 'eyeFold':      _pair_lr('eyes', 'eye', 'eyefold-up', 'eyefold-down'),
 'eyeFoldAngle': _pair_lr('eyes', 'eye', 'eyefold-angle-up', 'eyefold-angle-down'),
 'eyeFoldShape': _pair_lr('eyes', 'eye', 'eyefold-convex', 'eyefold-concave'),
 'eyeDepth':     _pair_lr('eyes', 'eye', 'push1-out', 'push1-in'),
 'eyeInnerDepth':_pair_lr('eyes', 'eye', 'push2-out', 'push2-in'),
 'eyeBags':      _pair_lr('eyes', 'eye', 'bag-incr', 'bag-decr'),
 'eyeBagHeight': _pair_lr('eyes', 'eye', 'bag-height-incr', 'bag-height-decr'),
 'eyeBagWidth':  _pair_lr('eyes', 'eye', 'bag-out', 'bag-in'),

 # --- nose, in detail
 'noseHeight':    _pair('nose', 'nose', 'trans-up', 'trans-down'),
 'noseProject':   _pair('nose', 'nose', 'scale-depth-incr', 'scale-depth-decr'),
 'noseVolume':    _pair('nose', 'nose', 'volume-incr', 'volume-decr'),
 'bridgeWidth':   _pair('nose', 'nose', 'width1-incr', 'width1-decr'),
 'noseMidWidth':  _pair('nose', 'nose', 'width2-incr', 'width2-decr'),
 'noseBaseWidth': _pair('nose', 'nose', 'width3-incr', 'width3-decr'),
 'nostrilWidth':  _pair('nose', 'nose', 'nostrils-width-incr', 'nostrils-width-decr'),
 'nostrilAngle':  _pair('nose', 'nose', 'nostrils-angle-up', 'nostrils-angle-down'),
 'noseFlare':     _pair('nose', 'nose', 'flaring-incr', 'flaring-decr'),
 'septumAngle':   _pair('nose', 'nose', 'septumangle-incr', 'septumangle-decr'),
 'noseTip':       _pair('nose', 'nose', 'point-up', 'point-down'),
 'noseTipWidth':  _pair('nose', 'nose', 'point-width-incr', 'point-width-decr'),
 'noseHump':      _pair('nose', 'nose', 'hump-incr', 'hump-decr'),
 'noseCurve':     _pair('nose', 'nose', 'curve-convex', 'curve-concave'),
 'noseGreek':     _pair('nose', 'nose', 'greek-incr', 'greek-decr'),
 'noseBase':      _pair('nose', 'nose', 'base-up', 'base-down'),
 'noseCompress':  _pair('nose', 'nose', 'compression-compress', 'compression-uncompress'),

 # --- mouth, in detail
 'mouthHeight':   _pair('mouth', 'mouth', 'trans-up', 'trans-down'),
 'mouthProject':  _pair('mouth', 'mouth', 'trans-forward', 'trans-backward'),
 'mouthOpen':     _pair('mouth', 'mouth', 'scale-vert-incr', 'scale-vert-decr'),
 'mouthDepth':    _pair('mouth', 'mouth', 'scale-depth-incr', 'scale-depth-decr'),
 'mouthCorners':  _pair('mouth', 'mouth', 'angles-up', 'angles-down'),
 'upperLip':      _pair('mouth', 'mouth', 'upperlip-volume-incr', 'upperlip-volume-decr'),
 'lowerLip':      _pair('mouth', 'mouth', 'lowerlip-volume-incr', 'lowerlip-volume-decr'),
 'upperLipHeight':_pair('mouth', 'mouth', 'upperlip-height-incr', 'upperlip-height-decr'),
 'lowerLipHeight':_pair('mouth', 'mouth', 'lowerlip-height-incr', 'lowerlip-height-decr'),
 'upperLipWidth': _pair('mouth', 'mouth', 'upperlip-width-incr', 'upperlip-width-decr'),
 'lowerLipWidth': _pair('mouth', 'mouth', 'lowerlip-width-incr', 'lowerlip-width-decr'),
 'upperLipCurl':  _pair('mouth', 'mouth', 'upperlip-ext-up', 'upperlip-ext-down'),
 'lowerLipCurl':  _pair('mouth', 'mouth', 'lowerlip-ext-up', 'lowerlip-ext-down'),
 'upperLipPeak':  _pair('mouth', 'mouth', 'upperlip-middle-up', 'upperlip-middle-down'),
 'lowerLipDip':   _pair('mouth', 'mouth', 'lowerlip-middle-up', 'lowerlip-middle-down'),
 'cupidsBow':     _pair('mouth', 'mouth', 'cupidsbow-incr', 'cupidsbow-decr'),
 'cupidsBowWidth':_pair('mouth', 'mouth', 'cupidsbow-width-incr', 'cupidsbow-width-decr'),
 'philtrum':      _pair('mouth', 'mouth', 'philtrum-volume-incr', 'philtrum-volume-decr'),
 'dimples':       _pair('mouth', 'mouth', 'dimples-out', 'dimples-in'),
 'laughLines':    _pair('mouth', 'mouth', 'laugh-lines-out', 'laugh-lines-in'),

 # --- cheeks
 'cheekBones':   _pair_lr('cheek', 'cheek', 'bones-incr', 'bones-decr'),
 'cheekVolume':  _pair_lr('cheek', 'cheek', 'volume-incr', 'volume-decr'),
 'cheekHollow':  _pair_lr('cheek', 'cheek', 'inner-decr', 'inner-incr'),
 'cheekHeight':  _pair_lr('cheek', 'cheek', 'trans-up', 'trans-down'),

 # --- jaw and chin
 'jawWidth':     _pair('chin', 'chin', 'width-incr', 'width-decr'),
 'jawAngle':     _pair('chin', 'chin', 'bones-incr', 'bones-decr'),
 'jawDrop':      _pair('chin', 'chin', 'jaw-drop-incr', 'jaw-drop-decr'),
 'chinHeight':   _pair('chin', 'chin', 'height-incr', 'height-decr'),
 'chinProject':  _pair('chin', 'chin', 'prominent-incr', 'prominent-decr'),
 'chinCleft':    _pair('chin', 'chin', 'cleft-incr', 'cleft-decr'),
 'prognathism':  _pair('chin', 'chin', 'prognathism-incr', 'prognathism-decr'),

 # --- ears
 'earHeight':    _pair_lr('ears', 'ear', 'scale-vert-incr', 'scale-vert-decr'),
 'earDepth':     _pair_lr('ears', 'ear', 'scale-depth-incr', 'scale-depth-decr'),
 'earLobe':      _pair_lr('ears', 'ear', 'lobe-incr', 'lobe-decr'),
 'earFlap':      _pair_lr('ears', 'ear', 'flap-incr', 'flap-decr'),
 'earWing':      _pair_lr('ears', 'ear', 'wing-incr', 'wing-decr'),
 'earAngle':     _pair_lr('ears', 'ear', 'rot-forward', 'rot-backward'),
 'earPosition':  _pair_lr('ears', 'ear', 'trans-up', 'trans-down'),
 'earForward':   _pair_lr('ears', 'ear', 'trans-forward', 'trans-backward'),
 'earPointed':   (_face_lr('ears', 'ear-shape-pointed'), [], 0.0),
 'earRound':     (_face_lr('ears', 'ear-shape-round'), [], 0.0),
 'earSquare':    (_face_lr('ears', 'ear-shape-square'), [], 0.0),
 'earTriangle':  (_face_lr('ears', 'ear-shape-triangle'), [], 0.0),
}


# ------------------------------------------------------- how it is shown

"""The editor's shape.

   The browser builds its panel from this rather than from a second list
   typed into index.html, so a slider added here appears in the app with
   no JavaScript change at all. Each group names a tab, a heading, and
   the slider ids it holds, in the order they should be shown. A slider
   that is in a table but in no group is still applied -- it is just not
   drawn, which is how browThick stays a figure value without being a
   morph."""

TABS = [
    ('body',  'Body'),
    ('head',  'Head'),
    ('eyes',  'Eyes'),
    ('nose',  'Nose'),
    ('mouth', 'Mouth'),
    ('jaw',   'Jaw & ears'),
]

GROUPS = [
 # ---- body
 ('body', 'Frame', [
    ('height', 'Height'), ('torso', 'Torso length'), ('shoulders', 'Shoulder width'),
    ('torsoDepth', 'Torso depth'), ('vShape', 'Taper'), ('lats', 'Back'), ('pecs', 'Chest muscle'),
    ('neck', 'Neck'), ('neckWidth', 'Neck width'), ('neckLength', 'Neck length'),
    ('neckDepth', 'Neck depth'), ('nape', 'Nape'), ('underChin', 'Under chin')]),
 ('body', 'Bust', [
    ('chest', 'Bust'), ('bustVolume', 'Volume'), ('bustLift', 'Height'),
    ('bustProject', 'Projection'), ('bustSpacing', 'Spacing')]),
 ('body', 'Waist & stomach', [
    ('waist', 'Waist'), ('waistLine', 'Waist height'), ('belly', 'Stomach'),
    ('abs', 'Tone'), ('navelHeight', 'Navel height'), ('navelDepth', 'Navel depth')]),
 ('body', 'Hips & seat', [
    ('hips', 'Hips'), ('hipDepth', 'Hip depth'), ('hipHeight', 'Hip height'),
    ('glutes', 'Seat'), ('seatTone', 'Seat tone')]),
 ('body', 'Legs', [
    ('legs', 'Leg length'), ('knees', 'Knee height'), ('thighLength', 'Thigh length'),
    ('calfLength', 'Shin length'), ('thighWidth', 'Thigh width'), ('thighDepth', 'Thigh depth'),
    ('thighMuscle', 'Thigh muscle'), ('thighFat', 'Thigh softness'),
    ('calfWidth', 'Calf width'), ('calfDepth', 'Calf depth'), ('calfMuscle', 'Calf muscle'),
    ('calfFat', 'Calf softness'), ('legBow', 'Leg line'), ('feet', 'Feet')]),
 ('body', 'Arms & hands', [
    ('arms', 'Arm length'), ('upperArmLen', 'Upper arm length'), ('upperArmWidth', 'Upper arm width'),
    ('upperArmDepth', 'Upper arm depth'), ('biceps', 'Biceps'), ('upperArmFat', 'Upper arm softness'),
    ('delts', 'Shoulder cap'), ('forearmLen', 'Forearm length'), ('forearmWidth', 'Forearm width'),
    ('forearmDepth', 'Forearm depth'), ('forearmMuscle', 'Forearm muscle'),
    ('forearmFat', 'Forearm softness'), ('hands', 'Hands'), ('fingerLength', 'Finger length'),
    ('fingerThick', 'Finger thickness'), ('fingerSpread', 'Finger spread')]),

 # ---- head
 ('head', 'Skull', [
    ('headSize', 'Head size'), ('headWidth', 'Width'), ('headHeight', 'Height'),
    ('headDepth', 'Depth'), ('backHead', 'Back of head'), ('headAngle', 'Taper'),
    ('headAge', 'Maturity'), ('headFat', 'Fullness')]),
 ('head', 'Face shape', [
    ('shapeOval', 'Oval'), ('shapeRound', 'Round'), ('shapeSquare', 'Square'),
    ('shapeRect', 'Rectangular'), ('shapeTriangle', 'Triangle'), ('shapeHeart', 'Heart'),
    ('shapeDiamond', 'Diamond')]),
 ('head', 'Forehead', [
    ('forehead', 'Forehead'), ('foreheadHeight', 'Height'), ('foreheadSlope', 'Slope'),
    ('browRidge', 'Brow ridge'), ('temples', 'Temples')]),
 ('head', 'Cheeks', [
    ('cheeks', 'Cheekbones'), ('cheekBones', 'Bone height'), ('cheekVolume', 'Fullness'),
    ('cheekHollow', 'Hollow'), ('cheekHeight', 'Position')]),

 # ---- eyes
 ('eyes', 'Brows', [
    ('browThick', 'Weight'), ('browHeight', 'Height'), ('browAngle', 'Angle'),
    ('browDepth', 'Depth')]),
 ('eyes', 'Shape', [
    ('eyeSize', 'Size'), ('eyeSpace', 'Spacing'), ('eyeHeight', 'Height'),
    ('eyeTilt', 'Tilt'), ('eyeCornerOut', 'Outer corner'), ('eyeCornerIn', 'Inner corner'),
    ('eyeOpenOuter', 'Opening, outer'), ('eyeOpenMid', 'Opening, middle'),
    ('eyeOpenInner', 'Opening, inner'), ('epicanthus', 'Epicanthic fold')]),
 ('eyes', 'Lids & socket', [
    ('eyeFold', 'Lid fold'), ('eyeFoldAngle', 'Fold angle'), ('eyeFoldShape', 'Fold shape'),
    ('eyeDepth', 'Set depth'), ('eyeInnerDepth', 'Inner depth'),
    ('eyeBags', 'Under-eye'), ('eyeBagHeight', 'Under-eye height'), ('eyeBagWidth', 'Under-eye width')]),

 # ---- nose
 ('nose', 'Size', [
    ('noseWidth', 'Width'), ('noseLength', 'Length'), ('noseHeight', 'Height'),
    ('noseProject', 'Projection'), ('noseVolume', 'Volume'), ('noseCompress', 'Compression')]),
 ('nose', 'Bridge', [
    ('bridgeWidth', 'Bridge width'), ('noseMidWidth', 'Middle width'),
    ('noseHump', 'Hump'), ('noseCurve', 'Profile'), ('noseGreek', 'Greek line')]),
 ('nose', 'Tip & nostrils', [
    ('noseTip', 'Tip angle'), ('noseTipWidth', 'Tip width'), ('noseBaseWidth', 'Base width'),
    ('nostrilWidth', 'Nostril width'), ('nostrilAngle', 'Nostril angle'),
    ('noseFlare', 'Flare'), ('septumAngle', 'Septum'), ('noseBase', 'Base height')]),

 # ---- mouth
 ('mouth', 'Mouth', [
    ('mouthWidth', 'Width'), ('mouthHeight', 'Height'), ('mouthProject', 'Projection'),
    ('mouthOpen', 'Height of opening'), ('mouthDepth', 'Depth'), ('mouthCorners', 'Corners')]),
 ('mouth', 'Lips', [
    ('lips', 'Fullness'), ('upperLip', 'Upper fullness'), ('lowerLip', 'Lower fullness'),
    ('upperLipHeight', 'Upper height'), ('lowerLipHeight', 'Lower height'),
    ('upperLipWidth', 'Upper width'), ('lowerLipWidth', 'Lower width'),
    ('upperLipCurl', 'Upper curl'), ('lowerLipCurl', 'Lower curl'),
    ('upperLipPeak', 'Upper peak'), ('lowerLipDip', 'Lower dip')]),
 ('mouth', 'Detail', [
    ('cupidsBow', "Cupid's bow"), ('cupidsBowWidth', "Cupid's bow width"),
    ('philtrum', 'Philtrum'), ('dimples', 'Dimples'), ('laughLines', 'Laugh lines')]),

 # ---- jaw and ears
 ('jaw', 'Jaw', [
    ('jaw', 'Jaw'), ('jawWidth', 'Width'), ('jawAngle', 'Angle'), ('jawDrop', 'Depth'),
    ('prognathism', 'Set')]),
 ('jaw', 'Chin', [
    ('chin', 'Chin'), ('chinHeight', 'Height'), ('chinProject', 'Projection'),
    ('chinCleft', 'Cleft')]),
 ('jaw', 'Ears', [
    ('ears', 'Size'), ('earHeight', 'Height'), ('earDepth', 'Depth'),
    ('earPosition', 'Position'), ('earForward', 'Set'), ('earAngle', 'Angle'),
    ('earLobe', 'Lobe'), ('earFlap', 'Flap'), ('earWing', 'Protrusion'),
    ('earPointed', 'Pointed'), ('earRound', 'Rounded'), ('earSquare', 'Square'),
    ('earTriangle', 'Tapered')]),
]


def origin(key):
    """Where this slider's neutral sits. 0.5 for a pair, 0 for a blend."""
    for tbl in (BODY, FACE):
        if key in tbl:
            e = tbl[key]
            return e[2] if len(e) > 2 else 0.5
    return 0.5


def defaults():
    """Every slider at its own neutral."""
    out = {'body': {}, 'face': {}}
    for name, tbl in (('body', BODY), ('face', FACE)):
        for k, e in tbl.items():
            out[name][k] = e[2] if len(e) > 2 else 0.5
    return out


def all_targets():
    out = set()
    for tbl in (BODY, FACE):
        for e in tbl.values():
            for lst in (e[0], e[1]):
                for t, w in lst: out.add(t)
    return sorted(out)


def mix_for(body=None, face=None):
    """0..1 sliders -> [(target, weight)]. A slider at its own neutral
       contributes nothing; one with no 'down' list only ever adds."""
    out = {}
    for tbl, vals in ((BODY, body or {}), (FACE, face or {})):
        for key, e in tbl.items():
            v = vals.get(key)
            if v is None: continue
            up, dn = e[0], e[1]
            o = e[2] if len(e) > 2 else 0.5
            v = float(v)
            d = (v - o) / (1.0 - o) if v >= o else -((o - v) / o if o > 0 else 0.0)
            if abs(d) < 0.02: continue
            for t, w in (up if d > 0 else dn):
                out[t] = out.get(t, 0.0) + w * abs(d)
    return [(t, round(min(1.0, v), 3)) for t, v in sorted(out.items()) if v > 0.004]


def shown():
    """The slider ids the editor draws, in order."""
    return [k for _tab, _grp, keys in GROUPS for k, _label in keys]


if __name__ == '__main__':
    import os
    names = all_targets()
    missing = [t for t in names if not os.path.exists('targets/' + t + '.target')]
    known = set(BODY) | set(FACE)
    drawn = shown()
    dupes = [k for k in drawn if drawn.count(k) > 1]
    print('%d sliders (%d body, %d face); %d drawn; %d targets; %d missing'
          % (len(known), len(BODY), len(FACE), len(drawn), len(names), len(missing)))
    for m in missing: print('  MISSING TARGET', m)
    for k in drawn:
        if k not in known: print('  DRAWN BUT UNDEFINED', k)
    for k in sorted(known - set(drawn)): print('  defined but not drawn:', k)
    if dupes: print('  DRAWN TWICE', sorted(set(dupes)))
