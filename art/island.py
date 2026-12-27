"""Home page background: a boat sailing to a low-poly hex island on a sunny day, rendered to a seamless loop.
blender -b --factory-startup -P island.py -- <wide|tall> <outdir> <still FRAME | anim START END> [scale] [samples] [step] [cycles | eevee]"""
import bpy, sys, math, os, random, numpy as np
from mathutils import Matrix, Vector, noise
A = sys.argv[sys.argv.index("--") + 1:]
VIEW, OUT, MODE = A[0], A[1], A[2]
if MODE == "still": F0 = F1 = int(A[3]); rest = A[4:]
else: F0, F1 = int(A[3]), int(A[4]); rest = A[5:]
SCALE = float(rest[0]) if rest else 1; STEP = int(rest[2]) if len(rest) > 2 else 1; ENGINE = rest[3] if len(rest) > 3 else "cycles"; SAMPLES = int(rest[1]) if len(rest) > 1 else 64
FPS, N = 24, 288                       # a 12 second loop
TAU = math.tau; rnd = random.Random(11)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

def lin(h, k=1):
    h = h.lstrip("#"); c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x / 12.92) if x <= .04045 else ((x + .055) / 1.055) ** 2.4) * k for x in c)

# ---------- materials ----------
HAZE = lin("#cdeffd")
def material(name, attr=True, color=None, rough=.8, spec=.3, emit=0, alpha=False, haze=105):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; n, l = t.nodes, t.links; n.clear()
    out = n.new("ShaderNodeOutputMaterial"); p = n.new("ShaderNodeBsdfPrincipled")
    p.inputs["Roughness"].default_value = rough; p.inputs["Specular IOR Level"].default_value = spec
    if attr:
        a = n.new("ShaderNodeVertexColor"); a.layer_name = "Col"; l.new(a.outputs["Color"], p.inputs["Base Color"])
        if emit: l.new(a.outputs["Color"], p.inputs["Emission Color"]); p.inputs["Emission Strength"].default_value = emit
        if alpha: l.new(a.outputs["Alpha"], p.inputs["Alpha"])
    else:
        p.inputs["Base Color"].default_value = (*color, 1)
        if emit: p.inputs["Emission Color"].default_value = (*color, 1); p.inputs["Emission Strength"].default_value = emit
    last = p.outputs[0]
    if haze:      # distance softens everything toward the colour of the horizon
        cam = n.new("ShaderNodeCameraData"); d = n.new("ShaderNodeMath"); d.operation = "DIVIDE"; d.inputs[1].default_value = -haze
        e = n.new("ShaderNodeMath"); e.operation = "EXPONENT"; s = n.new("ShaderNodeMath"); s.operation = "SUBTRACT"; s.inputs[0].default_value = 1
        em = n.new("ShaderNodeEmission"); em.inputs[0].default_value = (*HAZE, 1); em.inputs[1].default_value = .95
        mix = n.new("ShaderNodeMixShader")
        l.new(cam.outputs["View Distance"], d.inputs[0]); l.new(d.outputs[0], e.inputs[0]); l.new(e.outputs[0], s.inputs[1]); l.new(s.outputs[0], mix.inputs[0])
        l.new(last, mix.inputs[1]); l.new(em.outputs[0], mix.inputs[2]); last = mix.outputs[0]
    l.new(last, out.inputs[0]); return m

class Build:
    """Collects flat-coloured faces into one mesh."""
    def __init__(s): s.v, s.f, s.c = [], [], []
    def add(s, verts, faces, color, vary=.07, M=None):
        o = len(s.v); s.v += [tuple(M @ Vector(v)) if M else tuple(v) for v in verts]
        for i, f in enumerate(faces):
            c = color[i] if isinstance(color, list) else color; k = 1 + rnd.uniform(-vary, vary)
            s.f.append([o + j for j in f]); s.c.append((c[0] * k, c[1] * k, c[2] * k, c[3] if len(c) > 3 else 1))
    def done(s, name, mat):
        me = bpy.data.meshes.new(name); me.from_pydata(s.v, [], s.f); me.materials.append(mat)
        a = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
        a.data.foreach_set("color", np.array([c for f, c in zip(s.f, s.c) for _ in f], np.float32).ravel())
        o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); return o
def T(x, y, z, r=0, s=1): return Matrix.Translation((x, y, z)) @ Matrix.Rotation(r, 4, "Z") @ Matrix.Scale(s, 4)

def cone(b, M, n, r0, r1, z0, z1, col, vary=.07, wob=0, twist=0):
    vs = [((r0 + rnd.uniform(-wob, wob)) * math.cos(TAU * i / n), (r0 + rnd.uniform(-wob, wob)) * math.sin(TAU * i / n), z0 + rnd.uniform(-wob, wob) * .4) for i in range(n)]
    if r1 <= 0: b.add(vs + [(0, 0, z1)], [(i, (i + 1) % n, n) for i in range(n)] + [tuple(reversed(range(n)))], col, vary, M); return
    vs += [(r1 * math.cos(TAU * i / n + twist), r1 * math.sin(TAU * i / n + twist), z1) for i in range(n)]
    b.add(vs, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n, 2 * n)), tuple(reversed(range(n)))], col, vary, M)
def box(b, M, x0, x1, y0, y1, z0, z1, col, vary=.04):
    b.add([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)],
          [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], col, vary, M)
import bmesh
def ico(sub):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1); r = [tuple(v.co) for v in bm.verts], [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free(); return r
ICO = {1: ico(1), 2: ico(2)}
def blob(b, M, sx, sy, sz, col, wob=.16, sub=1, vary=.07, flat=None):
    vs = [];
    for x, y, z in ICO[sub][0]:
        k = 1 + rnd.uniform(-wob, wob); z = z * sz * k
        vs.append((x * sx * k, y * sy * k, max(z, flat) if flat is not None else z))
    b.add(vs, ICO[sub][1], col, vary, M)

C = {k: lin(v) for k, v in dict(sand="#e9cf96", earth="#a9703f", rock="#8d8791", rock2="#6d6a78", grass="#86b84a", grass2="#9fc855", pine="#2f7d4a", pine2="#3f9457", pine3="#27694a",
  bark="#6a4325", wheat="#eeb73a", wheat2="#f7cf5c", soil="#c98f35", clay="#c4754f", clay2="#d79168", snow="#fff6f2", dune="#efd59a", cream="#f7e6c4", timber="#6b3f22", stone="#b9b3b0",
  red="#d8452f", blue="#2f83cf", gold="#f0ae2c", plank="#a8713f", white="#fbf7f0", dark="#2a2130", leaf="#7fae3c", autumn="#e08a35").items()}

# ---------- the island ----------
SQ = math.sqrt(3); land, glow = Build(), Build()
ROWS = [["pine", "peak", "peak"], ["wheat", "pine", "peak", "pine"], ["clay", "sheep", "dune", "wheat", "pine"], ["pine", "wheat", "sheep", "clay"], ["sheep", "pine", "town"]]
HIGH = [2.5, 1.85, 1.28, .82, .48]
TILES = [(kind, (i - (len(r) - 1) / 2) * SQ, 3 - 1.5 * j, HIGH[j] + rnd.uniform(-.04, .05)) for j, r in enumerate(ROWS) for i, kind in enumerate(r)]
def in_hex(px, py, R=1):
    x, y = abs(px), abs(py); return x <= SQ / 2 * R and y <= R - x / SQ
def reach(a):
    r = 0
    for k in range(400):
        q = k * .015
        if any(in_hex(q * math.cos(a) - t[1], q * math.sin(a) - t[2]) for t in TILES): r = q
    return r
SEG = 120; ang = [TAU * i / SEG for i in range(SEG)]; edge = [reach(a) for a in ang]
edge = [min(edge[i], (edge[i - 1] + edge[(i + 1) % SEG]) / 2 + .16) for i in range(SEG)]
def beach(a):      # 1 along the gentle front shore, 0 where there are cliffs
    d = math.degrees(a) % 360; return max(0, min(1, (d - 212) / 14)) * max(0, min(1, (326 - d) / 14))
def zbase(y): return .3 + max(0, min(1, (y + 3.6) / 7)) ** 1.6 * 1.35
rings = []
for i, a in enumerate(ang):
    b_, R = beach(a), edge[i]; j = lambda s: rnd.uniform(-s, s)
    z = zbase(R * math.sin(a))
    cliff = [(R + .10 + j(.05), z + j(.03)), (R + .26 + j(.07), z * .62 + j(.05)), (R + .32 + j(.08), .12 + j(.04)), (R + .5 + j(.08), -.12), (R + .9, -.9)]
    soft = [(R + .12 + j(.03), z), (R + .42 + j(.05), .19 + j(.015)), (R + .74 + j(.06), .07), (R + 1.02 + j(.06), -.06), (R + 2, -.8)]
    rings.append([(c[0] * (1 - b_) + s[0] * b_, c[1] * (1 - b_) + s[1] * b_) for c, s in zip(cliff, soft)])
SHORE = [r[2][0] * .45 + r[3][0] * .55 for r in rings]
def shore(a):
    f = (a % TAU) / TAU * SEG; i = int(f) % SEG; return SHORE[i] + (SHORE[(i + 1) % SEG] - SHORE[i]) * (f - int(f))
V, F, K = [], [], []
prof = [[(edge[i] * q, zbase(edge[i] * q * math.sin(a)) - .02) for q in (.35, .7)] + rings[i] for i, a in enumerate(ang)]
for i, a in enumerate(ang):
    for r, z in prof[i]: V.append((r * math.cos(a), r * math.sin(a), z))
m_ = len(prof[0]); V.append((0, 0, zbase(0) - .02)); mid = len(V) - 1
for i in range(SEG):
    n_ = (i + 1) % SEG; F.append((mid, i * m_, n_ * m_)); K.append(C["sand"])
    for k in range(m_ - 1):
        rocky = beach(ang[i]) < .5 and k >= 2; c = [C["rock"], C["earth"], C["rock2"]][rnd.randrange(3)] if rocky else C["sand"]
        p, q, r, s = i * m_ + k, i * m_ + k + 1, n_ * m_ + k + 1, n_ * m_ + k
        if (i + k) % 2: F += [(p, q, r), (p, r, s)]
        else: F += [(p, q, s), (q, r, s)]
        K += [c, c]
land.add(V, F, K, .08)

TOP = dict(pine=C["pine2"], peak=lin("#8f8f9c"), wheat=C["soil"], clay=C["clay"], sheep=C["grass2"], dune=C["dune"], town=C["grass"])
SIDE = dict(pine=lin("#5b4a2c"), peak=C["rock2"], wheat=lin("#9a6226"), clay=lin("#9a452a"), sheep=lin("#77592f"), dune=lin("#c49a5c"), town=lin("#77592f"))
def ground(t, px, py): return t[3] + .035 * noise.noise(Vector((px * 1.7, py * 1.7, 3)))
for t in TILES:
    kind, x, y, h = t; hexp = lambda r, k: (x + r * math.cos(TAU * (k / 12) + TAU / 12), y + r * math.sin(TAU * (k / 12) + TAU / 12))
    def rim(r, k): return hexp(r if k % 2 == 0 else r * SQ / 2, k)
    vs = [(x, y, ground(t, x, y))]
    for r in (.32, .63, .885): vs += [(*rim(r, k), ground(t, *rim(r, k))) for k in range(12)]
    vs += [(*rim(.93, k), h - .06) for k in range(12)] + [(*rim(.93, k), .1) for k in range(12)]
    fs, cs = [], []
    for k in range(12):
        n_ = (k + 1) % 12; fs.append((0, 1 + k, 1 + n_)); cs.append(TOP[kind])
        for q in range(4):
            a_, b__ = 1 + q * 12, 13 + q * 12; col = TOP[kind] if q < 3 else SIDE[kind]
            fs += [(a_ + k, b__ + k, b__ + n_), (a_ + k, b__ + n_, a_ + n_)] if q < 3 else [(a_ + k, b__ + k, b__ + n_, a_ + n_)]; cs += [col, col] if q < 3 else [col]
    land.add(vs, fs, cs, .06)

def pine(x, y, z, s=1):
    c = rnd.choice([C["pine"], C["pine2"], C["pine3"], C["pine"]]); M = T(x, y, z, rnd.random() * TAU, s); cone(land, M, 5, .035, .03, -.05, .14, C["bark"])
    for r, z0, z1 in ((.2, .1, .36), (.16, .25, .52), (.11, .41, .7)): cone(land, M @ Matrix.Rotation(rnd.random(), 4, "Z"), 7, r, 0, z0, z1, c, .1, .018)
def oak(x, y, z, s=1, col=None):
    s *= .74
    M = T(x, y, z, rnd.random() * TAU, s); cone(land, M, 5, .035, .025, -.05, .22, C["bark"]); c = col or rnd.choice([C["leaf"], C["grass"], C["autumn"]])
    blob(land, M @ T(0, 0, .33), .17, .17, .16, c); blob(land, M @ T(.09, .03, .27), .11, .11, .1, c)
def bush(x, y, z, s=1): blob(land, T(x, y, z, rnd.random() * 6, s), .09, .08, .07, rnd.choice([C["leaf"], C["pine2"]]))
def stone(x, y, z, s=1, col=None): blob(land, T(x, y, z, rnd.random() * 6), .16 * s, .13 * s, .11 * s, col or rnd.choice([C["rock"], C["rock2"], C["stone"]]), .25)
def scatter(n, gap, r=.8, avoid=()):
    pts = []
    for _ in range(4000):
        if len(pts) == n: break
        p = (rnd.uniform(-1, 1), rnd.uniform(-1, 1))
        if in_hex(*p, r) and all(math.dist(p, q) > gap for q in pts) and all(math.dist(p, q[:2]) > q[2] for q in avoid): pts.append(p)
    return sorted(pts, key=lambda p: -p[1])
def peak(x, y, z, r, h, b=None, tint=None):
    n, k = 11, 6; vs, fs, cs = [], [], []; ph = rnd.random() * 9
    for q in range(k):
        f = q / k
        for i in range(n):
            a = TAU * i / n + q * .16; w = 1 + .26 * noise.noise(Vector((math.cos(a) * 1.4 + ph, math.sin(a) * 1.4, f * 2.4))) + rnd.uniform(-.05, .05)
            rr = r * (1 - f) ** .92 * w; vs.append((x + rr * math.cos(a), y + rr * math.sin(a), z - .05 + h * f + (rnd.uniform(-.05, .05) * h if q else 0)))
    vs.append((x + r * .03, y, z + h)); tip = len(vs) - 1
    for q in range(k):
        for i in range(n):
            j = (i + 1) % n; tri = [(q * n + i, q * n + j, tip)] if q == k - 1 else [(q * n + i, q * n + j, q * n + n + j), (q * n + i, q * n + n + j, q * n + n + i)]
            for f in tri:
                zz = sum(vs[v][2] for v in f) / 3 - z; fs.append(f); cs.append(tint if tint else C["snow"] if zz > h * (.56 + .1 * math.sin(i * 2.3 + ph)) else rnd.choice([C["rock"], C["rock2"], lin("#9b93a0")]))
    (b or land).add(vs, fs, cs, .05)
def house(x, y, z, r=0, s=1, roof="red", tall=0, tower=False, drop=.2):
    s *= .74; M = T(x, y, z, r, s); w, d, h = .17, .24, .2 + tall
    box(land, M, -w - .015, w + .015, -d - .015, d + .015, -drop, .05, C["stone"]); box(land, M, -w, w, -d, d, .05, h, C["cream"])
    land.add([(-w, -d, h), (w, -d, h), (0, -d, h + .19), (-w, d, h), (w, d, h), (0, d, h + .19)], [(0, 1, 2), (4, 3, 5)], C["cream"], .03, M)
    e, o = .05, .045; c = C[roof]
    for q in (-1, 1): land.add([(q * (w + e), -d - o, h - .055), (q * (w + e), d + o, h - .055), (0, d + o, h + .2), (0, -d - o, h + .2), (q * (w + e), -d - o, h - .02), (q * (w + e), d + o, h - .02), (0, d + o, h + .24), (0, -d - o, h + .24)],
        [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (3, 0, 4, 7), (1, 2, 6, 5)], c, .06, M)
    for q in (-1, 1):
        for yy in (-d, 0, d): box(land, M, q * w - .014, q * w + .014, yy - .014, yy + .014, .05, h, C["timber"])
        for yy in (-.12, .12): box(glow, M, q * (w + .001) - .008, q * (w + .001) + .008, yy - .035, yy + .035, h - .115, h - .035, lin("#ffc65a"))
    for yy in (-d, d):
        k = 1 if yy > 0 else -1; box(land, M, -w, w, yy - .012, yy + .012, h - .016, h + .012, C["timber"]); box(land, M, -.04, .04, yy + k * .001 - .01, yy + k * .001 + .01, .04, .16, C["timber"])
        for q in (-.105, .105): box(glow, M, q - .028, q + .028, yy - .01, yy + .01, h - .11, h - .045, lin("#ffc65a"))
        box(glow, M, -.026, .026, yy - .01, yy + .01, h + .045, h + .1, lin("#ffc65a"))
    box(land, M, .07, .13, .06, .12, h + .05, h + .28, C["stone"])
    if tower:
        N_ = M @ T(0, -d - .14, 0); box(land, N_, -.13, .13, -.13, .13, -drop, h + .42, C["cream"]); cone(land, N_ @ Matrix.Rotation(TAU / 8, 4, "Z"), 4, .235, 0, h + .4, h + .8, c, .06)
        for q in range(4): box(glow, N_ @ Matrix.Rotation(q * TAU / 4, 4, "Z"), -.035, .035, .127, .137, h + .2, h + .32, lin("#ffc65a"))
def sheep(x, y, z, r, s=1):
    M = T(x, y, z, r, s); blob(land, M @ T(0, 0, .125), .115, .08, .078, C["white"], .1); blob(land, M @ T(.125, 0, .15), .042, .034, .042, C["dark"], .06)
    for q in ((-.06, -.04), (-.06, .04), (.06, -.04), (.06, .04)): box(land, M, q[0] - .01, q[0] + .01, q[1] - .01, q[1] + .01, 0, .08, C["dark"])
def fence(p, q, z):
    d = math.dist(p, q); r = math.atan2(q[1] - p[1], q[0] - p[0]); n = max(1, round(d / .17)); M = T(*p, z, r)
    for i in range(n + 1): box(land, M, d * i / n - .012, d * i / n + .012, -.012, .012, -.05, .13, C["plank"])
    for h in (.05, .095): box(land, M, 0, d, -.006, .006, h, h + .02, C["plank"])
def hexv(t, k, r=1): return t[1] + r * math.cos(TAU * k / 6 + TAU / 12), t[2] + r * math.sin(TAU * k / 6 + TAU / 12)

MILLS = []
for idx, t in enumerate(TILES):
    kind, x, y, h = t; g = lambda px, py: ground(t, x + px, y + py)
    if kind == "pine":
        for px, py in scatter(42, .155, .85): pine(x + px, y + py, g(px, py), rnd.uniform(.5, .88))
        for px, py in scatter(5, .3, .85): bush(x + px, y + py, g(px, py))
    elif kind == "peak":
        big = 1.25 if y > 2 else .95
        for px, py, r, hh in ((-.12, .14, .7, 1.5), (.42, -.12, .46, 1.0), (-.45, -.3, .4, .72)): peak(x + px, y + py, h, r, hh * big * rnd.uniform(.94, 1.08))
        for px, py in scatter(5, .3, .86): stone(x + px, y + py, h, rnd.uniform(.5, .9))
        for px, py in ((.1, -.68), (.3, -.6), (-.12, -.7), (.62, .3), (.2, -.74), (-.3, -.66), (.45, -.55), (0, -.8)): pine(x + px, y + py, h, rnd.uniform(.4, .65))
    elif kind == "wheat":
        mill = idx in (3, 10); a = rnd.choice([.3, -.4, .9]); ca, sa = math.cos(a), math.sin(a)
        for i in range(-7, 8):
            for j_ in range(-15, 16):
                u, v = i * .125, j_ * .062 + rnd.uniform(-.015, .015); px, py = u * ca - v * sa, u * sa + v * ca
                if not in_hex(px, py, .84) or (mill and math.hypot(px, py - .1) < .32) or (idx == 13 and i in (0, 1)): continue
                cone(land, T(x + px, y + py, g(px, py), rnd.random() * 6), 4, .018, .042, -.02, rnd.uniform(.13, .19), rnd.choice([C["wheat"], C["wheat2"]]), .12); cone(land, T(x + px, y + py, g(px, py)), 4, .042, 0, .16, .25, C["wheat2"], .12)
        if mill: MILLS.append((x, y + .1, h))
        else:
            for px, py in ((.05, .1), (.12, -.35)): blob(land, T(x + px, y + py, h + .07), .11, .11, .09, C["wheat2"], .06)
    elif kind == "sheep":
        for px, py in scatter(9, .26, .66): sheep(x + px, y + py, g(px, py), rnd.random() * TAU, .85)
        ks = [0, 1, 2, 3] if y > -2 else [2, 3, 4]
        for k in ks: fence(hexv(t, k, .84), hexv(t, k + 1, .84), h)
        for px, py in ((-.45, .42), (.5, .3)): oak(x + px, y + py, h, 1.05)
        for px, py in scatter(6, .3, .8): bush(x + px, y + py, g(px, py), .7)
    elif kind == "clay":
        for px, py, r, hh in ((-.2, .22, .5, .5), (.35, .1, .38, .36), (-.42, -.25, .3, .24)):
            for q in range(4): cone(land, T(x + px, y + py, h - .02, rnd.random() * 6), 9, r * (1 - q * .22), r * (.9 - q * .22), hh * q / 4, hh * (q + 1) / 4, C["clay"] if q % 2 else C["clay2"], .06, .02)
        for i in range(4):
            for j_ in range(3 - i % 2): box(land, T(x + .1 + j_ * .13, y - .48, h + i * .055), -.055, .055, -.035, .035, 0, .05, lin("#c4502b"))
        cone(land, T(x - .1, y - .45, h), 8, .13, .07, 0, .26, C["stone"]); cone(glow, T(x - .1, y - .45 - .115, h + .05), 6, .04, .03, 0, .06, lin("#ff9a3a"))
    elif kind == "dune":
        for px, py, r in ((-.3, .3, .42), (.36, .12, .36), (-.1, -.35, .34)): blob(land, T(x + px, y + py, h - .02, .4), r, r * .6, .13, C["dune"], .08, 2, .04, -.02)
        for i in range(7):      # an old ring of standing stones
            a = TAU * i / 7; box(land, T(x + .34 * math.cos(a), y - .02 + .34 * math.sin(a), h, a), -.04, .04, -.075, .075, -.03, rnd.uniform(.26, .42), C["stone"], .08)
        M = T(x, y - .02, h, 0, 1.15); cone(land, M, 8, .1, .05, 0, .24, C["dark"]); blob(land, M @ T(0, 0, .28), .06, .06, .07, C["dark"], .05)
    elif kind == "town":
        for px, py, r, s, c, tw in ((-.42, .3, .35, 1.05, "red", False), (.02, .4, -.25, 1.2, "blue", True), (.5, .16, 1.2, 1.0, "gold", False), (-.52, -.2, 1.35, .98, "gold", False), (-.08, -.12, .15, 1.0, "red", False), (.34, -.36, -.5, 1.02, "red", False), (-.18, .12, 1.0, .9, "red", False), (.3, .02, .4, .95, "blue", False), (-.3, -.46, -.3, .9, "blue", False), (.1, -.62, .9, .85, "gold", False), (-.72, .08, .1, .85, "red", False), (.62, .44, -.9, .85, "red", False)): house(x + px, y + py, h, r, s, c, 0, tw)
        for px, py in ((-.2, -.58), (.66, -.14), (-.7, .1), (.28, .72)): oak(x + px, y + py, h, .8)
# Homes on the crossings between tiles, as in the game.
for i, k, r, s, c, tw in ((7, 5, .5, .95, "blue", True), (8, 4, -.3, .9, "red", False), (12, 5, .8, .95, "gold", False), (13, 0, -.4, .9, "blue", False), (16, 0, .4, .95, "red", False), (5, 3, -.8, .85, "gold", False), (14, 0, .3, 1.0, "red", True), (15, 5, .2, .85, "blue", False), (10, 5, -.9, .9, "red", False)):
    px, py = hexv(TILES[i], k); near = [q for q in TILES if math.hypot(q[1] - px, q[2] - py) < 1.1]; house(px, py, max(q[3] for q in near) + .02, r, s, c, 0, tw, (max(q[3] for q in near) - min(q[3] for q in near)) / s + .15)
for x, y, h in MILLS:
    cone(land, T(x, y, h, 0, .8), 8, .22, .14, -.05, .72, C["cream"], .04); cone(land, T(x, y, h, 0, .8), 8, .19, 0, .7, .95, C["red"], .06); cone(land, T(x, y, h, 0, .8), 8, .3, .28, -.05, .07, C["stone"])
    for q in range(3): box(glow, T(x, y, h, -TAU / 4 + q * TAU / 3, .8) @ T(.178 - q * .001, 0, .3 + .14 * (q % 2)), -.012, .012, -.035, .035, 0, .09, lin("#ffc65a"))
# Rocks at the waterline, and a few out at sea.
for i in range(150):
    a = rnd.random() * TAU; soft = beach(a)
    if soft > .4 and rnd.random() < .8: continue
    r = shore(a) + rnd.uniform(-.12, .3); stone(r * math.cos(a), r * math.sin(a), rnd.uniform(-.03, .06), rnd.uniform(.6, 1.9))
SKERRIES = [(-6.4, -2.2, 2.0), (2.0, -5.9, 1.5)]
for x, y, s in SKERRIES:
    stone(x, y, .02, s); stone(x + .3, y - .15, 0, s * .6)
for a_, n in ((250, 5), (228, 3), (300, 2)):
    for i in range(n): a = math.radians(a_ + i * 5 + rnd.uniform(-2, 2)); r = shore(a) - rnd.uniform(.5, .75); oak(r * math.cos(a), r * math.sin(a), .16, rnd.uniform(.7, .95))
# Jetty and lighthouse.
def jetty(x, y, r, L):
    M = T(x, y, .2, r)
    for i in range(round(L / .1)): box(land, M, i * .1, i * .1 + .085, -.16, .16, 0, .035, C["plank"], .12)
    for i in range(0, round(L / .1), 5):
        for q in (-.17, .17): cone(land, M @ T(i * .1 + .04, q, 0), 6, .028, .028, -.7, .13, C["timber"])
    return M @ T(L - .1, 0, .035)
end = jetty(3.0, -4.15, -.72, 1.55); box(land, end, -.3, -.16, -.1, .04, 0, .13, C["plank"]); cone(land, end @ T(-.45, .06, 0), 7, .06, .06, 0, .15, C["timber"]); jetty(1.55, -4.35, -1.35, 1.1)
for x, y, r in ((4.05, -4.55, -.5), (1.35, -5.15, -1.2)):
    M = T(x, y, .03, r); land.add([(-.24, -.07, .1), (-.24, .07, .1), (.12, .1, .1), (.12, -.1, .1), (.32, 0, .14), (-.2, -.04, -.03), (-.2, .04, -.03), (.1, 0, -.04)], [(0, 1, 6, 5), (1, 2, 7, 6), (2, 4, 7), (4, 3, 7), (3, 0, 5, 7), (5, 6, 7)], C["red"] if x > 3 else C["blue"], .05, M)
LX, LY = 4.72, -1.55; stone(LX, LY, .12, 4.6, C["rock"]); stone(LX + .35, LY - .2, 0, 3, C["rock2"]); stone(LX - .3, LY - .42, .02, 3, C["rock"])
L = T(LX, LY, .5, 0, .74)
for q in range(5): cone(land, L, 10, .235 - q * .024, .235 - (q + 1) * .024, q * .27, (q + 1) * .27, C["red"] if q % 2 == 0 else C["white"], .03)
cone(land, L, 10, .19, .19, 1.35, 1.4, C["stone"]); cone(glow, L, 8, .085, .085, 1.4, 1.58, lin("#ffe29a", 2.2)); cone(land, L, 8, .15, 0, 1.58, 1.78, C["red"]); cone(land, L, 10, .27, .26, -.12, .03, C["stone"])
LAND = land.done("land", material("land")); GLOW = glow.done("windows", material("windows", emit=.7))

# ---------- moving parts ----------
def sails():
    b = Build()
    for q in range(4):
        M = Matrix.Rotation(q * TAU / 4 + .3, 4, "Y"); box(b, M, -.012, .012, -.012, .012, 0, .62, C["timber"]); box(b, M, .012, .15, -.006, .006, .14, .6, C["cream"])
        for i in range(5): box(b, M, .01, .155, -.01, .01, .14 + i * .113, .152 + i * .113, C["timber"])
    return b
MILLOB = []
for x, y, h in MILLS:
    o = sails().done("mill", bpy.data.materials["land"]); o.location = (x, y - .192, h + .576); o.scale = (.8,) * 3; MILLOB.append(o)
def ship():
    b = Build(); S = [(-.62, .13, .3, .02), (-.4, .2, .24, -.06), (0, .235, .2, -.1), (.36, .17, .23, -.08), (.62, .05, .31, .0), (.74, .0, .36, .1)]
    vs = []
    for x, w, t, k in S: vs += [(x, -w, t), (x, -w * .72, (t + k) / 2 - .02), (x, 0, k), (x, w * .72, (t + k) / 2 - .02), (x, w, t)]
    fs, cs = [], []
    for i in range(len(S) - 1):
        for j_ in range(4): fs.append((i * 5 + j_, i * 5 + 5 + j_, i * 5 + 6 + j_, i * 5 + 1 + j_)); cs.append(C["plank"] if j_ in (0, 3) else lin("#7b4524"))
    fs.append((0, 1, 2, 3, 4)); cs.append(C["plank"]); b.add(vs, fs, cs, .08)
    b.add([(x, s * w * .93, t - .05) for x, w, t, k in S[:-1] for s in (-1, 1)], [(i * 2, i * 2 + 2, i * 2 + 3, i * 2 + 1) for i in range(len(S) - 2)], lin("#c89255"), .08)
    for s in (-1, 1):
        for i in range(len(S) - 1): p, q = S[i], S[i + 1]; b.add([(p[0], s * p[1], p[2]), (q[0], s * q[1], q[2]), (q[0], s * (q[1] + .015), q[2] + .035), (p[0], s * (p[1] + .015), p[2] + .035)], [(0, 1, 2, 3)], C["cream"], .03)
    cone(b, T(.03, 0, 0), 6, .028, .017, 0, 1.6, C["timber"]); cone(b, T(.6, 0, .3) @ Matrix.Rotation(1.25, 4, "Y"), 5, .018, .01, 0, .42, C["timber"])
    box(b, T(-.12, .07, .17), -.07, .07, -.06, .06, 0, .12, C["wheat"]); box(b, T(-.08, -.08, .17), -.05, .06, -.05, .05, 0, .09, C["plank"]); cone(b, T(.24, -.05, .15), 8, .055, .055, 0, .13, C["timber"]); cone(b, T(.28, .07, .15), 8, .05, .05, 0, .12, C["red"])
    for s in (-1, 1):       # a painted stripe along the hull
        for i in range(len(S) - 1): p, q = S[i], S[i + 1]; f = lambda k, u: (k[0], s * (k[1] * (1 - .28 * u) + .004), k[2] - u * (k[2] - (k[2] + k[3]) / 2 + .02)); b.add([f(p, .1), f(q, .1), f(q, .42), f(p, .42)], [(0, 1, 2, 3)], C["blue"], .04)
    def sail(p0, p1, p2, p3, belly, stripe, n=7, swing=0):
        R = Matrix.Rotation(swing, 4, "Z"); off = Vector((.03, 0, 0))
        P = lambda u, v: R @ (Vector(p0).lerp(Vector(p1), u).lerp(Vector(p3).lerp(Vector(p2), u), v) + Vector((0, belly, 0)) * math.sin(math.pi * u) * math.sin(math.pi * min(1, v * .85 + .1))) + off
        vs = [tuple(P(i / n, j_ / n)) for j_ in range(n + 1) for i in range(n + 1)]; fs, cs = [], []
        for j_ in range(n):
            for i in range(n): a = j_ * (n + 1) + i; c = C["red"] if stripe and j_ in (1, 3, 5) else C["white"]; fs += [(a, a + 1, a + n + 2), (a, a + n + 2, a + n + 1)]; cs += [c, c]
        b.add(vs, fs, cs, .03)
    sail((-.86, 0, .5), (0, 0, .44), (0, 0, 1.5), (-.1, 0, 1.52), -.2, True, swing=-1.2)                 # mainsail, out to the left
    box(b, T(.03, 0, 0) @ Matrix.Rotation(-1.2, 4, "Z") @ T(-.45, 0, .46) @ Matrix.Rotation(.07, 4, "Y"), -.46, .44, -.014, .014, -.014, .014, C["timber"])
    sail((.0, 0, .5), (.78, 0, .46), (.03, 0, 1.36), (.0, 0, 1.4), .16, False, swing=-1.1)                # jib, out to the right
    b.add([(.03, 0, 1.6), (.3, .06, 1.55), (.05, 0, 1.47)], [(0, 1, 2)], C["red"])
    for x in (-.16, .02, .2, .38): box(b, T(x, 0, .165), -.012, .012, -.18 + abs(x) * .12, .18 - abs(x) * .12, 0, .02, C["timber"])
    box(b, T(-.63, 0, 0), -.03, .0, -.012, .012, -.12, .34, C["timber"]); box(b, T(-.6, 0, .33), -.02, .24, -.01, .01, 0, .02, C["timber"])       # rudder and tiller
    M = T(-.33, -.07, .2); cone(b, M, 7, .062, .04, 0, .15, C["blue"]); blob(b, M @ T(0, 0, .19), .042, .042, .045, lin("#e8b48c"), .04); cone(b, M @ T(0, 0, .205), 8, .062, .05, 0, .014, C["wheat2"], .03); cone(b, M @ T(0, 0, .215), 7, .038, .022, 0, .04, C["wheat2"], .03)
    b.add([(.0, .04, .11), (.0, -.03, .11), (-.16, .06, .16), (-.16, .02, .16)], [(0, 1, 3, 2)], C["blue"], .02, M)
    return b
SHIPMAT = material("ship", haze=0); SHIPMAT.use_backface_culling = False
foam = material("foam", rough=.9, spec=.1, emit=.4, alpha=True, haze=170)
HERO = {"wide": (1.6, -22.8, 1.43, .43), "tall": (-1.55, -23.4, 1.36, .43)}[VIEW]      # x, y, heading, size: about as long as a house, as it would be
HX, HY, HEAD, HS = HERO; FWD = Vector((math.cos(HEAD), math.sin(HEAD))); SIDE_ = Vector((-FWD.y, FWD.x))
SHIP = ship().done("ship", SHIPMAT)
# The boat never moves. The water runs past it like a treadmill, RUN units per loop, and carries the foam, the buoys and
# its own facets along. Everything on it repeats every RUN units, so the last frame flows into the first.
RUN = 11.0
WAKE, WAKE_N = [], round(RUN / HS / 3.4)      # pieces: birth, reach forward, sideways start and spread, four corners, strength
jag = lambda k: rnd.uniform(-k, k)
for q in range(620):
    sg = rnd.choice((-1, 1)); arm = q < 260
    k = rnd.uniform(.016, .04); e_ = k * rnd.uniform(1.2, 3)
    quad = (e_, jag(k), e_ * rnd.uniform(.2, .8), k * rnd.uniform(.7, 1.3), -e_, jag(k), -e_ * rnd.uniform(.2, .8), -k * rnd.uniform(.5, 1.2))
    WAKE.append((rnd.random(), .68, sg * (.03 + jag(.02)), sg * .34 * rnd.uniform(.92, 1.06), *quad, rnd.uniform(.6, 1)) if arm else (rnd.random(), -.5, sg * rnd.random() ** .8 * .13, sg * rnd.random() * .07, *quad, rnd.uniform(.6, 1)))
b = Build(); b.add([(0, 0, 0)] * (4 * len(WAKE)), [(4 * i, 4 * i + 1, 4 * i + 2, 4 * i + 3) for i in range(len(WAKE))], (1, 1, 1, 1), 0); WAKE_O = b.done("wake", foam)
# Loose foam lying on the water, scattered over one RUN and repeated ahead and behind.
FLECK = []
for _ in range(210): FLECK.append((rnd.uniform(-1, 1) * (.4 + 4.6 * rnd.random()), rnd.uniform(0, RUN), rnd.uniform(.008, .026), rnd.uniform(.004, .012), rnd.uniform(-.5, .5)))
for _ in range(34):       # broken patches, larger, so there is something to follow with the eye
    l0, f0, w0 = rnd.uniform(-1, 1) * (.5 + 5 * rnd.random()), rnd.uniform(0, RUN), rnd.uniform(.07, .2)
    for q in range(rnd.randint(6, 12)): a = rnd.uniform(0, TAU); FLECK.append((l0 + 1.5 * w0 * math.cos(a) + jag(.02), f0 + w0 * math.sin(a) + jag(.02), rnd.uniform(.016, .05), rnd.uniform(.005, .015), -math.sin(a) * .4))
FLECK = [(l_, f + RUN * j_, a, w, k) for j_ in (-1, 0, 1) for l_, f, a, w, k in FLECK]
b = Build(); b.add([(0, 0, 0)] * (4 * len(FLECK)), [(4 * i, 4 * i + 1, 4 * i + 2, 4 * i + 3) for i in range(len(FLECK))], (1, 1, 1, .62), 0); FLECK_O = b.done("flecks", foam)
# Channel buoys lead to the harbour. They come up from far ahead, grow, and slip past: the strongest sign of moving forward.
def buoy(c, top):
    b = Build(); cone(b, T(0, 0, 0), 8, .062, .075, -.05, .035, C["timber"], .05); cone(b, T(0, 0, 0), 8, .068, .05, .035, .1, c, .05); cone(b, T(0, 0, 0), 8, .05, .034, .1, .16, C["white"], .03); cone(b, T(0, 0, 0), 8, .034, .02, .16, .225, c, .05)
    if top: cone(b, T(0, 0, 0), 4, .034, .0, .235, .29, c, .04)
    else: blob(b, T(0, 0, .255), .028, .028, .028, c, .03)
    return b.done("buoy", SHIPMAT)
BUOYS = [(buoy(c, top), l_, f0 + RUN * j_) for c, top, l_, f0 in ((C["red"], True, -.62, 4.0), (C["pine2"], False, 1.75, 9.5)) for j_ in (-1, 0, 1)]
def gull():
    objs = []
    for s in (-1, 1): b = Build(); b.add([(.05, 0, 0), (-.05, 0, 0), (-.05, s * .17, .02), (.02, s * .17, .02), (-.07, s * .34, 0)], [(0, 1, 2, 3), (3, 2, 4)], C["white"], .02); objs.append(b.done("wing", SHIPMAT))
    b = Build(); blob(b, T(0, 0, 0), .1, .028, .028, C["white"], .05); objs.append(b.done("body", SHIPMAT)); return objs
GULLS = [(gull(), c, r, h, ph, d) for c, r, h, ph, d in (((3.2, -1.2), 1.7, 3.6, 0, 1), ((3.0, -1.0), 2.1, 4.1, .23, 1), ((-1.5, 1.5), 2.6, 5.0, .6, -1))]
PUFF = material("smoke", rough=1, spec=0, alpha=True); SMOKE = []
for n_, (hx, hy, hz) in enumerate(((SQ - .4, -2.75, TILES[16][3] + .55), (SQ + .56, -2.68, TILES[16][3] + .5), (hexv(TILES[7], 5)[0], hexv(TILES[7], 5)[1], TILES[7][3] + .55))):
    for i in range(12): b = Build(); blob(b, T(0, 0, 0), 1, 1, .85, (*lin("#f6dccb"), .22), .14); o = b.done("puff", PUFF); SMOKE.append((o, hx, hy, hz, i / 12 + n_ * .03))

# ---------- sea ----------
CAMS = {"wide": dict(at=(2.35, -25, .5), tan=.56, pitch=.6, size=(1920, 1080), near=.9), "tall": dict(at=(-1.1, -26, .52), tan=.42, pitch=14.0, size=(720, 1280), near=.28)}
cam = CAMS[VIEW]; W_, H_ = cam["size"]; cx, cy, cz = cam["at"]
step = .0165; half = math.atan(cam["tan"]) + (.14 if VIEW == "wide" else .34); rs = np.random.default_rng(5)
# Every wave rolls from the island toward the camera, a whole number of times per loop, all at about the same speed.
WAVES = []
for wl, turn, amp in ((5.0, .12, .044), (2.9, -.3, .044), (1.7, .36, .032), (1.05, -.15, .019), (.72, .5, .010), (.5, -.55, .006)):
    a = HEAD + turn; k = TAU / wl; n_ = max(1, round(.95 * 12 / wl)); WAVES.append((amp, wl, k * math.cos(a), k * math.sin(a), n_, rnd.random() * TAU))
def shoredist(x, y): return np.hypot(x, y) - np.interp(np.arctan2(y, x) % TAU, ang + [TAU], SHORE + [SHORE[0]])
def height(x, y, t):
    z = 0; size = step * np.hypot(x - cx, y - cy)
    for amp, wl, kx, ky, n, ph in WAVES: z = z + amp * np.clip(1.6 - 4 * size / wl, 0, 1) * (2 * ((np.sin(kx * x + ky * y + n * TAU * t + ph) + 1) / 2) ** 1.7 - .8)       # sharper tops, flatter troughs
    return z * np.clip(.18 + shoredist(x, y) * .28, .12, 1) / (1 + (np.hypot(x - cx, y - cy) / 70) ** 2)
# The facets lie on the moving water. Rings of squares surround the camera, each ring twice as coarse as the one inside it;
# near its outer edge a ring's corners slide onto the next ring's, so nothing pops as the water carries it closer.
CF, CL = (cx - HX) * FWD.x + (cy - HY) * FWD.y, (cx - HX) * SIDE_.x + (cy - HY) * SIDE_.y; REACH = 40
RINGS = [(RUN / 2 ** m, 2 ** m) for m in range(7, -1, -1)]; HASH = [rs.uniform(-1, 1, (n_, 512, 5)) for _, n_ in RINGS]
def corner(q, i, j_, t):       # where a corner of ring q lies now, with its share of unevenness
    c, n_ = RINGS[q]; h = HASH[q][i % n_, j_ % 512]; return i * c - RUN * t + .28 * c * h[..., 0], j_ * c + .28 * c * h[..., 1], c * (.05 * h[..., 2] + .012 * np.sin(TAU * t * 2 + 3 * h[..., 3]))
def surface(t):
    V, F_, K, o, hole = [], [], [], 0, None
    for q, (c, n_) in enumerate(RINGS):
        c2 = 2 * c; si, sj = math.floor((CF + RUN * t) / c2 + 1e-9), math.floor(CL / c2); i, j_ = np.meshgrid(np.arange(2 * (si - REACH), 2 * (si + REACH) + 1), np.arange(2 * (sj - REACH), 2 * (sj + REACH) + 1), indexing="ij")
        f, l_, up = corner(q, i, j_, t)
        if q + 1 < len(RINGS):
            f2, l2, up2 = corner(q + 1, i // 2, j_ // 2, t); d = np.maximum(abs(i * c - RUN * t - CF), abs(j_ * c - CL)) / (REACH * c2); m = np.clip((d - .62) / .3, 0, 1); f, l_, up = f + (f2 - f) * m, l_ + (l2 - l_) * m, up + (up2 - up) * m
        x, y = HX + FWD.x * f + SIDE_.x * l_, HY + FWD.y * f + SIDE_.y * l_; keep = np.ones((i.shape[0] - 1, i.shape[1] - 1), bool)
        if hole: a, b_ = hole[0] - i[0, 0], hole[1] - j_[0, 0]; keep[a:a + 2 * REACH, b_:b_ + 2 * REACH] = False
        hole = (si - REACH, sj - REACH); mx, my = x[:-1, :-1] - cx, y[:-1, :-1] - cy; keep &= (abs(np.arctan2(mx, my + 2.5 * c + .3)) < half + .12) & (my > -2 * c - .2)
        ii, jj = np.nonzero(keep); w = i.shape[1]; p0 = ii * w + jj; p1, p2, p3 = p0 + 1, p0 + w + 1, p0 + w; h = HASH[q][i[ii, jj] % n_, j_[ii, jj] % 512]; e = (h[:, 3] > 0)[:, None]
        T1, T2 = np.where(e, np.stack([p0, p1, p2], 1), np.stack([p0, p1, p3], 1)), np.where(e, np.stack([p0, p2, p3], 1), np.stack([p1, p2, p3], 1)); tr = np.concatenate([T1, T2]); used, inv = np.unique(tr, return_inverse=True)
        V.append(np.stack([x.ravel()[used], y.ravel()[used], up.ravel()[used]], 1)); F_.append(inv.reshape(-1, 3) + o); K.append(np.concatenate([np.stack([h[:, 4], h[:, 2]], 1), np.stack([h[:, 0], h[:, 1]], 1)])); o += len(used)
    V, F_, K = np.concatenate(V), np.concatenate(F_)[:, ::-1], np.concatenate(K); V[:, 2] += height(V[:, 0], V[:, 1], t); return V, F_, K
sea = bpy.data.meshes.new("sea"); sea.materials.append(material("sea", rough=.2, spec=.45, haze=170))
deep, mid_, shal = (np.array(lin(c)) for c in ("#0a6fbe", "#12a0cf", "#7ff0dc")); crest_c, foam_c = np.array(lin("#41cfe6")), np.array((.93, .98, 1.0))
def paint(t):       # deep blue in the troughs, bright near the tops, white where a top breaks
    V, F_, K = surface(t); TX, TY = V[F_, 0].mean(1), V[F_, 1].mean(1); sd = shoredist(TX, TY); far_ = np.hypot(TX - cx, TY - cy); open_ = np.clip(sd / 3 - .3, 0, 1); speck = .05 * K[:, 1]
    u = np.clip(sd / 1.5, 0, 1)[:, None] ** .8; w = np.clip((sd - 1) / 7, 0, 1)[:, None]; fc = np.clip(((shal * (1 - u) + mid_ * u) * (1 - w) + deep * w) * (1 + .1 * K[:, :1]), 0, 1)
    z = height(TX, TY, t); lift = np.clip((z + .015) / .12, 0, 1)[:, None] * open_[:, None] * np.clip((far_ - .2) / 2.2, .3, 1)[:, None]
    mf, ml = (TX - HX) * FWD.x + (TY - HY) * FWD.y + RUN * t, (TX - HX) * SIDE_.x + (TY - HY) * SIDE_.y; patch = np.sin(TAU * 3 / RUN * mf - .9 * ml + 1) * .5 + np.sin(TAU / RUN * mf + 2.3 * ml) * .5
    white = np.clip((z + speck * .5 + .02 * patch - .098) / .024, 0, 1)[:, None] * open_[:, None] * (np.clip(1.25 - far_ / 60, 0, 1) * np.clip((far_ - 1.1) / 1.4, 0, 1))[:, None]
    c_ = fc * (1 - .75 * lift) + crest_c * .75 * lift; c_ = c_ * (.82 + .18 * lift) * (1 - white) + foam_c * white; nf = len(F_)
    sea.clear_geometry(); sea.vertices.add(len(V)); sea.vertices.foreach_set("co", V.astype(np.float32).ravel()); sea.loops.add(3 * nf); sea.loops.foreach_set("vertex_index", F_.astype(np.int32).ravel()); sea.polygons.add(nf); sea.polygons.foreach_set("loop_start", np.arange(0, 3 * nf, 3, dtype=np.int32)); sea.update(calc_edges=True); sea.shade_flat()
    sea.color_attributes.new("Col", "FLOAT_COLOR", "CORNER").data.foreach_set("color", np.repeat(np.concatenate([c_, np.ones((nf, 1))], 1), 3, 0).astype(np.float32).ravel())
sea_o = bpy.data.objects.new("sea", sea); sc.collection.objects.link(sea_o)
def surf_mesh(name, inner, outer, a0):
    b = Build(); vs = [(0, 0, 0)] * (SEG * 2 * 2); fs = [(i, (i + 1) % (2 * SEG), 2 * SEG + (i + 1) % (2 * SEG), 2 * SEG + i) for i in range(2 * SEG)]; b.add(vs, fs, [(1, .97, .94, a0 * rnd.uniform(.55, 1)) for _ in fs], 0); return b.done(name, foam), inner, outer
FOAM = [surf_mesh("surf", -.1, .1, .9), surf_mesh("surf2", .3, .36, .45)]; fph = [rnd.random() * TAU for _ in range(2 * SEG)]

# ---------- horizon, clouds, sky ----------
# Clouds come from the point the boat is steering for, spread, and pass overhead. Each takes the next one's place in one loop.
CLOUDS, CMAT, LANE = [], material("clouds", rough=1, spec=0, emit=.34, haze=900), 4
for X, Z, s, ph in ((-128, 40, 9, .1), (-74, 30, 9.5, .55), (-30, 37, 8, .85), (14, 29, 9, .3), (52, 38, 9.5, .7), (104, 31, 9, .0)):
    b = Build()
    for q in range(6): k = 1 - abs(q - 2.5) / 3.6; blob(b, T((q - 2.5) * s * .62, rnd.uniform(-2, 2), rnd.uniform(-.1, .2) * s * k), s * .56 * k + 1, s * .5 * k + 1, s * .4 * k + .5, lin("#ffffff"), .1, 2, .02, -s * .13)
    first = b.done("cloud", CMAT); CLOUDS.append((first, X, Z, ph / LANE))
    for q in range(1, LANE): o = first.copy(); sc.collection.objects.link(o); CLOUDS.append((o, X, Z, (q + ph) / LANE))
world = bpy.data.worlds.new("sky"); sc.world = world; world.use_nodes = True; n, l = world.node_tree.nodes, world.node_tree.links; bg = n["Background"]
tc = n.new("ShaderNodeTexCoord"); sep = n.new("ShaderNodeSeparateXYZ"); ramp = n.new("ShaderNodeValToRGB"); l.new(tc.outputs["Generated"], sep.inputs[0]); l.new(sep.outputs["Z"], ramp.inputs[0])
stops = [(0, "#d9f4ff"), (.035, "#b9e9ff"), (.10, "#83d3fb"), (.19, "#4fb8f3"), (.36, "#2f9ae8"), (.7, "#2a86d8"), (1, "#2a80d0")]; cr = ramp.color_ramp; cr.interpolation = "LINEAR"
while len(cr.elements) < len(stops): cr.elements.new(.5)
for el_, (p, c) in zip(cr.elements, stops): el_.position = p; el_.color = (*lin(c), 1)
l.new(ramp.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 1.0
def lamp(az, el, color, power, soft):
    d = bpy.data.lights.new("sun", "SUN"); d.energy = power; d.angle = math.radians(soft); d.color = lin(color); o = bpy.data.objects.new("sun", d); sc.collection.objects.link(o); a, e = math.radians(az), math.radians(el)
    o.rotation_euler = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e))).to_track_quat("Z", "Y").to_euler(); o.visible_glossy = False; return o
lamp(142, 40, "#fff0d0", 3.7, 1.5); lamp(300, 50, "#dff1ff", .5, 25)

# ---------- camera and output ----------
cd = bpy.data.cameras.new("cam"); co_ = bpy.data.objects.new("cam", cd); sc.collection.objects.link(co_); sc.camera = co_; cd.sensor_fit = "HORIZONTAL"; cd.sensor_width = 36; cd.lens = 18 / cam["tan"]; cd.clip_end = 5000; co_.location = cam["at"]; co_.rotation_euler = (math.radians(90 - cam["pitch"]), 0, 0); cd.clip_start = .02
r = sc.render; r.resolution_x, r.resolution_y, r.resolution_percentage = W_, H_, round(100 * SCALE); r.fps = FPS; r.use_persistent_data = True; r.image_settings.file_format = "PNG"; r.image_settings.compression = 15
r.engine = "CYCLES"; p = bpy.context.preferences.addons["cycles"].preferences; p.compute_device_type = "OPTIX"; p.get_devices()
for d in p.devices: d.use = d.type == "OPTIX"
c = sc.cycles; c.device = "GPU"; c.samples = SAMPLES; c.use_adaptive_sampling = True; c.adaptive_threshold = .02; c.use_denoising = True; c.denoiser = "OPENIMAGEDENOISE"; c.denoising_use_gpu = True; c.max_bounces = 5; c.diffuse_bounces = 2; c.glossy_bounces = 3; c.transparent_max_bounces = 8; c.sample_clamp_indirect = 4; c.caustics_reflective = c.caustics_refractive = False
if ENGINE == "eevee":      # rasterised: much quicker, with reflections and bounced light approximated on screen
    r.engine = "BLENDER_EEVEE_NEXT"; e_ = sc.eevee; e_.taa_render_samples = SAMPLES; e_.use_shadows = True; e_.shadow_ray_count = 2; e_.shadow_step_count = 8
    e_.use_raytracing = True; e_.ray_tracing_method = "SCREEN"; e_.ray_tracing_options.resolution_scale = "1"; e_.ray_tracing_options.use_denoise = False
    for m in bpy.data.materials:
        if m.name.startswith(("foam", "smoke")): m.surface_render_method = "BLENDED"; m.use_transparent_shadow = True
sc.view_settings.view_transform = "Standard"; sc.view_settings.exposure = -.12
sc.use_nodes = True; nt = sc.node_tree; nt.nodes.clear(); rl, gl, cp = (nt.nodes.new(k) for k in ("CompositorNodeRLayers", "CompositorNodeGlare", "CompositorNodeComposite")); gl.glare_type = "FOG_GLOW"; gl.quality = "HIGH"; gl.threshold = 1.15; gl.size = 7; gl.mix = -.93; nt.links.new(rl.outputs[0], gl.inputs[0]); hs = nt.nodes.new("CompositorNodeHueSat"); hs.inputs["Saturation"].default_value = 1.04; nt.links.new(gl.outputs[0], hs.inputs["Image"]); nt.links.new(hs.outputs[0], cp.inputs[0])

WAKE_A, FLECK_A = np.array(WAKE, float), np.array(FLECK, float)
def ride(o, x, y, up, t):       # lay loose foam on the moving surface
    z = np.where(shoredist(x, y) > .5, height(x, y, t) + up, -3); o.data.vertices.foreach_set("co", np.stack([x, y, z], -1).astype(np.float32).ravel()); o.data.update()
def pose(f):
    t = (f % N) / N; p = TAU * t
    co_.location = (cx, cy, cz + .014 * math.sin(2 * p) + .006 * math.sin(3 * p + 1)); co_.rotation_euler = (math.radians(90 - cam["pitch"] + .16 * math.sin(2 * p + .9)), math.radians(.3 * math.sin(p + .4) + .12 * math.sin(3 * p)), 0)       # the viewer is afloat too
    for o, X, Z, ph in CLOUDS:
        u = (ph + t / LANE) % 1; d = 430 * (52 / 430) ** u; k = min(1, u / .16) ** .8; o.location = (cx + FWD.x * d + SIDE_.x * -X, cy + FWD.y * d + SIDE_.y * -X, Z); o.scale = (max(.001, k),) * 3; o.rotation_euler = (0, 0, HEAD - TAU / 4)
    for i, o in enumerate(MILLOB): o.rotation_euler = (0, p * (1 if i == 0 else 1) + i * .4, 0)
    paint(t); H = lambda x, y: float(height(np.float64(x), np.float64(y), t)); at_ = lambda f, l_: (HX + (FWD.x * f + SIDE_.x * l_) * HS, HY + (FWD.y * f + SIDE_.y * l_) * HS)
    zb, zs, zl, zr = H(*at_(.55, 0)), H(*at_(-.55, 0)), H(*at_(0, .25)), H(*at_(0, -.25))
    SHIP.location = (HX, HY, (zb + zs + zl + zr) / 4 + .015); SHIP.scale = (HS,) * 3; SHIP.rotation_euler = (math.atan2(zl - zr, .5 * HS) * .5 + math.radians(2.5) * math.sin(2 * p), -math.atan2(zb - zs, 1.1 * HS) * .6 - .03, HEAD)
    ph, f0, l0, sp, *quad, a0 = WAKE_A.T; u = (ph + WAKE_N * t) % 1; f = f0 - 3.4 * u; l_ = l0 + sp * 3.4 * u; g = np.minimum(1, u / .04) * (1 - u) ** .5 * (1 + .5 * u); q_ = np.stack(quad, 1).reshape(-1, 4, 2) * g[:, None, None]; f, l_ = f[:, None] + q_[..., 0], l_[:, None] + q_[..., 1]
    ride(WAKE_O, HX + (FWD.x * f + SIDE_.x * l_) * HS, HY + (FWD.y * f + SIDE_.y * l_) * HS, .012, t); a = np.ones((len(ph), 4, 4), np.float32); a[..., 3] = (a0 * (1 - u) ** .8)[:, None]; WAKE_O.data.color_attributes["Col"].data.foreach_set("color", a.ravel())
    lat, f, ln, wd, sk = FLECK_A.T[:, :, None]; f = f - RUN * t; g = np.clip((RUN * 1.0 - f) / 3, 0, 1) * ~((abs(lat) < .3 * HS) & (f > -2.2 * HS) & (f < .8 * HS)) * np.clip(np.hypot(f - CF, lat - CL) / 3, .22, 1)       # smaller right by the viewer
    df = np.concatenate([-wd, -wd, wd, wd * .7], 1); dl = np.concatenate([-ln, ln * .8, ln, -ln * .9], 1); f = f + (df + sk * dl) * g; l_ = lat + dl * g
    ride(FLECK_O, HX + FWD.x * f + SIDE_.x * l_, HY + FWD.y * f + SIDE_.y * l_, .01, t)
    for i, (o, l_, f) in enumerate(BUOYS):
        f = f - RUN * t; x, y = HX + FWD.x * f + SIDE_.x * l_, HY + FWD.y * f + SIDE_.y * l_; o.location = (x, y, H(x, y) + .01); k = .82 * min(1, max(.001, (12.5 - f) / 3)); o.scale = (k,) * 3; o.rotation_euler = (.16 * math.sin(3 * p + l_), .13 * math.sin(2 * p + 2 * l_), 0); o.hide_render = f > 12.5 or f < CF - .6
    for o, a_, b_ in FOAM:
        vs = []
        for ring in (0, 1):
            for i in range(2 * SEG):
                a = TAU * i / (2 * SEG); s = math.sin(p + fph[i // 6 * 6 % (2 * SEG)] * .5 + 5 * a); rr = shore(a) + (a_ if ring == 0 else b_ + .035 * math.sin(fph[i])) + .07 * s; vs += [rr * math.cos(a), rr * math.sin(a), max(.065, float(height(np.float64(rr * math.cos(a)), np.float64(rr * math.sin(a)), t)) + .03)]
        o.data.vertices.foreach_set("co", vs); o.data.update()
    for (l_, r_, bd), (gx, gy), rr, h, ph, d in GULLS:
        a = d * p + ph * TAU; pos = (gx + rr * math.cos(a), gy + rr * .7 * math.sin(a), h + .15 * math.sin(2 * p + ph * 9)); head = a + d * TAU / 4; fl = .5 * math.sin(14 * p + ph * 20)
        for o, s in ((l_, -1), (r_, 1)): o.location = pos; o.rotation_euler = (s * fl + d * -.25, 0, head)
        bd.location = pos; bd.rotation_euler = (0, 0, head)
    for o, x, y, z, ph in SMOKE:
        u = (ph + t) % 1; o.location = (x - .55 * u ** 1.3, y + .1 * u, z + .85 * u); o.scale = (max(.001, .13 * math.sin(math.pi * u) ** .7 * (.5 + u)),) * 3; o.rotation_euler = (0, 0, ph * 9)

os.makedirs(OUT, exist_ok=True); import time
for f in range(F0, F1 + 1, STEP):
    path = os.path.join(OUT, f"{f:04d}.png")
    if MODE == "anim" and os.path.exists(path): continue
    s = time.time(); pose(f); r.filepath = path; bpy.ops.render.render(write_still=True); print(f"FRAME {f} {time.time() - s:.1f}s", flush=True)
