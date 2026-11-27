/**
 * @file        videoPlayback.ts
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @brief       Which info card videos are playing right now, and a way to pause them all. Each
 *              video player in a card (MediaView: an uploaded video or a YouTube embed) signs in
 *              here while it is on screen. Play uses it to quieten the room's music while a video
 *              plays (useRoomMusic), to pause the videos when Look closer opens (InspectView), and
 *              to give them the visitor's volume and mute (the slider and Sound on/off in Play).
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

const pausers = new Map<symbol, () => void>()
// each video's way of taking the visitor's volume (0-1) and mute
type SetVolume = (level: number, muted: boolean) => void
const volumeSetters = new Map<symbol, SetVolume>()
// the visitor's volume and mute; full volume outside Play (the editor's card preview)
let volume = { level: 1, muted: false }
const playing = new Set<symbol>()
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((listener) => listener())

/**
 * How long a video counts as still playing after it stops (ms). Dragging along a video's timeline,
 * or skipping forward or back, pauses it for a moment and buffers; without this the room's music
 * would come back in between.
 */
const STOP_GRACE_MS = 1500

/**
 * Signs a video player in. `pause` stops it; `setVolume` gives it the visitor's volume and mute
 * (now, and whenever they change); tell `playing` whenever it starts or stops; call `release` when
 * it leaves the screen (a closed card).
 */
export const signInVideo = (pause: () => void, setVolume?: SetVolume) => {
  const id = Symbol('video')
  pausers.set(id, pause)
  if (setVolume) {
    volumeSetters.set(id, setVolume)
    setVolume(volume.level, volume.muted)
  }
  let stopping: number | undefined
  return {
    playing: (on: boolean) => {
      window.clearTimeout(stopping)
      if (on) {
        if (playing.has(id)) return
        playing.add(id)
        changed()
        return
      }
      // a stop only counts once it has lasted a moment (a skip or a drag along the timeline doesn't)
      stopping = window.setTimeout(() => { if (playing.delete(id)) changed() }, STOP_GRACE_MS)
    },
    release: () => {
      window.clearTimeout(stopping)
      pausers.delete(id)
      volumeSetters.delete(id)
      if (playing.delete(id)) changed()
    },
  }
}

/** The visitor's volume (0-1) and mute, for every card video (Play's slider and Sound on/off). */
export const setVideoVolume = (level: number, muted: boolean) => {
  volume = { level, muted }
  volumeSetters.forEach((set) => set(level, muted))
}
/** The volume and mute card videos are given now. */
export const videoVolume = () => volume

/** Pauses every card video that is on screen. */
export const pauseAllVideos = () => pausers.forEach((pause) => pause())

/** For useSyncExternalStore: whether any card video is playing. */
export const subscribeVideoPlaying = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const isVideoPlaying = () => playing.size > 0
