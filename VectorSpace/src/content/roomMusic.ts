/**
 * @file        roomMusic.ts
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @brief       The background music a room can have: the tracks on offer in "Your rooms" > Music
 *              (real files in public/audio/music, sources in "names of soundly audio.txt"), and
 *              how loud each Volume choice plays. A room's pick is saved on it (SceneData.music);
 *              the editor previews it (EditorPage) and Play plays it (runtime/useRoomMusic.ts).
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import type { RoomMusic } from '../project/model'

export type MusicMood = 'Calm' | 'Mysterious' | 'Lively' | 'Spooky'
export const MUSIC_MOODS: readonly MusicMood[] = ['Calm', 'Mysterious', 'Lively', 'Spooky']

// the sound packs the tracks are grouped in, named in the Music tab's footer
export type MusicPack = 'Museum music' | 'Atmospheres'

// id: what a room saves (keep it when renaming a track); file: its name in public/audio/music
export const MUSIC_TRACKS: { id: string; file: string; name: string; mood: MusicMood; length: string; pack: MusicPack }[] = [
  { id: 'zen-garden', file: 'music-zen-garden.ogg', name: 'Zen garden', mood: 'Calm', length: '1:04', pack: 'Museum music' },
  { id: 'happy-piano', file: 'music-happy-piano.ogg', name: 'Happy piano', mood: 'Calm', length: '1:20', pack: 'Museum music' },
  { id: 'medieval-strings', file: 'music-medieval-strings.ogg', name: 'Medieval strings', mood: 'Calm', length: '1:08', pack: 'Museum music' },
  { id: 'desert-flute', file: 'music-desert-flute.ogg', name: 'Desert flute', mood: 'Mysterious', length: '0:58', pack: 'Museum music' },
  { id: 'mystery-tune', file: 'music-mystery-tune.ogg', name: 'Mystery tune', mood: 'Mysterious', length: '0:44', pack: 'Museum music' },
  { id: 'jazz-lounge', file: 'music-jazz-lounge.ogg', name: 'Jazz lounge', mood: 'Lively', length: '0:30', pack: 'Museum music' },
  { id: 'spooky-forest', file: 'music-spooky-forest.ogg', name: 'Spooky forest', mood: 'Spooky', length: '0:48', pack: 'Atmospheres' },
  { id: 'deep-cave', file: 'music-deep-cave.ogg', name: 'Deep cave', mood: 'Spooky', length: '2:00', pack: 'Atmospheres' },
  { id: 'lonely-space', file: 'music-lonely-space.ogg', name: 'Lonely space', mood: 'Spooky', length: '2:00', pack: 'Atmospheres' },
]
export const MUSIC_PACKS = [...new Set(MUSIC_TRACKS.map((track) => track.pack))]

export const MUSIC_VOLUMES = ['Quiet', 'Normal', 'Loud'] as const
/** How loud each Volume choice plays (0-1), in the preview and in Play; the visitor's own volume goes on top. */
export const MUSIC_LEVEL: Record<RoomMusic['volume'], number> = { Quiet: 0.15, Normal: 0.4, Loud: 0.7 }

/** A room with no music saved: silent, at Quiet if a track is picked later. */
export const NO_MUSIC: RoomMusic = { track: null, volume: 'Quiet' }

/** The file a track plays from; null for no music or a track id this list does not know. */
export const musicUrl = (trackId: string | null): string | null => {
  const track = MUSIC_TRACKS.find((item) => item.id === trackId)
  return track ? `/audio/music/${track.file}` : null
}

/** Two rooms play the same music: same track and same volume. */
export const sameMusic = (a: RoomMusic, b: RoomMusic): boolean => a.track === b.track && a.volume === b.volume
