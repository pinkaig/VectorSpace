import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { createWallContact } from './wallContact'

// a small thing's box (world space), `size` metres across, standing on the floor at (x, z)
const thing = (x: number, z: number, size = 0.1, height = 0.08) =>
  new THREE.Box3(new THREE.Vector3(x - size / 2, 0.05, z - size / 2), new THREE.Vector3(x + size / 2, height + 0.05, z + size / 2))

const roomWith = (...meshes: THREE.Mesh[]) => {
  const room = new THREE.Group()
  // a floor, as every room has (things stand on it, so it must not count)
  room.add(new THREE.Mesh(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial()))
  meshes.forEach((mesh) => room.add(mesh))
  room.updateMatrixWorld(true)
  return createWallContact(room)
}

// a solid block (a pillar or a thick wall), its middle at (x, z)
const block = (x: number, z: number, width: number, depth: number, height = 3) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), new THREE.MeshBasicMaterial())
  mesh.position.set(x, height / 2, z)
  return mesh
}

describe('wallContact', () => {
  it('finds a small thing sitting wholly inside a pillar, touching none of its surfaces', () => {
    const hits = roomWith(block(0, 0, 0.6, 0.6))
    expect(hits(thing(0, 0))).toBe(true)
    expect(hits(thing(0.15, -0.1))).toBe(true)
  })

  it('finds a thing cutting through a wall', () => {
    const hits = roomWith(block(0, 0, 0.2, 6))
    expect(hits(thing(0, 0, 1))).toBe(true)
  })

  it('lets things stand in the open, beside a pillar, and against a wall', () => {
    const hits = roomWith(block(0, 0, 0.6, 0.6), block(5, 0, 0.2, 10))
    expect(hits(thing(2, 2))).toBe(false)
    expect(hits(thing(0.5, 0))).toBe(false) // just beside the pillar
    expect(hits(thing(4.8, 0, 0.18))).toBe(false) // up against the wall's face
  })

  it('a thin one-sided wall seen from behind is not "inside"', () => {
    // a single plane facing +z, at z = 0; the thing is behind it (z < 0), clear of it
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshBasicMaterial())
    plane.position.set(0, 1.5, 0)
    const hits = roomWith(plane)
    expect(hits(thing(0, -0.5))).toBe(false)
  })

  it('a pillar in a scaled room model (exported in cm) still counts', () => {
    const pillar = block(0, 0, 60, 60, 300)
    const model = new THREE.Group()
    model.scale.setScalar(0.01)
    model.add(pillar)
    pillar.position.set(0, 150, 0)
    const room = new THREE.Group()
    room.add(model)
    room.updateMatrixWorld(true)
    const hits = createWallContact(room)
    expect(hits(thing(0, 0))).toBe(true)
    expect(hits(thing(2, 2))).toBe(false)
  })
})
