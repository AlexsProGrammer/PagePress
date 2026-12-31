// The last errors of a script, shown at the script in the admin

import { randomUUID } from 'crypto';
import { and, desc, eq, isNull, notInArray } from 'drizzle-orm';
import { db } from './db.js';
import { scriptErrors } from './schema.js';

const KEPT = 20;

/** The same error again only moves to the top */
export async function recordScriptError(
  scriptId: string,
  error: { message: string; line?: number | null; page?: string | null },
): Promise<void> {
  const message = error.message.slice(0, 500);
  const line = error.line || null;
  const page = error.page ?? null;
  await db.batch([
    db.delete(scriptErrors).where(and(
      eq(scriptErrors.scriptId, scriptId),
      eq(scriptErrors.message, message),
      line === null ? isNull(scriptErrors.line) : eq(scriptErrors.line, line),
      page === null ? isNull(scriptErrors.page) : eq(scriptErrors.page, page),
    )),
    db.insert(scriptErrors).values({ id: randomUUID(), scriptId, message, line, page, createdAt: new Date() }),
    db.delete(scriptErrors).where(and(
      eq(scriptErrors.scriptId, scriptId),
      notInArray(scriptErrors.id, db.select({ id: scriptErrors.id }).from(scriptErrors)
        .where(eq(scriptErrors.scriptId, scriptId)).orderBy(desc(scriptErrors.createdAt)).limit(KEPT)),
    )),
  ]);
}
