"""Run with Blender --background --factory-startup --disable-autoexec --python-exit-code 1.
No plugin data, network, installation or external command is used.
"""
import argparse
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector


def material(label, rgb):
    m = bpy.data.materials.new(label)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = m.diffuse_color
    bsdf.inputs["Roughness"].default_value = 0.57
    return m


def build_study():
    ink = material("Midnight", (.028, .076, .15))
    lagoon = material("Lagoon", (.045, .39, .45))
    sea = material("Sea glass", (.26, .65, .62))
    linen = material("Linen", (.95, .84, .63))
    maple = material("Maple", (.64, .33, .15))
    honey = material("Apricot", (1, .47, .12))
    blush = material("Coral", (.89, .22, .20))
    blue = material("Dusk", (.21, .38, .59))

    def finish(name, m, radius):
        obj = bpy.context.object
        obj.name = name
        obj.data.materials.append(m)
        if radius:
            bevel = obj.modifiers.new("Soft edges", "BEVEL")
            bevel.width, bevel.segments = radius, 4
            obj.modifiers.new("Surface normals", "WEIGHTED_NORMAL")
        return obj

    def box(name, xyz, size, m, bevel=.015):
        bpy.ops.mesh.primitive_cube_add(size=1, location=xyz)
        bpy.context.object.dimensions = size
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        return finish(name, m, min(bevel, min(size)*.45))

    def disk(name, xyz, r, h, m, top=None):
        bpy.ops.mesh.primitive_cone_add(vertices=64, radius1=r, radius2=r if top is None else top,
                                        depth=h, location=xyz)
        return finish(name, m, min(.012, h/4))

    def ball(name, xyz, radius, m):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=radius, location=xyz)
        bpy.ops.object.shade_smooth()
        return finish(name, m, 0)

    box("Base", (0, 0, -.115), (3.8, 2.75, .20), ink, .09)
    box("Floor", (0, 0, -.015), (3.73, 2.68, .03), maple)
    box("Back panel", (0, 1.28, 1.13), (3.73, .11, 2.30), sea, .05)
    box("Left panel", (-1.805, 0, 1.13), (.11, 2.57, 2.30), lagoon, .05)
    disk("Rug border", (.76, -.30, .008), .81, .016, linen)
    disk("Reading rug", (.76, -.30, .018), .754, .012, blue)
    bpy.ops.object.empty_add(type="CIRCLE", radius=.32, location=(.76, -.30, .025))
    bpy.context.object.name = "PetOrigin"
    for x in (-1.42, -.12):
        for y in (.23, .94):
            disk("Desk leg", (x, y, .35), .048, .70, ink)
    box("Writing desk", (-.77, .58, .746), (1.62, .91, .092), maple, .045)
    box("Desk mat", (-.69, .52, .798), (.86, .55, .012), lagoon)
    for x in (-.87, -.52):
        box("Sketchbook", (x, .5, .821), (.34, .44, .033), linen)
    for i in range(4):
        box("Blue line", (-.87, .61-i*.056, .839), (.22, .008, .003), blue)
    box("Pencil", (-.315, .52, .812), (.018, .33, .018), honey).rotation_euler.z = -.14
    disk("Lamp foot", (-1.33, .73, .82), .145, .055, ink)
    disk("Lamp stem", (-1.33, .73, 1.064), .018, .45, honey)
    disk("Lamp shade", (-1.33, .73, 1.32), .193, .212, honey, .115)
    ball("Warm bulb", (-1.33, .73, 1.21), .064, linen)
    for i, color in enumerate([blush, linen, sea]):
        box("Stacked books", (-1.31, .27, .837+i*.09), (.30, .27, .082), color).rotation_euler.z = .09*i
    disk("Stool", (-.70, -.29, .424), .29, .11, ink)
    disk("Seat", (-.70, -.29, .51), .286, .09, honey)
    for i in range(3):
        a = i*math.tau/3
        disk("Stool leg", (-.70+.18*math.cos(a), -.29+.18*math.sin(a), .195), .034, .39, maple)
    box("Window", (.84, 1.19, 1.56), (1.46, .08, 1.04), blue)
    for x in (.10, .84, 1.58):
        box("Window frame", (x, 1.121, 1.56), (.055, .08, 1.11), linen)
    for z in (1.02, 1.56, 2.10):
        box("Window frame", (.84, 1.12, z), (1.55, .08, .056), linen)
    box("Windowsill", (.84, 1.05, .976), (1.65, .29, .072), maple)
    ball("Sun", (1.27, 1.126, 1.83), .127, honey).scale.y = .15
    for i in range(5):
        ball("Cloud", (.32+.078*i, 1.107, 1.76+.048*math.sin(i)), .09, linen).scale.y = .2
    disk("Pot", (1.39, 1.015, 1.11), .092, .19, blush, .136)
    for i in range(6):
        a = i*math.tau/6
        leaf = ball("Leaf", (1.39+.10*math.cos(a), 1+.067*math.sin(a), 1.271), .075, lagoon)
        leaf.scale = (.65, .83, 2)
        leaf.rotation_euler = (.7*math.sin(a), -.7*math.cos(a), 0)
    box("Shelf", (-.82, 1.064, 1.69), (1.28, .315, .064), maple)
    for i, color in enumerate((blush, linen, lagoon, blue, honey, ink)):
        h = .26 + .036*(i % 3)
        box("Book", (-1.32+i*.109, 1.04, 1.725+h/2), (.10, .21, h), color)
    disk("Vase", (-.46, 1.052, 1.827), .135, .21, linen, .065)
    ball("Flower", (-.46, 1.052, 1.991), .093, blush)
    for name, loc, power, color, size in [
        ("Key", (2, -3, 5), 450, (1, .86, .74), 4),
        ("Sky", (-2, -2, 3), 180, (.66, .83, 1), 3),
        ("Lamp", (-1.33, .73, 1.17), 8, (1, .61, .28), .24)]:
        bpy.ops.object.light_add(type="AREA", location=loc)
        light = bpy.context.object
        light.name = name
        light.data.energy, light.data.color, light.data.size = power, color, size
        if name != "Lamp":
            light.rotation_euler = (Vector((0, 0, .5))-light.location).to_track_quat("-Z", "Y").to_euler()
    bpy.ops.object.camera_add(location=(4.1, -7, 4.6))
    cam = bpy.context.object
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 5.35
    cam.rotation_euler = (Vector((0, 0, .99))-cam.location).to_track_quat("-Z", "Y").to_euler()
    scene = bpy.context.scene
    scene.camera = cam
    scene.render.film_transparent = True
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 192
    scene.cycles.use_denoising = False
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 920, 820, 100
    scene.world = bpy.data.worlds.new("Sky")
    scene.world.color = (.26, .33, .45)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--glb", type=Path)
    parser.add_argument("--render", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    if not bpy.app.background:
        raise RuntimeError("Use a fresh background Blender process")
    args.out.mkdir(parents=True, exist_ok=False)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if args.glb:
        if args.glb.suffix.lower() != ".glb" or not args.glb.is_file():
            raise ValueError("Expected a local GLB")
        result = bpy.ops.import_scene.gltf(filepath=str(args.glb.resolve()))
        if "FINISHED" not in result:
            raise RuntimeError("glTF import did not complete")
    else:
        build_study()
    scene = bpy.context.scene
    bpy.context.view_layer.update()
    meshes = [o for o in scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError("No mesh found")
    corners = [obj.matrix_world @ Vector(p) for obj in meshes for p in obj.bound_box]
    report = {
        "blender": bpy.app.version_string, "source": args.glb.name if args.glb else "Astra Study",
        "meshes": len(meshes), "vertices": sum(len(o.data.vertices) for o in meshes),
        "bounds": [[min(v[i] for v in corners), max(v[i] for v in corners)] for i in range(3)],
        "armatures": {o.name: len(o.data.bones) for o in scene.objects if o.type == "ARMATURE"},
        "actions": [{"name": a.name, "range": list(a.frame_range)} for a in bpy.data.actions],
        "missing_images": [im.name for im in bpy.data.images if im.source == "FILE" and not im.has_data],
    }
    name = "Imported" if args.glb else "Astra-Study"
    path = args.out / (name + ".blend")
    if "FINISHED" not in bpy.ops.wm.save_as_mainfile(filepath=str(path.resolve())):
        raise RuntimeError("Save failed")
    if args.render:
        if not scene.camera:
            raise ValueError("An imported asset needs its own camera for background rendering")
        scene.render.filepath = str((args.out / (name + ".png")).resolve())
        bpy.ops.render.render(write_still=True)
    (args.out / "inspection.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
