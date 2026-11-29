/**
 * @file        useRoomMusic.ts
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @brief       Plays the room's background music in Play (picked in music tab under room management, saved as
 *              SceneData.music). It loops while the visitor is in the room. Walking into a room
 *              with the same track keeps it playing without a restart; a different track fades the
 *              old one out and the new one in; a room with no music fades to silence. The visitor's
 *              volume and mute (AudioControls) go on top of the room's Quiet / Normal / Loud.
 *
 *              Kept apart from the AudioSystem the reactions use: a run restart or a door stops
 *              every reaction sound, and the music should carry on through both.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import { useEffect, useRef } from 'react'
import { MUSIC_LEVEL, musicUrl } from '../content/roomMusic'
import type { RoomMusic } from '../project/model'

/** How long the old track takes to fade out (and the new one in) when the music changes, in seconds. */
const FADE_SECONDS = 0.8
/** How long a change of loudness takes (the volume slider, a video starting, Look closer), in seconds. */
const LEVEL_FADE_SECONDS = 0.3

type Track = { url: string; audio: HTMLAudioElement; fade: number }

/** Moves an element's volume to `to` over `seconds`, then calls `done`; returns the timer to cancel. */
const fadeTo = (audio: HTMLAudioElement, to: number, done?: () => void, seconds = FADE_SECONDS): number => {
  const from = audio.volume
  const start = performance.now()
  const timer = window.setInterval(() => {
    const t = Math.min(1, (performance.now() - start) / (seconds * 1000))
    audio.volume = from + (to - from) * t
    if (t >= 1) {
      window.clearInterval(timer)
      done?.()
    }
  }, 30)
  return timer
}

/**
 * `duck` (0-1) turns the music down on top of everything else, for something the visitor is
 * attending to: 0 while a card's video plays, a little while Look closer is open, 1 otherwise.
 */
export function useRoomMusic(music: RoomMusic | undefined, visitorVolume: number, muted: boolean, duck = 1) {
  const playingRef = useRef<Track | null>(null)
  const url = musicUrl(music?.track ?? null)
  // the loudness: the room's Volume times the visitor's own volume, turned down by `duck`
  const level = music ? MUSIC_LEVEL[music.volume] * (muted ? 0 : visitorVolume) * duck : 0
  // kept for a fade-in that starts later (once the file has loaded)
  const levelRef = useRef(level)

  // the track: start it, keep it, or swap it (fading) when the room's track changes
  useEffect(() => {
    const playing = playingRef.current
    if (playing?.url === url) return
    if (playing) {
      // fade the old track out, then let it go
      window.clearInterval(playing.fade)
      const old = playing.audio
      fadeTo(old, 0, () => { old.pause(); old.src = '' })
      playingRef.current = null
    }
    if (!url) return
    const audio = new Audio(url)
    audio.loop = true
    audio.volume = 0
    const track: Track = { url, audio, fade: 0 }
    playingRef.current = track
    // Play is entered by a click, so this is usually allowed; if the browser still blocks it,
    // the visitor's next click or key starts it
    const start = () => audio.play().then(() => { track.fade = fadeTo(audio, levelRef.current) })
    const retry = () => { if (playingRef.current === track) void start().catch(() => {}) }
    start().catch(() => {
      window.addEventListener('pointerdown', retry, { once: true })
      window.addEventListener('keydown', retry, { once: true })
    })
    return () => {
      window.removeEventListener('pointerdown', retry)
      window.removeEventListener('keydown', retry)
    }
  }, [url])

  // a change of loudness (the room's, the visitor's, or ducking) fades over a moment
  useEffect(() => {
    levelRef.current = level
    const playing = playingRef.current
    if (!playing || playing.audio.paused) return
    window.clearInterval(playing.fade)
    playing.fade = fadeTo(playing.audio, level, undefined, LEVEL_FADE_SECONDS)
  }, [level])

  // leaving Play stops it
  useEffect(() => () => {
    const playing = playingRef.current
    if (!playing) return
    window.clearInterval(playing.fade)
    playing.audio.pause()
    playing.audio.src = ''
    playingRef.current = null
  }, [])
}
