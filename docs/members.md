# Visitor accounts

Members are visitors with an account. They are not users of the admin: they have their own table, sessions
and cookie, and no member session opens an admin route.

## Setting up

1. Set up email, so that addresses can be confirmed.
2. Under **Members**, choose how people register. New installations have registration closed.
3. Log in, registration and profile exist at `/pp-account/...`, and as blocks for your own pages.

## Protected content

Pages, entries and files have "Who can see this": everyone, members or certain groups. Protected content is
left out of search, sitemap and RSS. A protected file moves to `/pp-files/`, so choose it again where it was used.

## Data rules of a content type

Under **Content types**, "What members may do" says who may see, create, change and delete entries, and which
fields they may fill in. Without a rule entries are public to see, and nobody can write them.

## Example: support tickets

- Content type `support` with the fields `message` (long text) and `answer` (long text), without a public address.
- Rules: see **only the owner**, create **all members**, change and delete **nobody**. Members may fill in the
  title and `message`. Entries are published at once.
- A page with an **Entry Form** block (type `support`) and a **Data Table** block (columns
  `title,message,answer`, "Only the member's own").
- Staff answer by filling in `answer` in the admin and publishing the entry.

This example is run as a browser test in `e2e/members.spec.ts`.
