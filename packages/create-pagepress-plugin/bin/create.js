#!/usr/bin/env node
import * as path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { create, idOf } from '../src/create.js';

let name = process.argv[2];
if (!name) {
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  name = (await ask.question('Name of the plugin: ')).trim();
  ask.close();
}
try {
  const folder = create(name, path.resolve(process.env.INIT_CWD ?? '.', idOf(name)));
  console.log(`
Created ${folder}

Inside a PagePress checkout, with the folder under plugins/:
  pnpm install
  pnpm --filter ./plugins/${idOf(name)} dev     build, link and rebuild on changes (run "pnpm dev" next to it)
  pnpm --filter ./plugins/${idOf(name)} test
  pnpm --filter ./plugins/${idOf(name)} build   write the ZIP to install
`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
