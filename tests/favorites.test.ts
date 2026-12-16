import assert from 'node:assert/strict';
import test from 'node:test';
import { filterFavorites, sortFavorites } from '../src/utils/favorites.ts';

const favorites = [
  { id: 'a', title: 'Brano 11', artist: 'Zeta', album: 'Alba', starred: '2026-02-03T11:00:00+02:00' },
  { id: 'b', title: 'Brano 2', artist: 'Ária', album: 'Notte', genre: 'Jazz', starred: '2026-02-03T10:00:00Z' },
  { id: 'c', title: 'Vecchio', starred: 'yes' },
];

test('ordina per data del cuore, con fusi orari e date mancanti, senza cambiare la libreria', () => {
  assert.deepEqual(sortFavorites(favorites, 'recent').map((song) => song.id), ['b', 'a', 'c']);
  assert.deepEqual(sortFavorites(favorites, 'oldest').map((song) => song.id), ['a', 'b', 'c']);
  assert.deepEqual(favorites.map((song) => song.id), ['a', 'b', 'c']);
});

test('filtra parole su più campi mantenendo il criterio selezionato', () => {
  assert.deepEqual(filterFavorites(favorites, 'jazz NOTTE aria 2'), [favorites[1]]);
  assert.deepEqual(sortFavorites(favorites, 'album').map((song) => song.id), ['a', 'b', 'c']);
  for (const order of ['artist', 'title'] as const) {
    const sorted = sortFavorites(favorites, order);
    assert.deepEqual(filterFavorites(sorted, 'brano').map((song) => song.id), ['b', 'a']);
  }
});

test('ricerca titoli e artisti in alfabeti diversi senza scartare la query', () => {
  const track = { id: 'jp', title: '夜の歌', artist: '東京' };
  const songs = [...favorites, track];
  assert.deepEqual(filterFavorites(songs, '夜の歌'), [track]);
  assert.deepEqual(filterFavorites(songs, '東京'), [track]);
  assert.deepEqual(filterFavorites(songs, 'Москва'), []);
});

test('riconosce varianti dell’apostrofo nel nome artista', () => {
  const song = { id: 'd', title: 'Lady', artist: 'D’Angelo' };
  assert.deepEqual(filterFavorites([song], 'DʼAngelo'), [song]);
});
