import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { MUSIC_TRACKS, musicUrl } from './roomMusic'

const publicDir = fileURLToPath(new URL('../../public', import.meta.url))

describe('room music tracks', () => {
  it.each(MUSIC_TRACKS.map((track) => track.id))('%s has its file in public/audio/music', (id) => {
    expect(existsSync(publicDir + musicUrl(id))).toBe(true)
  })

  it('has no file for "no music" or a track id it does not know', () => {
    expect(musicUrl(null)).toBeNull()
    expect(musicUrl('museum-hum')).toBeNull()
  })
})
