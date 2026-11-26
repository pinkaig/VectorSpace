import { describe, expect, it, vi } from 'vitest'
import { createActionRegistry, createEffectRegistry, createRuntimeState } from '../../packages/interaction/src/index'
import { ALL_HOTSPOTS, createHotspotSwitches, registerHotspotActions } from './hotspotSwitches'

describe('hotspot switches', () => {
  it('hides a hotspot until the same reason shows it again', () => {
    const switches = createHotspotSwitches()
    switches.hide('rex', 'tutorial')
    expect(switches.isHidden('rex')).toBe(true)
    expect(switches.isHidden('map')).toBe(false)
    switches.show('rex', 'tutorial')
    expect(switches.isHidden('rex')).toBe(false)
  })

  it('keeps a hotspot hidden while another reason still hides it', () => {
    const switches = createHotspotSwitches()
    switches.hide('rex', 'try-it')
    switches.hide('rex', 'tutorial')
    switches.show('rex', 'tutorial')
    expect(switches.isHidden('rex')).toBe(true)
    expect(switches.reasonsFor('rex')).toEqual(['try-it'])
  })

  it('hides every hotspot with ALL_HOTSPOTS, and showing one thing does not undo it', () => {
    const switches = createHotspotSwitches()
    switches.hide(ALL_HOTSPOTS, 'cutscene')
    expect(switches.isHidden('rex')).toBe(true)
    switches.show('rex', 'cutscene')
    expect(switches.isHidden('rex')).toBe(true)
    switches.show(ALL_HOTSPOTS, 'cutscene')
    expect(switches.isHidden('rex')).toBe(false)
  })

  it('clears one reason everywhere and leaves the others', () => {
    const switches = createHotspotSwitches()
    switches.hide('rex', 'rule')
    switches.hide(ALL_HOTSPOTS, 'rule')
    switches.hide('map', 'try-it')
    switches.clearReason('rule')
    expect(switches.isHidden('rex')).toBe(false)
    expect(switches.reasonsFor('map')).toEqual(['try-it'])
  })

  it('tells listeners about real changes only', () => {
    const switches = createHotspotSwitches()
    const listener = vi.fn()
    const stop = switches.subscribe(listener)
    switches.hide('rex', 'rule')
    switches.hide('rex', 'rule') // already hidden for this reason
    switches.show('map', 'rule') // nothing to take back
    expect(listener).toHaveBeenCalledTimes(1)
    stop()
    switches.show('rex', 'rule')
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('hotspot rule actions', () => {
  const setUp = () => {
    const switches = createHotspotSwitches()
    const registry = createActionRegistry()
    registerHotspotActions(registry, switches)
    const ctx = { state: createRuntimeState('scene'), effects: createEffectRegistry() }
    return { switches, registry, ctx }
  }

  it("hideHotspot and showHotspot switch a thing's hotspot", async () => {
    const { switches, registry, ctx } = setUp()
    await registry.execute({ kind: 'hideHotspot', params: { objectId: 'rex' } }, ctx)
    expect(switches.reasonsFor('rex')).toEqual(['rule'])
    await registry.execute({ kind: 'showHotspot', params: { objectId: 'rex' } }, ctx)
    expect(switches.isHidden('rex')).toBe(false)
  })

  it("a rule's hide is taken back when the run resets, and never touches other reasons", async () => {
    const { switches, registry, ctx } = setUp()
    switches.hide('rex', 'try-it')
    await registry.execute({ kind: 'hideHotspot', params: { objectId: ALL_HOTSPOTS } }, ctx)
    expect(switches.isHidden('map')).toBe(true)
    ctx.effects.disposeAll()
    expect(switches.isHidden('map')).toBe(false)
    expect(switches.reasonsFor('rex')).toEqual(['try-it'])
  })

  it('does nothing without an objectId', async () => {
    const { switches, registry, ctx } = setUp()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await registry.execute({ kind: 'hideHotspot' }, ctx)
    expect(switches.isHidden('rex')).toBe(false)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})
