import { invoke, isTauri } from '@tauri-apps/api/core';
import { Linking, Platform } from 'react-native';

export function openGithubPage(url: string): Promise<void> {
  return Platform.OS === 'web' && isTauri()
    ? invoke<void>('open_github_page', { url })
    : Linking.openURL(url);
}
