import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { createCollision, RADIUS } from './collision'

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial())
  mesh.position.set(x, y, z)
  return mesh
}

// a floor, and a 3 m wall along x = 2 (its face toward the room at x = 1.9)
const setup = () => {
  const environmentGroup = new THREE.Group()
  environmentGroup.add(box(20, 0.05, 20, 0, -0.025, 0), box(0.2, 3, 20, 2, 1.5, 0))
  const objectsGroup = new THREE.Group()
  environmentGroup.updateMatrixWorld(true)
  return { environmentGroup, objectsGroup, collision: createCollision({ environmentGroup, objectsGroup }) }
}

describe('collision', () => {
  it('leaves the visitor alone in the open (the floor never blocks)', () => {
    const { collision } = setup()
    const eye = new THREE.Vector3(0, 1.6, 0)
    expect(collision.resolve(eye, 0)).toBe(false)
    expect(eye.toArray()).toEqual([0, 1.6, 0])
  })

  it('pushes the visitor back out of a wall they walked into', () => {
    const { collision } = setup()
    const eye = new THREE.Vector3(1.8, 1.6, 0)
    expect(collision.resolve(eye, 0)).toBe(true)
    expect(eye.x).toBeCloseTo(1.9 - RADIUS, 3)
    expect(eye.y).toBe(1.6)
  })

  it('slides along a wall: only the way into it is stopped', () => {
    const { collision } = setup()
    const eye = new THREE.Vector3(1.75, 1.6, 3)
    collision.resolve(eye, 0)
    expect(eye.z).toBeCloseTo(3, 5)
    expect(eye.x).toBeCloseTo(1.9 - RADIUS, 3)
  })

  it('stops the visitor at a thing, wherever it was moved, turned or stretched to', () => {
    const { objectsGroup, collision } = setup()
    const bench = box(1, 0.5, 1, 0, 0.25, 0)
    bench.scale.set(2, 1, 1) // 2 m long, 0.5 m tall: taller than the step
    bench.position.set(-4, 0.25, 0)
    objectsGroup.add(bench)
    objectsGroup.updateMatrixWorld(true)
    const eye = new THREE.Vector3(-4, 1.6, 0.6)
    collision.resolve(eye, 0)
    expect(eye.z).toBeCloseTo(0.5 + RADIUS, 3)
  })

  it('walks over low things and through hidden ones', () => {
    const { objectsGroup, collision } = setup()
    const rug = box(2, 0.02, 2, -4, 0.01, 4)
    const hidden = box(1, 2, 1, 4, 1, 4)
    hidden.visible = false
    objectsGroup.add(rug, hidden)
    objectsGroup.updateMatrixWorld(true)
    expect(collision.resolve(new THREE.Vector3(-4, 1.6, 4), 0)).toBe(false)
    expect(collision.resolve(new THREE.Vector3(4, 1.6, 4), 0)).toBe(false)
  })
})
