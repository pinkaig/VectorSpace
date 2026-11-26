import { describe, expect, it } from 'vitest'
import { defaultProject, makeScene, type ProjectData, type SceneObject, type TourStopSetting } from '../project/model'
import { isExhibitAsset } from '../content/assets'
import { tourSettings, tourStopsFor } from './tourStops'

const thing = (id: string, name: string, assetId: string, extra: Partial<SceneObject> = {}): SceneObject => ({
  id, name, assetId, assetKind: 'model', visible: true, enabled: true,
  transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
  ...extra,
} as SceneObject)

// three exhibits (the skull has a rule), a bench and a sign (not exhibits), and a hidden mammoth
const museum = (tour?: TourStopSetting[]): ProjectData => ({
  ...defaultProject(),
  activeSceneId: 'lab',
  scenes: [{
    ...makeScene('lab', 'Fossil lab'),
    objects: [
      thing('skull', 'T-rex skull', 'bundled-model-trex-skull'),
      thing('bench', 'Bench', 'bundled-model-bench'),
      thing('trilo', 'Trilobite', 'bundled-model-trilobite'),
      thing('sign', 'Sign', 'bundled-model-sign'),
      thing('egg', 'Dino egg', 'user-model-egg'),
      thing('mammoth', 'Mammoth', 'bundled-model-mammoth', { visible: false }),
    ],
    ...(tour ? { tour } : {}),
  }],
  rules: [{ id: 'r1', objectId: 'skull', triggers: ['click'], actions: [] }],
})
const names = (project: ProjectData) => tourStopsFor(project, project.scenes[0]).map((stop) => `${stop.object.name}:${stop.on ? 'on' : 'off'}`)

describe('tour stops', () => {
  it('lists only the exhibits in the room, in room order, all on', () => {
    expect(names(museum())).toEqual(['T-rex skull:on', 'Trilobite:on', 'Dino egg:on'])
  })

  it('knows which things have something to explore', () => {
    const project = museum()
    expect(tourStopsFor(project, project.scenes[0]).map((stop) => stop.explore)).toEqual([true, false, false])
  })

  it('has no stops in a room with no exhibits', () => {
    const project = museum()
    project.scenes[0].objects = project.scenes[0].objects.filter((object) => ['bench', 'sign'].includes(object.id))
    expect(names(project)).toEqual([])
  })

  it('keeps the saved order and on/off, adds new exhibits after, and drops deleted or non-exhibit ones', () => {
    const project = museum([{ objectId: 'egg', on: true }, { objectId: 'gone', on: true }, { objectId: 'bench', on: true }, { objectId: 'skull', on: false }])
    expect(names(project)).toEqual(['Dino egg:on', 'T-rex skull:off', 'Trilobite:on'])
    expect(tourSettings(tourStopsFor(project, project.scenes[0]))).toEqual([
      { objectId: 'egg', on: true }, { objectId: 'skull', on: false }, { objectId: 'trilo', on: true },
    ])
  })
})

describe('exhibit assets', () => {
  it('counts Exhibits-tab models, cloud pack models and imported models, not signs or benches', () => {
    expect(isExhibitAsset('bundled-model-triceratops')).toBe(true)
    expect(isExhibitAsset('pack:fossils:raptor')).toBe(true)
    expect(isExhibitAsset('user-model-abc')).toBe(true)
    expect(isExhibitAsset('bundled-model-bench')).toBe(false)
    expect(isExhibitAsset('bundled-model-sign')).toBe(false)
  })
})
