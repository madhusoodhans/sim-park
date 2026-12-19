"""Blender (headless): Rocketbox animation FBX -> GLB (one action each, baked, scale tracks dropped later).
   blender -b -P rb_anim.py -- OUT_DIR FBX [FBX ...]"""
import bpy, sys, os
args = sys.argv[sys.argv.index("--") + 1:]
out_dir, files = args[0], args[1:]
os.makedirs(out_dir, exist_ok=True)
for f in files:
    name = os.path.basename(f)[:-4]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=f)
    for o in list(bpy.data.objects):
        if o.type == "EMPTY": bpy.data.objects.remove(o)
    arm = [o for o in bpy.data.objects if o.type == "ARMATURE"][0]
    arm.animation_data.action.name = name
    bpy.ops.export_scene.gltf(filepath=f"{out_dir}/{name}.glb", export_format="GLB", export_animations=True, export_animation_mode="ACTIVE_ACTIONS", export_force_sampling=True, export_frame_step=1, export_optimize_animation_size=True)
    print("EXPORTED", name, arm.animation_data.action.frame_range[:], bpy.context.scene.render.fps)
