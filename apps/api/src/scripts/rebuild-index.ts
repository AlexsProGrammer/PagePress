// Rebuild entry_index and entry_relations from the entries:
//   pnpm --filter api rebuild-index

async function main(): Promise<void> {
  const { initializeDatabase, closeDatabase } = await import('../lib/db.js');
  const { rebuildIndex } = await import('../lib/entries.js');
  await initializeDatabase();
  console.log(`Index rebuilt for ${await rebuildIndex()} entries`);
  closeDatabase();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
