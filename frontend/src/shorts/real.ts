// Photographic textures for the scenes (the oak desk, the planets), served by the backend from backend/cache/real/.
// Each loads once; until it arrives, or if it can't be had, the scene keeps its painted texture.

import { useEffect, useState } from 'react'
import * as THREE from 'three'

const loaded = new Map<string, Promise<THREE.Texture | null>>()

export function loadReal(path: string, color = true): Promise<THREE.Texture | null> {
  let p = loaded.get(path)
  if (!p) {
    p = new THREE.TextureLoader()
      .loadAsync(`/api/real/${path}`)
      .then((t) => {
        if (color) t.colorSpace = THREE.SRGBColorSpace
        t.anisotropy = 8
        return t
      })
      .catch(() => null)
    loaded.set(path, p)
  }
  return p
}

export function useReal(path: string, color = true): THREE.Texture | null {
  const [t, setT] = useState<THREE.Texture | null>(null)
  useEffect(() => {
    let live = true
    void loadReal(path, color).then((x) => live && setT(x))
    return () => {
      live = false
    }
  }, [path, color])
  return t
}
