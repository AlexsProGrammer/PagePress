// The API for the browser tests. Like the container, it starts the server again after a restart that
// was asked for (a plugin was switched on or off)

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const api = fileURLToPath(new URL('../apps/api', import.meta.url));
let server;
const start = () => {
  // Node itself, because `pnpm exec` does not pass the exit code on
  server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd: api, stdio: 'inherit' });
  server.on('exit', (code) => {
    if (code === 75) start();
    else process.exit(code ?? 1);
  });
};
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
start();
