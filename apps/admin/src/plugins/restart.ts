// After activating, deactivating or updating, the server restarts. Then the admin is loaded again,
// with what the plugins add now

import { pluginsApi } from '@/api/plugins';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function reloadAfterRestart(): Promise<void> {
  // The server ends a moment after its answer
  await wait(2000);
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      await pluginsApi.ready();
      break;
    } catch {
      await wait(1000);
    }
  }
  window.location.reload();
}
