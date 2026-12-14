import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import * as React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import { compareVersions } from '../src/utils/version.ts';
import type { useAppUpdates } from '../src/updates/useAppUpdates.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Updates = ReturnType<typeof useAppUpdates>;
const hookSource = readFileSync(new URL('../src/updates/useAppUpdates.ts', import.meta.url), 'utf8');
const appSource = ts.createSourceFile(
  'App.tsx', readFileSync(new URL('../App.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX,
);
const noticeSource = appSource.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'UpdateNotice');
assert.ok(noticeSource);
const compiled = ts.transpileModule(hookSource + '\nexport ' + noticeSource.getText(appSource), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function setup(platform: 'android' | 'web') {
  const calls: string[] = [];
  const require = createRequire(import.meta.url);
  let stored: string | null = null;
  let release = { version: '1.3.22', name: 'Test', url: 'https://github.com/GioMocchi03/music-bank/releases/tag/v1.3.22' };
  let otaId: string | null = null;
  let nativeUpdate = {};
  let latest!: Updates;
  let app!: ReactTestRenderer;
  const exports = {} as {
    useAppUpdates: () => Updates;
    UpdateNotice: React.ComponentType<{ updates: Updates; onOpenSettings: () => void }>;
  };
  const mocks = {
    'react-native': {
      Platform: { OS: platform },
      AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
    },
    '@react-native-async-storage/async-storage': {
      getItem: async () => stored,
      setItem: async (_: string, value: string) => { stored = value; },
    },
    'expo-updates': {
      isEnabled: true,
      useUpdates: () => nativeUpdate,
      checkForUpdateAsync: async () => {
        calls.push('check OTA');
        nativeUpdate = { isUpdateAvailable: !!otaId, availableUpdate: otaId && { updateId: otaId } };
        return { isAvailable: !!otaId };
      },
      fetchUpdateAsync: async () => { calls.push('download OTA'); return { isNew: true }; },
      reloadAsync: async () => { calls.push('reload'); },
    },
    './githubUpdates': {
      APP_VERSION: '1.3.22',
      compareVersions,
      clearGithubReleaseToken: async () => {},
      fetchLatestPrivateRelease: async () => release,
    },
  };
  vm.runInNewContext(compiled, {
    ...React, exports, setInterval, clearInterval,
    require: (id: keyof typeof mocks) => mocks[id] ?? require(id),
    Modal: 'Modal', View: 'View', Pressable: 'Pressable', SafeAreaView: 'SafeAreaView', Text: 'Text',
    MaterialCommunityIcons: 'Icon', styles: {}, lime: '#D6FF4B',
    openGithubRelease: async (url: string) => { calls.push(url); },
  });
  function Harness() {
    latest = exports.useAppUpdates();
    return React.createElement(exports.UpdateNotice, { updates: latest, onOpenSettings: () => calls.push('open settings') });
  }
  return {
    calls,
    updateRelease(version: string) { release = { ...release, version, url: `https://github.com/GioMocchi03/music-bank/releases/tag/v${version}` }; },
    updateOta(id: string) { otaId = id; },
    get updates() { return latest; },
    mount: () => act(async () => { app = create(React.createElement(Harness)); }),
    unmount: () => act(async () => app.unmount()),
    press(label: string) {
      const button = app.root.findAll((node) => String(node.type) === 'Text' && node.children.join('') === label)[0];
      assert.ok(button, label);
      return act(async () => { button.parent!.props.onPress(); });
    },
  };
}

test('la release GitHub appare solo se più recente e apre la pagina della versione', async () => {
  const app = setup('web');
  await app.mount();
  try {
    assert.equal(app.updates.noticeRelease?.version ?? null, null);
    app.updateRelease('1.3.23');
    await act(async () => app.updates.checkGithub());
    assert.equal(app.updates.noticeRelease?.version, '1.3.23');
    await app.press('Scarica la versione 1.3.23 da GitHub');
    assert.deepEqual(app.calls, ['https://github.com/GioMocchi03/music-bank/releases/tag/v1.3.23']);
    assert.equal(app.updates.noticeRelease?.version ?? null, null);
  } finally {
    await app.unmount();
  }
  await app.mount();
  try {
    assert.equal(app.updates.noticeRelease?.version ?? null, null);
    app.updateRelease('1.3.24');
    await act(async () => app.updates.checkGithub());
    assert.equal(app.updates.noticeRelease?.version, '1.3.24');
  } finally {
    await app.unmount();
  }
});

test('su Android il pop-up OTA apre le impostazioni e attende il comando di aggiornamento', async () => {
  const app = setup('android');
  app.updateOta('ota-1');
  await app.mount();
  try {
    assert.ok(app.updates.noticeOta);
    assert.deepEqual(app.calls, ['check OTA']);
    await app.press('Apri Impostazioni per l’aggiornamento OTA');
    assert.deepEqual(app.calls, ['check OTA', 'open settings']);
    assert.equal(app.updates.noticeOta, false);
    await act(async () => app.updates.applyOta());
    assert.deepEqual(app.calls, ['check OTA', 'open settings', 'check OTA', 'download OTA', 'reload']);
  } finally {
    await app.unmount();
  }
});
