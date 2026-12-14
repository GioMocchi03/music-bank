import { invoke, isTauri } from '@tauri-apps/api/core';
import { Linking, Platform } from 'react-native';

export function openGithubRelease(url: string): Promise<void> {
  return Platform.OS === 'web' && isTauri()
    ? invoke<void>('open_github_release', { url })
    : Linking.openURL(url);
}
