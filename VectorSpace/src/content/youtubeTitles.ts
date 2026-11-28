/**
 * @file        youtubeTitles.ts
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @brief       Names YouTube links in the media library after their videos. A pasted link is
 *              first called "YouTube video <id>" (localMediaLibrary.ts); this asks YouTube's public
 *              oEmbed address for the video's title and renames the entry with it. Only the video
 *              id is sent (the card's player sends the same when it plays), with no cookies. A link
 *              someone renamed by hand keeps its name; one YouTube won't name keeps the id.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import { useEffect } from 'react'
import { renameLocalMedia, youtubeLabel, type LocalMediaEntry } from './localMediaLibrary'

// the longest name kept (a few titles are very long)
const MAX_TITLE = 100

// each video's title, asked once per visit (null: YouTube didn't say, or couldn't be reached)
const titles = new Map<string, Promise<string | null>>()

/** A YouTube video's title, by its 11-character id; null if YouTube doesn't give one. */
export const youtubeTitle = (providerId: string): Promise<string | null> => {
  let title = titles.get(providerId)
  if (!title) {
    const watch = `https://www.youtube.com/watch?v=${providerId}`
    title = fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(watch)}&format=json`, { credentials: 'omit' })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { title?: unknown } | null) => (typeof body?.title === 'string' && body.title.trim() ? body.title.trim().slice(0, MAX_TITLE) : null))
      .catch(() => null)
    titles.set(providerId, title)
  }
  return title
}

/** Renames the library's YouTube links that still have the "YouTube video <id>" name. */
export const useYouTubeTitles = (entries: readonly LocalMediaEntry[]) => {
  useEffect(() => {
    for (const entry of entries) {
      if (entry.source !== 'youtube' || !entry.providerId || entry.label !== youtubeLabel(entry.providerId)) continue
      const { id, providerId } = entry
      void youtubeTitle(providerId).then((title) => { if (title) renameLocalMedia(id, title) })
    }
  }, [entries])
}
