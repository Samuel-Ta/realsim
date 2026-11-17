#!/usr/bin/env bash
# Rebuild RealSim's 3D lab hardware: model in Blender (headless), then compress for the web.
#   BLENDER=/path/to/blender bash assets/blender/build.sh [part ...]
set -euo pipefail
cd "$(dirname "$0")/../.."
BLENDER="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
"$BLENDER" -b -P assets/blender/build_parts.py -- "$@"
mkdir -p frontend/public/models
for f in assets/build/raw/*.glb; do
  npx -y @gltf-transform/cli@4.5.1 optimize "$f" "frontend/public/models/$(basename "$f")" --compress meshopt --simplify false --texture-compress false
done
