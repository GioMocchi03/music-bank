import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import * as React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import { equalizerLevelAfterDrag } from '../src/player/equalizer.ts';
import { isQueueSwipe, queueDropIndex } from '../src/player/gestures.ts';
import { filterFavorites, sortFavorites } from '../src/utils/favorites.ts';
import { emptyLibraryIndex } from '../src/utils/libraryIndex.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const require = createRequire(import.meta.url);

// Execute the actual app component bodies against React, with only native views mocked.
function components(onAdd: (song: unknown) => void = () => {}) {
  const source = ts.createSourceFile('App.tsx', readFileSync(new URL('../App.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = new Set(['TrackList', 'QueueModal', 'QueueRow', 'SwipeRightAction', 'EqualizerModal', 'EqualizerBand', 'MoreActionsModal', 'ManagePlaylistModal', 'LibraryScreen', 'FavoriteTracks']);
  const bodies = source.statements.filter((node) => ts.isFunctionDeclaration(node) && names.has(node.name?.text ?? '')).map((node) => node.getText(source)).join('\n');
  assert.equal(source.statements.filter((node) => ts.isFunctionDeclaration(node) && names.has(node.name?.text ?? '')).length, names.size);
  const exports = {} as Record<'TrackList' | 'QueueModal' | 'EqualizerModal' | 'MoreActionsModal' | 'ManagePlaylistModal' | 'LibraryScreen', React.ComponentType<any>>;
  const calls: Array<{ session: number; enabled: boolean; levels: number[] }> = [];
  const sessions: number[] = [];
  const compiled = ts.transpileModule(bodies + '\nexport { TrackList, QueueModal, EqualizerModal, MoreActionsModal, ManagePlaylistModal, LibraryScreen };', {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(compiled, {
    ...React, exports, require, setTimeout,
    View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView', SafeAreaView: 'SafeAreaView',
    TextInput: 'TextInput', SectionTitle: () => null, PlaylistEmptyRow: () => null,
    EmptyState: 'EmptyState', CollectionPager: 'CollectionPager', IconButton: 'IconButton',
    filterFavorites, sortFavorites,
    LoadingState: ({ text }: { text: string }) => React.createElement('Text', null, text),
    partitionPlaylists: () => { throw new Error('La hub non deve suddividere le playlist'); },
    MaterialCommunityIcons: 'Icon', Artwork: () => null, DownloadIndicator: () => null,
    PanResponder: { create: (handlers: unknown) => ({ panHandlers: handlers }) },
    Platform: { OS: 'android' },
    styles: new Proxy({}, { get: () => ({}) }), lime: '#D6FF4B', formatTime: String,
    QueueActionsContext: React.createContext({ onAdd }),
    OfflineContext: React.createContext({ tracks: new Map(), jobs: {}, sourceKey: 'test' }),
    downloadKey: () => 'test', songBelongsToSource: () => true, downloadJobLabel: () => '',
    EQUALIZER_STORAGE_KEY: 'eq',
    AsyncStorage: { getItem: async () => JSON.stringify({ enabled: true, levels: [100, 200] }), setItem: async () => {} },
    GioConnectionStore: {
      getEqualizerInfo: (session: number) => { sessions.push(session); return { frequencies: [60, 230], minLevel: -1500, maxLevel: 1500 }; },
      configureEqualizer: (session: number, enabled: boolean, levels: number[]) => { calls.push({ session, enabled, levels: [...levels] }); return true; },
    },
    equalizerLevelAfterDrag, isQueueSwipe, queueDropIndex,
  });
  return { ...exports, calls, sessions };
}
const song = { id: 'a', title: 'Track A', artist: 'Artist' };
async function render(component: React.ComponentType<any>, props: Record<string, unknown>) {
  let view!: ReactTestRenderer;
  await act(async () => { view = create(React.createElement(component, props)); });
  return view;
}

test('three-dot actions retain append, play next and equalizer callbacks', async () => {
  const c = components(); let next = 0; let append = 0; let eq = 0;
  const view = await render(c.MoreActionsModal, { visible: true, song, onPlayNext: () => next++, onAppendQueue: () => append++, onEqualizer: () => eq++ });
  for (const label of ['Riproduci subito dopo', 'Aggiungi alla coda', 'Equalizzatore · DSP']) {
    const text = view.root.findAll((node) => String(node.type) === 'Text' && node.children.includes(label))[0];
    assert.ok(text, label);
    await act(async () => { text.parent!.props.onPress(); });
  }
  assert.deepEqual([next, append, eq], [1, 1, 1]);
  await act(async () => view.unmount());
});

test('riaprire la Libreria riusa gli indici senza scansionare brani, album o playlist', async () => {
  const c = components();
  const noScan = new Proxy([], {
    get(target, key, receiver) {
      if (key !== 'length') throw new Error(`Scansione durante il render: ${String(key)}`);
      return Reflect.get(target, key, receiver);
    },
  });
  const index = emptyLibraryIndex();
  index.years = [2024];
  const props = { mode: 'hub', index, favoriteSongs: [song], indexReady: true, albums: noScan, songs: noScan,
    playlists: noScan, artists: [], genres: [], radios: [], offlineTracks: [],
    username: 'demo', personalPlaylistIds: new Set(), connected: true, onMode() {} };
  for (let visit = 0; visit < 3; visit++) {
    const view = await render(c.LibraryScreen, props);
    assert.ok(view.root.findAll((node) => String(node.type) === 'Text' && node.children.includes('Preferiti')).length);
    await act(async () => view.unmount());
  }
  const favorites = { ...props, mode: 'favorites', indexReady: false };
  const pending = await render(c.LibraryScreen, { ...favorites, favoriteSongs: null });
  assert.ok(pending.root.findAll((node) => String(node.type) === 'Text' && node.children.includes('Preparazione preferiti…')).length);
  await act(async () => pending.update(React.createElement(c.LibraryScreen, favorites)));
  const pager = pending.root.find((node) => String(node.type) === 'CollectionPager');
  assert.deepEqual(pager.props.items, [song]);
  await act(async () => pending.update(React.createElement(c.LibraryScreen, { ...favorites, favoriteSongs: [] })));
  assert.equal(pending.root.find((node) => String(node.type) === 'EmptyState').props.title, 'Nessun preferito');
  await act(async () => pending.unmount());
});

test('track swipe appends without starting playback and survives polling renders', async () => {
  let added = 0; let played = 0;
  const c = components(() => added++);
  const props = { songs: [song], onPlay: () => played++ };
  const view = await render(c.TrackList, props);
  const release = view.root.findAll((node) => String(node.type) === 'View' && node.props.onPanResponderRelease)[0].props.onPanResponderRelease;
  await act(async () => view.update(React.createElement(c.TrackList, { ...props })));
  assert.equal(view.root.findAll((node) => String(node.type) === 'View' && node.props.onPanResponderRelease)[0].props.onPanResponderRelease, release);
  const host = view.root.findAll((node) => String(node.type) === 'View' && node.props.onPanResponderRelease)[0];
  await act(async () => { host.props.onPanResponderMove(null, { dx: 90, dy: 3 }); host.props.onPanResponderRelease(null, { dx: 90, dy: 3 }); });
  const row = view.root.findAll((node) => String(node.type) === 'Pressable' && !node.props.accessibilityLabel)[0];
  await act(async () => row.props.onPress());
  assert.deepEqual([added, played], [1, 0]);
  await act(async () => view.unmount());
});

test('queue exposes clear, drag reorder and swipe remove without playing a row', async () => {
  const c = components(); let cleared = 0; let played = 0; const moves: number[][] = []; const removed: number[] = [];
  const view = await render(c.QueueModal, { visible: true, queue: [song, { ...song, id: 'b', title: 'Track B' }], currentIndex: -1, shuffle: false,
    onClear: () => cleared++, onPick: () => played++, onReorder: (from: number, to: number) => moves.push([from, to]), onRemove: (index: number) => removed.push(index) });
  const clear = view.root.findAll((node) => String(node.type) === 'Text' && node.children.includes('Svuota'))[0];
  await act(async () => clear.parent!.props.onPress());
  const handle = view.root.findAll((node) => String(node.type) === 'View' && node.props.accessibilityLabel === 'Trascina Track A')[0];
  await act(async () => handle.props.onPanResponderGrant());
  await act(async () => handle.props.onPanResponderMove(null, { dy: 58 }));
  await act(async () => handle.props.onPanResponderRelease());
  const swipe = view.root.findAll((node) => String(node.type) === 'View' && node.props.onPanResponderRelease && !node.props.accessibilityLabel)[0];
  await act(async () => swipe.props.onPanResponderRelease(null, { dx: 90, dy: 0 }));
  assert.equal(cleared, 1); assert.equal(played, 0); assert.deepEqual(moves, [[0, 1]]); assert.deepEqual(removed, [0]);
  await act(async () => view.unmount());
});

test('queue hides played tracks, keeps the current one on top and maps rows to queue indexes', async () => {
  const c = components(); const picked: number[] = []; const moves: number[][] = []; const removed: number[] = [];
  const queue = [song, { ...song, id: 'b', title: 'Track B' }, { ...song, id: 'c', title: 'Track C' }, { ...song, id: 'd', title: 'Track D' }];
  const props = { visible: true, queue, currentIndex: 1, shuffle: false, onClear() {}, onPick: (index: number) => picked.push(index),
    onReorder: (from: number, to: number) => moves.push([from, to]), onRemove: (index: number) => removed.push(index) };
  const view = await render(c.QueueModal, props);
  const handles = () => view.root.findAll((node) => String(node.type) === 'View' && String(node.props.accessibilityLabel ?? '').startsWith('Trascina ')).map((node) => node.props.accessibilityLabel);
  assert.deepEqual(handles(), ['Trascina Track B', 'Trascina Track C', 'Trascina Track D']);
  assert.ok(view.root.findAll((node) => String(node.type) === 'Text' && node.children.join('') === '3 brani').length);
  const drag = async (title: string, dy: number) => {
    const handle = view.root.findAll((node) => String(node.type) === 'View' && node.props.accessibilityLabel === `Trascina ${title}`)[0];
    await act(async () => handle.props.onPanResponderGrant());
    await act(async () => handle.props.onPanResponderMove(null, { dy }));
    await act(async () => handle.props.onPanResponderRelease());
  };
  await drag('Track D', -116);
  await drag('Track B', 58);
  await drag('Track D', -58);
  const rows = view.root.findAll((node) => String(node.type) === 'Pressable' && node.props.onPress && !node.props.accessibilityRole);
  await act(async () => rows[2].props.onPress());
  const swipes = view.root.findAll((node) => String(node.type) === 'View' && node.props.onPanResponderRelease && !node.props.accessibilityLabel);
  await act(async () => swipes[1].props.onPanResponderRelease(null, { dx: 90, dy: 0 }));
  assert.deepEqual(moves, [[3, 2], [3, 2]]); assert.deepEqual(picked, [3]); assert.deepEqual(removed, [2]);
  await act(async () => view.update(React.createElement(c.QueueModal, { ...props, shuffle: true })));
  assert.deepEqual(handles(), ['Trascina Track A', 'Trascina Track B', 'Trascina Track C', 'Trascina Track D']);
  await act(async () => view.unmount());
});

test('equalizer restores settings and applies band drags to the supplied Media3 session', async () => {
  const c = components();
  const view = await render(c.EqualizerModal, { visible: true, sessionId: 77, onClose() {} });
  assert.deepEqual(c.sessions, [77]);
  assert.ok(c.calls.length > 0);
  assert.equal(c.calls.at(-1)!.session, 77);
  assert.equal(c.calls.at(-1)!.enabled, true);
  assert.deepEqual(c.calls.at(-1)!.levels, [100, 200]);
  const bands = view.root.findAll((node) => String(node.type) === 'View' && node.props.onPanResponderMove);
  const initialBandMove = bands[0].props.onPanResponderMove;
  await act(async () => bands[0].props.onPanResponderGrant());
  await act(async () => bands[0].props.onPanResponderMove(null, { dy: -50 }));
  assert.ok(c.calls.at(-1)!.levels[0] > 100);
  const movedBand = view.root.findAll((node) => String(node.type) === 'View' && node.props.onPanResponderMove)[0];
  assert.equal(movedBand.props.onPanResponderMove, initialBandMove);
  await act(async () => movedBand.props.onPanResponderMove(null, { dy: -80 }));
  assert.ok(c.calls.at(-1)!.levels[0] > 1000);
  await act(async () => view.update(React.createElement(c.EqualizerModal, { visible: false, sessionId: 88, onClose() {} })));
  assert.equal(c.calls.at(-1)!.session, 88);
  await act(async () => view.unmount());
});


test('playlist management track rows also support swipe-to-queue without saving playlist edits', async () => {
  let added = 0; let saved = 0;
  const c = components(() => added++);
  const view = await render(c.ManagePlaylistModal, { visible: true, playlist: { id: 'p', name: 'Playlist', entry: [song] }, onClose() {}, onSave: async () => { saved++; }, onDelete: async () => {} });
  const swipe = view.root.findAll((node) => String(node.type) === 'View' && node.props.onPanResponderRelease)[0];
  await act(async () => swipe.props.onPanResponderRelease(null, { dx: 100, dy: 0 }));
  assert.equal(added, 1); assert.equal(saved, 0);
  await act(async () => view.unmount());
});

test('i preferiti filtrati mantengono ordinamento e indice di riproduzione dopo il cambio pagina', async () => {
  const c = components();
  const favorites = Array.from({ length: 105 }, (_, i) => ({
    id: String(i), title: `Traccia ${i}`, artist: i === 0 ? 'Altro' : 'Città',
    starred: new Date(2025, 0, i + 1).toISOString(),
  }));
  let played: string | undefined;
  const view = await render(c.LibraryScreen, {
    mode: 'favorites', index: emptyLibraryIndex(), indexReady: false, favoriteSongs: favorites,
    songs: favorites, albums: [], artists: [], genres: [], playlists: [], radios: [], offlineTracks: [],
    onSong: (items: typeof favorites, index: number) => { played = items[index].id; },
  });
  const pager = () => view.root.find((node) => String(node.type) === 'CollectionPager');
  assert.equal(pager().props.items[0].id, '104');
  const input = view.root.findByProps({ accessibilityLabel: 'Filtra preferiti' });
  await act(async () => input.props.onChangeText('citta'));
  const title = view.root.find((node) => String(node.type) === 'Text' && node.children.includes('Titolo'));
  await act(async () => title.parent!.props.onPress());
  const results = pager().props.items;
  assert.equal(results.length, 104);
  assert.equal(results[0].id, '1');
  pager().props.renderPage(results.slice(100), 100).props.onPlay(2);
  assert.equal(played, '103');
  await act(async () => input.props.onChangeText('inesistente'));
  assert.equal(view.root.find((node) => String(node.type) === 'EmptyState').props.title, 'Nessun preferito trovato');
  await act(async () => view.root.findByProps({ label: 'Cancella filtro' }).props.onPress());
  assert.equal(pager().props.items.length, 105);
  await act(async () => view.unmount());
});

test('due cuori con risposte in ordine inverso restano nella libreria e nella cache', async () => {
  const source = ts.createSourceFile('App.tsx', readFileSync(new URL('../App.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const app = source.statements.find((node): node is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(node) && node.name?.text === 'MusicBankApp')!;
  const toggle = app.body!.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'toggleFavorite')!;
  const songs = [song, { ...song, id: 'b' }];
  const latestSongsRef = { current: songs };
  const responses = new Map<string, () => void>();
  let saved: typeof songs = [];
  const context = {
    clientRef: { current: { setStarred: (id: string) => new Promise<void>((resolve) => responses.set(id, resolve)) } },
    songs, latestSongsRef, bootstrapReady: true, activeSourceKey: 'demo',
    lastFullSyncAtRef: { current: 1 }, disconnectingRef: { current: false }, syncInFlightRef: { current: false },
    songBelongsToSource: () => true, setQueue() {}, updateAndroidAutoFavorite: async () => {},
    setSongs: (next: typeof songs) => { latestSongsRef.current = next; },
    saveLibrary: async (snapshot: { songs: typeof songs }) => { saved = snapshot.songs; },
    albums: [], artists: [], genres: [], playlists: [], radios: [],
    setMessage: (message: string) => assert.fail(message),
  };
  const toggleFavorite = vm.runInNewContext(ts.transpileModule(toggle.getText(source) + '\ntoggleFavorite', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, context);
  const first = toggleFavorite(songs[0]);
  const second = toggleFavorite(songs[1]);
  responses.get('b')!();
  await second;
  responses.get('a')!();
  await first;
  assert.equal(saved, latestSongsRef.current);
  assert.ok(saved.every((item) => 'starred' in item && item.starred));
});
