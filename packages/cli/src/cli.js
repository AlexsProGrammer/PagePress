import { parseArgs } from 'node:util';
import { build, dev } from './plugin.js';

const USAGE = `Usage:
  pagepress plugin build [folder]                 Build the plugin and write <id>-<version>.zip
  pagepress plugin dev [folder] [--data <dir>]    Build, link it into a PagePress checkout and rebuild on changes
                                [--pagepress <dir>]`;

export async function run(argv) {
  const { positionals, values } = parseArgs({
    args: argv, allowPositionals: true,
    options: { data: { type: 'string' }, pagepress: { type: 'string' } },
  });
  const [area, command, folder = '.'] = positionals;
  if (area === 'plugin' && command === 'build') {
    const { zip } = await build(folder);
    console.log(`Built ${zip}`);
  } else if (area === 'plugin' && command === 'dev') {
    await dev(folder, values);
  } else {
    throw new Error(USAGE);
  }
}
