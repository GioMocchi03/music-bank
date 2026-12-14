import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import {
  APP_VERSION, clearGithubReleaseToken, compareVersions, fetchLatestPrivateRelease,
  type GithubRelease,
} from './githubUpdates';

const NOTICE_KEY = 'music-bank.update-notice.v1';
const CHECK_INTERVAL_MS = 30 * 60_000;
const FOREGROUND_CHECK_INTERVAL_MS = 5 * 60_000;
const otaEnabled = (Platform.OS === 'android' || Platform.OS === 'ios') && Updates.isEnabled;

type SeenUpdates = { release?: string; ota?: string };

export function useAppUpdates() {
  const [seen, setSeen] = useState<SeenUpdates | null>(null);
  const [release, setRelease] = useState<GithubRelease | null>(null);
  const [githubStatus, setGithubStatus] = useState('');
  const [otaStatus, setOtaStatus] = useState('');
  const [githubChecking, setGithubChecking] = useState(false);
  const [otaApplying, setOtaApplying] = useState(false);
  const githubCheck = useRef<Promise<void> | null>(null);
  const otaCheck = useRef<ReturnType<typeof Updates.checkForUpdateAsync> | null>(null);
  const applying = useRef(false);
  const { isUpdateAvailable, isUpdatePending, availableUpdate, downloadedUpdate } = Updates.useUpdates();

  const checkGithub = useCallback(() => {
    if (!githubCheck.current) {
      setGithubChecking(true);
      setGithubStatus('Controllo dell’ultima release pubblica…');
      githubCheck.current = fetchLatestPrivateRelease().then((latest) => {
        const comparison = compareVersions(latest.version, APP_VERSION);
        setRelease(comparison > 0 ? latest : null);
        setGithubStatus(comparison > 0
          ? `Aggiornamento ${latest.version} disponibile.`
          : comparison === 0
            ? 'Music Bank è aggiornato.'
            : `La versione installata è più recente della release ${latest.version}.`);
      }).catch((error) => {
        setGithubStatus(error instanceof Error ? error.message : String(error));
      }).finally(() => {
        githubCheck.current = null;
        setGithubChecking(false);
      });
    }
    return githubCheck.current;
  }, []);

  const checkOta = useCallback(() => {
    if (!otaCheck.current) {
      otaCheck.current = Updates.checkForUpdateAsync().finally(() => { otaCheck.current = null; });
    }
    return otaCheck.current;
  }, []);

  useEffect(() => {
    let active = true;
    let lastCheck = -Infinity;
    void AsyncStorage.getItem(NOTICE_KEY).then((value) => value ? JSON.parse(value) as SeenUpdates : {}).catch(() => ({})).then((stored) => {
      if (active) setSeen(stored ?? {});
    });
    void clearGithubReleaseToken().catch(() => {});

    const check = (state: typeof AppState.currentState) => {
      if (state !== 'active' || Date.now() - lastCheck < FOREGROUND_CHECK_INTERVAL_MS) return;
      lastCheck = Date.now();
      void checkGithub();
      if (otaEnabled && !applying.current) void checkOta().catch(() => {});
    };
    check(AppState.currentState);
    const subscription = AppState.addEventListener('change', check);
    const interval = setInterval(() => check(AppState.currentState), CHECK_INTERVAL_MS);
    return () => {
      active = false;
      subscription.remove();
      clearInterval(interval);
    };
  }, [checkGithub, checkOta]);

  const applyOta = useCallback(async () => {
    if (!otaEnabled || applying.current) return;
    applying.current = true;
    setOtaApplying(true);
    try {
      if (!isUpdatePending) {
        setOtaStatus('Controllo aggiornamento dell’app…');
        const result = await checkOta();
        if (!result.isAvailable && !result.isRollBackToEmbedded) {
          setOtaStatus('L’app è già aggiornata.');
          return;
        }
        setOtaStatus('Scaricamento aggiornamento…');
        const downloaded = await Updates.fetchUpdateAsync();
        if (!downloaded.isNew && !downloaded.isRollBackToEmbedded) {
          setOtaStatus('Aggiornamento OTA non più disponibile.');
          return;
        }
      }
      setOtaStatus('Aggiornamento scaricato. Riavvio dell’app…');
      await Updates.reloadAsync();
    } catch (error) {
      setOtaStatus(error instanceof Error ? error.message : 'Aggiornamento non riuscito.');
    } finally {
      applying.current = false;
      setOtaApplying(false);
    }
  }, [checkOta, isUpdatePending]);

  const otaUpdate = isUpdatePending ? downloadedUpdate : isUpdateAvailable ? availableUpdate : undefined;
  const otaId = otaEnabled && otaUpdate ? otaUpdate.updateId || `rollback:${otaUpdate.createdAt.getTime()}` : null;
  const noticeRelease = seen && release && seen.release !== release.version ? release : null;
  const noticeOta = !!(seen && otaId && seen.ota !== otaId);

  function dismissNotice() {
    const next = { ...seen, release: release?.version ?? seen?.release, ota: otaId ?? seen?.ota };
    setSeen(next);
    void AsyncStorage.setItem(NOTICE_KEY, JSON.stringify(next)).catch(() => {});
  }

  return {
    release, githubChecking, githubStatus, checkGithub,
    otaEnabled, otaAvailable: isUpdateAvailable, otaPending: isUpdatePending, otaApplying, otaStatus, applyOta,
    noticeRelease, noticeOta, dismissNotice,
  };
}
