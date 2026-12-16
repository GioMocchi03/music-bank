import type { Song } from '../subsonic/NavidromeClient';
import { normalizeSearchText } from './search.ts';

export type FavoriteOrder = 'recent' | 'oldest' | 'title' | 'artist' | 'album';

export function sortFavorites(songs: readonly Song[], order: FavoriteOrder): Song[] {
  if (order === 'recent' || order === 'oldest') {
    const direction = order === 'recent' ? -1 : 1;
    return songs.map((song) => ({ song, time: Date.parse(song.starred ?? '') }))
      .sort((a, b) => {
        // Older catalogs can contain a flag without a usable date. Keep those rows last.
        if (Number.isNaN(a.time)) return Number.isNaN(b.time) ? 0 : 1;
        if (Number.isNaN(b.time)) return -1;
        return direction * (a.time - b.time);
      })
      .map(({ song }) => song);
  }
  const collator = new Intl.Collator('it', { sensitivity: 'base', numeric: true });
  return [...songs].sort((a, b) => {
    const left = a[order]?.trim();
    const right = b[order]?.trim();
    if (!left || !right) return Number(!left) - Number(!right) || collator.compare(a.title, b.title);
    return collator.compare(left, right) || collator.compare(a.title, b.title);
  });
}

export function filterFavorites(songs: Song[], query: string): Song[] {
  const words = normalizeSearchText(query).split(' ').filter(Boolean);
  if (!words.length) return songs;
  return songs.filter((song) => {
    const text = normalizeSearchText([song.title, song.artist, song.album, song.genre].join(' '));
    return words.every((word) => text.includes(word));
  });
}
