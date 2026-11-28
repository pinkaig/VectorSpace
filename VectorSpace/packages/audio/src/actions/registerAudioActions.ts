/**
 * @file        registerAudioActions.ts
 * @brief       Registers playAudio/stopAudio/pauseAudio/resumeAudio/setChannelVolume executors.
 *
 * @responsibility
 * The bridge between the WHEN->DO action vocabulary (packages/interaction)
 * and AudioSystem. Every executor that starts a voice registers a disposer
 * with context.effects.add, so resetRuntime()'s effects.disposeAll() stops
 * all audio, per the existing EffectRegistry contract. Unknown or invalid
 * params are ignored with a console warning, never thrown, matching the
 * registry's "unregistered kind is a no-op" policy for malformed params.
 *
 * @documentation
 * Larger system guide: https://github.com/gsherman01/Project5_Team17_DoReMi-yaki/wiki/Audio-System,
 * https://github.com/gsherman01/Project5_Team17_DoReMi-yaki/wiki/When-Do-Dispatch-Engine
 * Links point at the project wiki; migration is still in progress.
 */
import type { ActionRegistry } from '@vectorspace/interaction'
import type { ChannelId } from '@vectorspace/project'
import type { AudioSystem, VoiceSelector } from '../AudioSystem'

const isChannelId = (value: unknown): value is ChannelId => typeof value === 'string' && value.length > 0

// the voices stop/pause/resume act on, read from an action's params; null when it names none
const selectorFrom = (params: Record<string, unknown>): VoiceSelector | null => {
  const selector: VoiceSelector = {
    ...(typeof params.voiceId === 'string' ? { voiceId: params.voiceId } : {}),
    ...(typeof params.assetId === 'string' ? { assetId: params.assetId } : {}),
    ...(isChannelId(params.channel) ? { channel: params.channel } : {}),
    ...(typeof params.tag === 'string' && params.tag ? { tag: params.tag } : {}),
  }
  return Object.keys(selector).length > 0 ? selector : null
}

export interface RegisterAudioActionsOptions {
  /** Clock for retrigger cooldowns, in milliseconds. Injectable so tests need no real waiting. */
  now?: () => number
}

export const registerAudioActions = (registry: ActionRegistry, audio: AudioSystem, options: RegisterAudioActionsOptions = {}): void => {
  const now = options.now ?? (() => Date.now())
  // When each asset last started through playAudio, for the optional `cooldownMs` param. Kept per
  // registration, so it outlives a scene restart but not the AudioSystem it belongs to.
  const lastPlayedAt = new Map<string, number>()

  registry.register('playAudio', (action, ctx) => {
    const params = action.params ?? {}
    const assetId = params.assetId
    if (typeof assetId !== 'string' || !assetId) {
      console.warn('[audio] playAudio requires a string assetId', action)
      return ctx.state
    }
    // A repeat inside the cooldown is dropped, so mashing a trigger can't stack the same clip into a roar.
    if (typeof params.cooldownMs === 'number' && params.cooldownMs > 0) {
      const at = now()
      const last = lastPlayedAt.get(assetId)
      if (last !== undefined && at - last < params.cooldownMs) return ctx.state
      lastPlayedAt.set(assetId, at)
    }
    const voice = audio.play({
      assetId,
      channel: isChannelId(params.channel) ? params.channel : undefined,
      volume: typeof params.volume === 'number' ? params.volume : undefined,
      loop: typeof params.loop === 'boolean' ? params.loop : undefined,
      rate: typeof params.rate === 'number' ? params.rate : undefined,
      startAt: typeof params.startAt === 'number' ? params.startAt : undefined,
      fadeIn: typeof params.fadeIn === 'number' ? params.fadeIn : undefined,
      tag: typeof params.tag === 'string' && params.tag ? params.tag : undefined, // so a later stopAudio can name just this voice
    })
    ctx.effects.add(() => audio.stop({ voiceId: voice.id }))
    return ctx.state
  })

  registry.register('stopAudio', (action, ctx) => {
    const params = action.params ?? {}
    const selector = selectorFrom(params)
    if (!selector) {
      console.warn('[audio] stopAudio requires one of voiceId, assetId, channel, tag', action)
      return ctx.state
    }
    audio.stop(
      selector,
      { fadeOutSeconds: typeof params.fadeOut === 'number' ? params.fadeOut : undefined },
    )
    return ctx.state
  })

  registry.register('pauseAudio', (action, ctx) => {
    const selector = selectorFrom(action.params ?? {})
    if (selector) audio.pause(selector) // an empty selector matches nothing anyway
    return ctx.state
  })

  registry.register('resumeAudio', (action, ctx) => {
    const selector = selectorFrom(action.params ?? {})
    if (selector) audio.resume(selector)
    return ctx.state
  })

  registry.register('setChannelVolume', (action, ctx) => {
    const params = action.params ?? {}
    if (!isChannelId(params.channel) || typeof params.volume !== 'number') {
      console.warn('[audio] setChannelVolume requires channel and volume', action)
      return ctx.state
    }
    audio.setChannelVolume(params.channel, params.volume)
    return ctx.state
  })

  registry.register('setMasterVolume', (action, ctx) => {
    const params = action.params ?? {}
    if (typeof params.volume !== 'number') {
      console.warn('[audio] setMasterVolume requires a numeric volume', action)
      return ctx.state
    }
    audio.setMaster(params.volume)
    return ctx.state
  })
}
