"""Runs inside Blender (blender -b --factory-startup --python blender_stage.py -- spec.json).

Builds the stage that fltut/stage3d.py described (flat emissive geometry, a text atlas, a camera
path) and renders it with Eevee: real perspective, depth of field and motion blur. Colors are
exact: emission-only materials and the Standard view transform, so #ffffff stays #ffffff."""
import json
import math
import os
import sys

import bpy


def log(*a):
    print("[stage]", *a, flush=True)


def tryset(obj, attr, val):
    try:
        setattr(obj, attr, val)
        return True
    except (AttributeError, TypeError, ValueError):
        return False


def lin(hexc):
    h = hexc.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


def fcurve(id_, path, index):
    ad = id_.animation_data
    act = ad.action
    try:
        fcs = act.fcurves
    except AttributeError:
        from bpy_extras import anim_utils
        fcs = anim_utils.action_get_channelbag_for_slot(act, ad.action_slot).fcurves
    for fc in fcs:
        if fc.data_path == path and fc.array_index == index:
            return fc
    raise KeyError(path)


def animate(owner, prop, index, values, id_=None, path=None, extrapolate=False):
    """one key per frame (frame 1..n), linear"""
    id_ = id_ or owner
    if index is None:
        owner.keyframe_insert(prop, frame=1)
        idx = 0
    else:
        owner.keyframe_insert(prop, index=index, frame=1)
        idx = index
    fc = fcurve(id_, path or prop, idx)
    kp = fc.keyframe_points
    while len(kp) > 0:
        kp.remove(kp[0], fast=True)
    kp.add(len(values))
    co = []
    for i, v in enumerate(values):
        co += [i + 1, v]
    kp.foreach_set("co", co)
    for k in kp:
        k.interpolation = "LINEAR"
    if extrapolate:
        fc.extrapolation = "LINEAR"
    fc.update()


# --------------------------------------------------------------------------
def setup(sc, spec):
    for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        if tryset(sc.render, "engine", eng):
            break
    log("engine", sc.render.engine)
    r = sc.render
    r.resolution_x, r.resolution_y = spec["size"]
    r.resolution_percentage = 100
    r.fps = spec["fps"]
    r.image_settings.file_format = "PNG"
    # transparent: the page behind the window is composited later (backdrop footage, white fades)
    r.film_transparent = bool(spec.get("transparent"))
    r.image_settings.color_mode = "RGBA" if r.film_transparent else "RGB"
    r.image_settings.color_depth = "8"
    tryset(r, "use_persistent_data", True)
    tryset(r, "use_motion_blur", True)
    tryset(r, "motion_blur_shutter", 0.5)
    ee = sc.eevee
    tryset(ee, "taa_render_samples", spec["samples"])
    tryset(ee, "use_motion_blur", True)
    tryset(ee, "motion_blur_shutter", 0.5)
    tryset(ee, "motion_blur_steps", 2)
    tryset(ee, "motion_blur_position", "CENTER")
    tryset(ee, "use_bokeh_jittered", True)
    tryset(ee, "bokeh_max_size", 200.0)
    tryset(ee, "use_gtao", False)
    tryset(ee, "use_bloom", False)
    tryset(ee, "use_shadows", False)
    tryset(ee, "use_raytracing", False)
    vs = sc.view_settings
    tryset(vs, "view_transform", "Standard")
    tryset(vs, "look", "None")
    vs.exposure = 0.0
    vs.gamma = 1.0
    tryset(sc.display_settings, "display_device", "sRGB")
    w = bpy.data.worlds.new("page")
    sc.world = w
    tryset(w, "use_nodes", True)
    bgn = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bgn.inputs[0].default_value = (1, 1, 1, 1)
    bgn.inputs[1].default_value = 1.0
    tryset(bpy.context.preferences.system, "anisotropic_filter", "FILTER_16")


def mix_rgba(nt, fac, a, b):
    m = nt.nodes.new("ShaderNodeMix")
    m.data_type = "RGBA"
    ins = [s for s in m.inputs if s.type == "RGBA"]
    nt.links.new(fac, m.inputs[0])
    if isinstance(a, tuple):
        ins[0].default_value = a
    else:
        nt.links.new(a, ins[0])
    if isinstance(b, tuple):
        ins[1].default_value = b
    else:
        nt.links.new(b, ins[1])
    return next(s for s in m.outputs if s.type == "RGBA")


def _math(ng, op, a, b):
    m = ng.nodes.new("ShaderNodeMath")
    m.operation = op
    for k, v in enumerate((a, b)):
        if isinstance(v, (int, float)):
            m.inputs[k].default_value = v
        else:
            ng.links.new(v, m.inputs[k])
    return m.outputs[0]


def state_group(spec):
    """played / now masks from world x against the playhead (keyed per frame), plus the window's
    clip masks: tracks (content area), ruler, rows (track-name column, y only)"""
    ng = bpy.data.node_groups.new("state", "ShaderNodeTree")
    for nm in ("played", "now", "tracks", "ruler", "rows"):
        ng.interface.new_socket(nm, in_out="OUTPUT", socket_type="NodeSocketFloat")
    out = ng.nodes.new("NodeGroupOutput")
    geo = ng.nodes.new("ShaderNodeNewGeometry")
    sep = ng.nodes.new("ShaderNodeSeparateXYZ")
    ng.links.new(geo.outputs["Position"], sep.inputs[0])
    x, y = sep.outputs[0], sep.outputs[1]
    ph = ng.nodes.new("ShaderNodeValue")
    ph.name = "ph"
    P = ph.outputs[0]
    played = _math(ng, "LESS_THAN", x, _math(ng, "SUBTRACT", P, spec["trail"]))
    past = _math(ng, "LESS_THAN", x, P)
    ng.links.new(played, out.inputs["played"])
    ng.links.new(_math(ng, "SUBTRACT", past, played), out.inputs["now"])
    c = spec["clip"]
    xin = _math(ng, "MULTIPLY", _math(ng, "GREATER_THAN", x, _math(ng, "ADD", P, c["cl"])),
                _math(ng, "LESS_THAN", x, _math(ng, "ADD", P, c["xr"])))
    rows = _math(ng, "MULTIPLY", _math(ng, "GREATER_THAN", y, c["yb"]), _math(ng, "LESS_THAN", y, 0.0))
    ruler = _math(ng, "MULTIPLY", _math(ng, "GREATER_THAN", y, 0.0), _math(ng, "LESS_THAN", y, c["rt"]))
    ng.links.new(_math(ng, "MULTIPLY", xin, rows), out.inputs["tracks"])
    ng.links.new(_math(ng, "MULTIPLY", xin, ruler), out.inputs["ruler"])
    ng.links.new(rows, out.inputs["rows"])
    p0, dp = spec["ph"]
    n = spec["nframes"]
    animate(ph.outputs[0], "default_value", None, [p0, p0 + dp * (n - 1)], id_=ng,
            path='nodes["ph"].outputs[0].default_value', extrapolate=True)
    fc = fcurve(ng, 'nodes["ph"].outputs[0].default_value', 0)
    fc.keyframe_points[1].co = (n, p0 + dp * (n - 1))
    fc.update()
    return ng


def alpha_out(mat, nt, em, out, alpha):
    if alpha is None:
        nt.links.new(em.outputs[0], out.inputs["Surface"])
        return
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(alpha, mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    tryset(mat, "surface_render_method", "DITHERED")
    tryset(mat, "blend_method", "HASHED")


def new_material(name):
    mat = bpy.data.materials.new(name)
    tryset(mat, "use_nodes", True)
    nt = mat.node_tree
    for nd in list(nt.nodes):
        nt.nodes.remove(nd)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = 1.0
    return mat, nt, em, out


def make_material(name, m, group, atlas_img):
    mat, nt, em, out = new_material(name)
    g = None
    if m["kind"] == "static":
        em.inputs["Color"].default_value = lin(m["color"])
    else:
        g = nt.nodes.new("ShaderNodeGroup")
        g.node_tree = group
        c = mix_rgba(nt, g.outputs["now"], lin(m["ahead"]), lin(m["now"]))
        c = mix_rgba(nt, g.outputs["played"], c, lin(m["played"]))
        nt.links.new(c, em.inputs["Color"])
    alpha = None
    if m.get("atlas"):
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = atlas_img
        tex.interpolation = "Linear"
        alpha = tex.outputs["Color"]
    if m.get("clip"):
        if g is None:
            g = nt.nodes.new("ShaderNodeGroup")
            g.node_tree = group
        mask = g.outputs[m["clip"]]
        if alpha is None:
            alpha = mask
        else:
            mul = nt.nodes.new("ShaderNodeMath")
            mul.operation = "MULTIPLY"
            nt.links.new(alpha, mul.inputs[0])
            nt.links.new(mask, mul.inputs[1])
            alpha = mul.outputs[0]
    if m.get("alpha") is not None:                    # a constant opacity (FL's playhead darkens what's under it)
        if alpha is None:
            v = nt.nodes.new("ShaderNodeValue")
            v.outputs[0].default_value = float(m["alpha"])
            alpha = v.outputs[0]
        else:
            alpha = _mat_math(nt, alpha, float(m["alpha"]))
    alpha_out(mat, nt, em, out, alpha)
    return mat


def image_material(name, path, color=None, alpha_scale=1.0):
    """emissive image with its alpha; color overrides the image's rgb (for tinted shadows)"""
    img = bpy.data.images.load(path)
    mat, nt, em, out = new_material(name)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    if color:
        em.inputs["Color"].default_value = lin(color)
    else:
        nt.links.new(tex.outputs["Color"], em.inputs["Color"])
    a = tex.outputs["Alpha"]
    if alpha_scale != 1.0:
        a = _mat_math(nt, a, alpha_scale)
    alpha_out(mat, nt, em, out, a)
    return mat


def sequence_material(name, path, length):
    """emissive image sequence with its alpha, looping, one image per render frame (the petals'
    boil: each drawing is in the sequence for as many frames as it's held)"""
    img = bpy.data.images.load(path)
    tryset(img, "source", "SEQUENCE")
    mat, nt, em, out = new_material(name)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    iu = tex.image_user
    iu.frame_duration = int(length)
    iu.frame_start = 1
    iu.frame_offset = 0
    tryset(iu, "use_cyclic", True)
    tryset(iu, "use_auto_refresh", True)
    nt.links.new(tex.outputs["Color"], em.inputs["Color"])
    alpha_out(mat, nt, em, out, tex.outputs["Alpha"])
    return mat


def movie_material(name, path, nframes, offset=0):
    """an opaque emissive plane playing a movie, one movie frame per render frame"""
    img = bpy.data.images.load(path)
    tryset(img, "source", "MOVIE")
    mat, nt, em, out = new_material(name)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    iu = tex.image_user
    iu.frame_duration = max(1, int(getattr(img, "frame_duration", 0) or nframes))
    iu.frame_start = 1
    iu.frame_offset = int(offset)
    tryset(iu, "use_cyclic", True)
    tryset(iu, "use_auto_refresh", True)
    nt.links.new(tex.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return mat


def show_between(ob, spans, n):
    """hide_render keyed so the object only renders inside the given [f0, f1) frame spans"""
    keys = {0: True}
    for f0, f1 in spans:
        keys[f0] = False
        keys[f1] = True
    for f in sorted(keys):
        ob.hide_render = keys[f]
        ob.keyframe_insert("hide_render", frame=f + 1)
    ad = ob.animation_data
    if ad and ad.action:
        for fc in (getattr(ad.action, "fcurves", None) or []):
            for kp in fc.keyframe_points:
                kp.interpolation = "CONSTANT"


def _mat_math(nt, a, k):
    m = nt.nodes.new("ShaderNodeMath")
    m.operation = "MULTIPLY"
    nt.links.new(a, m.inputs[0])
    m.inputs[1].default_value = k
    return m.outputs[0]


def mesh_object(name, quads, mat, parent, uvs=None, faces3d=None):
    verts, faces = [], []
    for z, x0, y0, x1, y1 in quads:
        i = len(verts)
        verts += [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
        faces.append((i, i + 1, i + 2, i + 3))
    for pts in faces3d or []:
        i = len(verts)
        verts += [tuple(p) for p in pts]
        faces.append(tuple(range(i, i + len(pts))))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    if uvs is not None:
        layer = me.uv_layers.new(name="UVMap")
        flat = []
        for u0, v0, u1, v1 in uvs:
            flat += [u0, v0, u1, v0, u1, v1, u0, v1]
        layer.data.foreach_set("uv", flat)
    me.update()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if parent is not None:
        ob.parent = parent
    return ob


def two_keys(ob, prop, index, v0, v1, n):
    animate(ob, prop, index, [v0, v1], extrapolate=True)
    fc = fcurve(ob, prop, index)
    fc.keyframe_points[1].co = (n, v1)
    fc.update()


def spinning(name, mat, parent, x, y, z, size, rot, turns_per_sec, n, fps):
    s = size / 2
    ob = mesh_object(name, [(0.0, -s, -s, s, s)], mat, parent, [(0, 0, 1, 1)])
    ob.location = (x, y, z)
    two_keys(ob, "rotation_euler", 2, rot, rot - 2 * math.pi * turns_per_sec * (n - 1) / fps, n)
    return ob


def petal(name, mat, pt, n, fps):
    """a sakura petal in world space: it falls, drifts, sways side to side and tumbles"""
    h = pt["size"]
    w = h * 0.72
    ob = mesh_object(name, [(0.0, -w / 2, -h / 2, w / 2, h / 2)], mat, None, [(0, 0, 1, 1)])
    ob.location = (pt["x"], pt["y"], pt["z"])
    sec = (n - 1) / fps
    two_keys(ob, "location", 0, pt["x"], pt["x"] + pt["drift"] * sec, n)
    two_keys(ob, "location", 1, pt["y"], pt["y"] - pt["fall"] * sec, n)
    fc = fcurve(ob, "location", 0)
    mod = fc.modifiers.new("FNGENERATOR")
    tryset(mod, "function_type", "SIN")
    tryset(mod, "amplitude", pt["sway"])
    tryset(mod, "phase_multiplier", 2 * math.pi * pt["sway_hz"] / fps)
    tryset(mod, "phase_offset", pt["phase"])
    tryset(mod, "use_additive", True)
    for k in range(3):
        two_keys(ob, "rotation_euler", k, pt["rot"][k], pt["rot"][k] + 2 * math.pi * pt["spin"][k] * sec, n)
    return ob


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    spec = json.load(open(argv[0]))
    sc = bpy.context.scene
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    setup(sc, spec)
    n = spec["nframes"]
    fps = spec["fps"]
    atlas = bpy.data.images.load(spec["atlas"])
    atlas.colorspace_settings.name = "Non-Color"
    group = state_group(spec)
    mats = {k: make_material(k, m, group, atlas) for k, m in spec["materials"].items()}

    p0, dp = spec["ph"]
    follow = bpy.data.objects.new("follow", None)
    sc.collection.objects.link(follow)
    two_keys(follow, "location", 0, p0, p0 + dp * (n - 1), n)
    cam_spec = spec["camera"]
    scroll = bpy.data.objects.new("scroll", None)
    sc.collection.objects.link(scroll)
    hscroll = bpy.data.objects.new("hscroll", None)
    sc.collection.objects.link(hscroll)
    hscroll.parent = follow
    for ob in (scroll, hscroll):
        animate(ob, "location", 1, cam_spec["scroll"])
    parents = {"world": None, "follow": follow, "scroll": scroll, "hscroll": hscroll}

    buckets = {}
    for mat, grp, z, x0, y0, x1, y1 in spec["rects"]:
        buckets.setdefault((mat, grp), ([], []))[0].append((z, x0, y0, x1, y1))
    for mat, grp, pts in spec.get("faces", []):
        buckets.setdefault((mat, grp), ([], []))[1].append(pts)
    for (mat, grp), (quads, f3) in buckets.items():
        mesh_object(f"{mat}.{grp}", quads, mats[mat], parents[grp], faces3d=f3)
    lb = {}
    for mat, grp, z, u0, v0, u1, v1, x0, y0, x1, y1 in spec["labels"]:
        q, uv = lb.setdefault((mat, grp), ([], []))
        q.append((z, x0, y0, x1, y1))
        uv.append((u0, v0, u1, v1))
    for (mat, grp), (q, uv) in lb.items():
        mesh_object(f"{mat}.{grp}.labels", q, mats[mat], parents[grp], uv)

    sh = spec.get("shadow")
    if sh:
        m = image_material("shadow", sh["path"], sh["color"], sh["alpha"])
        w, h = sh["w"] / 2, sh["h"] / 2
        ob = mesh_object("shadow", [(0.0, -w, -h, w, h)], m, follow, [(0, 0, 1, 1)])
        ob.location = (sh["x"], sh["y"], sh["z"])

    sk = spec.get("sakura")
    if sk and os.path.exists(sk["path"]):
        sm = image_material("sakura", sk["path"])
        spinning("sakura", sm, follow, sk["x"], sk["y"], sk.get("z", 0.03), sk["size"], 0.0, 1 / sk["turn_sec"], n, fps)
    # footage blocks (shad-style): opaque, sharp, in the window's plane
    for i, mv in enumerate(spec.get("movies", [])):
        mm = movie_material(f"movie{i}", mv["path"], mv["frames"], mv.get("offset", 0))
        x0, y0, x1, y1 = mv["rect"]
        u0, v0, u1, v1 = mv.get("uv", (0, 0, 1, 1))
        ob = mesh_object(f"movie{i}", [(mv["z"], x0, y0, x1, y1)], mm, parents[mv.get("group", "follow")],
                         [(u0, v0, u1, v1)])
        if mv.get("show") is not None:
            show_between(ob, mv["show"], n)
    for i, im in enumerate(spec.get("images", [])):
        m = image_material(f"image{i}", im["path"])
        x0, y0, x1, y1 = im["rect"]
        mesh_object(f"image{i}", [(im["z"], x0, y0, x1, y1)], m, parents[im.get("group", "follow")], [(0, 0, 1, 1)])
    pp = spec.get("petal_paths") or []
    if pp and spec.get("petals"):
        seq = spec.get("petal_seq")
        pms = [sequence_material(f"petal{i}", p, seq) if seq else image_material(f"petal{i}", p)
               for i, p in enumerate(pp)]
        for i, pt in enumerate(spec["petals"]):
            petal(f"petal{i}", pms[pt["tex"] % len(pms)], pt, n, fps)

    # camera
    cd = bpy.data.cameras.new("cam")
    cd.sensor_fit = "AUTO"
    cd.sensor_width = 36.0
    cd.clip_start = 0.02
    cd.clip_end = 200.0
    cd.dof.use_dof = True
    cam = bpy.data.objects.new("cam", cd)
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.rotation_mode = "QUATERNION"
    c = cam_spec
    for ax in range(3):
        animate(cam, "location", ax, [v[ax] for v in c["loc"]])
    for ax in range(4):
        animate(cam, "rotation_quaternion", ax, [v[ax] for v in c["rot"]])
    animate(cd, "lens", None, c["lens"])
    animate(cd.dof, "focus_distance", None, c["focus"], id_=cd, path="dof.focus_distance")
    animate(cd.dof, "aperture_fstop", None, c["fstop"], id_=cd, path="dof.aperture_fstop")

    sc.frame_start, sc.frame_end = 1, n
    out = spec["out"]
    frames = spec.get("frames")
    if frames is None:
        sc.render.filepath = os.path.join(out, "f_#####")
        bpy.ops.render.render(animation=True)
    else:
        for f in frames:
            sc.frame_set(f + 1)
            sc.render.filepath = os.path.join(out, f"f_{f + 1:05d}.png")
            bpy.ops.render.render(write_still=True)
            log("frame", f + 1)
    log("done")


main()
