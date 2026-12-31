# Background jobs and email

## Jobs

```ts
pp.jobs.define('import', async (payload) => { /* … */ });
pp.jobs.define('digest', () => sendDigest(), { schedule: 'daily' }); // or 'hourly', or '0 8 * * 1'

await pp.jobs.add('import', { file }, { runAt: new Date(Date.now() + 60_000), uniqueKey: 'import' });
```

Jobs are stored in the database, so they survive a restart. A failed job is tried 5 times with growing pauses, then shown on the dashboard. **A job may run twice** after a crash: write it so that this does no harm. Schedules use the time zone of the site. Jobs of a plugin wait while it is not active.

## Email

```ts
await pp.email.send({ to: 'someone@example.com', subject: 'Your order', text: 'First paragraph\n\nSecond one' });
```

The email is sent as a job, in the layout of the site.

The filter `email.send` sees every email before it leaves, those with password links included. Change the content, or send it through another service and return `{ ...value, handled: true }`.
