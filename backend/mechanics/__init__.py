"""RealSim's physics engine: deterministic mechanics, independent of rendering and teaching.

Conventions used everywhere in this package:
- SI units: m, kg, s, N, N·m, rad (degrees only at the edges, named *_deg).
- World frame: x to the right, y up, z towards the viewer (right-handed).
  Planar problems live in the xy plane.
- Vectors are numpy arrays of shape (3,).
- Quaternions are numpy arrays [w, x, y, z].
"""
