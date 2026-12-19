"""Blender (headless): Rocketbox FBX + *_color.tga -> raw GLB (full-size textures, no animation).
   blender -b -P rb_avatar.py -- OUT_DIR AVATAR_DIR [AVATAR_DIR ...]      (each AVATAR_DIR holds NAME.fbx and the *_color.tga files)
   scripts/art/rb_post.mjs then re-encodes textures to WebP, quantises and meshopt-compresses."""
import bpy, sys, os, glob, json
args = sys.argv[sys.argv.index("--") + 1:]
out_dir, dirs = args[0], args[1:]
os.makedirs(out_dir, exist_ok=True)
for d in dirs:
    name = os.path.basename(d.rstrip("/"))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=f"{d}/{name}.fbx")
    for o in list(bpy.data.objects):
        if o.type == "EMPTY": bpy.data.objects.remove(o)
    tgas = glob.glob(f"{d}/*.tga")
    def find(mat):   # the colour texture whose name tokens cover the material name tokens (Rocketbox naming is irregular: _color_blue, _opacity_color, equpiment, A_head)
        want = set(mat.lower().replace("equpiment", "equipment").replace("_a_", "_").split("_")) - {"a"}
        best = None
        for t in tgas:
            tok = set(os.path.basename(t)[:-4].lower().split("_")) - {"a"}
            if "normal" in tok or "specular" in tok or not want <= tok: continue
            if best is None or len(tok) < len(best[0]): best = (tok, t)
        return best[1] if best else None
    for m in bpy.data.materials:
        key = m.name.split(".")[0]; col = find(key)
        if not col: print("NO TEXTURE", name, m.name); continue
        im = bpy.data.images.load(col)
        alpha = "opacity" in os.path.basename(col)
        m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
        o = nt.nodes.new("ShaderNodeOutputMaterial"); b = nt.nodes.new("ShaderNodeBsdfPrincipled"); nt.links.new(b.outputs[0], o.inputs[0])
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = im; im.colorspace_settings.name = "sRGB"
        nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
        b.inputs["Roughness"].default_value = 0.55 if "head" in key.lower() else 0.78 if "body" in key.lower() else 0.65
        b.inputs["Specular IOR Level"].default_value = 0.25
        if alpha:
            nt.links.new(t.outputs["Alpha"], b.inputs["Alpha"]); m.blend_method = "CLIP"; m.alpha_threshold = 0.5; m.use_backface_culling = False
            m.name = key + "_opacity"
        else: m.use_backface_culling = True
    bpy.ops.export_scene.gltf(filepath=f"{out_dir}/{name}.glb", export_format="GLB", export_animations=False, export_image_format="AUTO", export_yup=True, export_materials="EXPORT", export_skins=True)
    print("EXPORTED", name)
