# Installing PagePress on a server

PagePress runs as one Docker container. It serves the website, the admin (`/pp-admin`) and the API on port 3000.
Everything it stores is in one folder, `data/`.

## What you need

- A Linux server with [Docker Engine and the Compose plugin](https://docs.docker.com/engine/install/)
- A domain that points to the server
- A reverse proxy for HTTPS. The examples use [Caddy](https://caddyserver.com/docs/install)

HTTPS is required. The login cookie is only sent over HTTPS, so logging in over `http://your-server-ip` does not work.

## 1. Install

```bash
git clone https://github.com/AlexsdeG/PagePress.git pagepress
cd pagepress
cp .env.example .env
sed -i "s/^COOKIE_SECRET=.*/COOKIE_SECRET=$(openssl rand -hex 32)/" .env
echo "TRUST_PROXY=1" >> .env
docker compose up -d --build --wait
```

`TRUST_PROXY=1` says that one proxy (Caddy) is in front, so that login limits count each visitor and not the proxy.

By default the port is only open on the server itself (`127.0.0.1:3000`). The internet reaches it through the proxy.

## 2. HTTPS with Caddy

Put this into `/etc/caddy/Caddyfile`, with your domain:

```
example.com {
    reverse_proxy 127.0.0.1:3000
}
```

Then run `sudo systemctl reload caddy`. Caddy gets and renews the certificate itself.

## 3. Create the first account

Read the setup token from the log, then open `https://example.com/pp-admin/setup`:

```bash
docker compose logs pagepress | grep "setup token"
```

## Update

Make a backup first. A new version may change the database, and an older version cannot read it afterwards.

```bash
docker compose exec -u node pagepress node dist/scripts/backup.js
git pull
docker compose up -d --build --wait --remove-orphans
```

### Updating from v0.0.39 or older

The two containers `api` and `admin` are now one, called `pagepress`.

- Your `./data` folder is used as before. The new container takes over its ownership on the first start.
- `--remove-orphans` removes the two old containers.
- The admin moves from port 8080 to `/pp-admin` on port 3000.
- Port 3000 is now only open on the server itself. If your proxy runs on another machine, set `PAGEPRESS_BIND` in `.env`.
- The `./uploads` folder next to `docker-compose.yml` was never used and can be deleted if it is empty.

## Backup

A backup is one `.tar` file in `data/backups`, with the database, the uploads and the fonts.
It contains password hashes and personal data, so keep it private.

```bash
docker compose exec -u node pagepress node dist/scripts/backup.js
```

You can also use Settings → System → "Make backup now". Copy the files to another machine regularly,
because a backup on the same disk is lost with the disk. To run it every night, add this with `crontab -e`:

```
0 3 * * * cd /path/to/pagepress && docker compose exec -T -u node pagepress node dist/scripts/backup.js
```

## Restore

Stop the server first. The restore checks the whole file before it replaces anything,
and keeps the state it replaced as another backup.

```bash
docker compose stop
docker compose run --rm pagepress node dist/scripts/restore.js /app/data/backups/NAME.tar
docker compose up -d --wait
```

A backup from another server goes into `data/backups` first: `sudo cp NAME.tar data/backups/`.

## Released images

Each release publishes an image to `ghcr.io/alexsdeg/pagepress`. To use it instead of building,
set `PAGEPRESS_IMAGE=ghcr.io/alexsdeg/pagepress:latest` in `.env`, then update with:

```bash
docker compose pull
docker compose up -d --no-build --wait
```

## Settings

All variables are explained in [.env.example](.env.example). Apply a change with `docker compose up -d`.

## Plugins

A plugin is a folder in `data/plugins/<id>`. **It runs inside the server with full rights:** it can read and
change all data, files and accounts. The permissions it lists are information only. Install plugins only from
people you trust.

A super admin manages them in the admin under **Plugins**: install from a ZIP or an npm package, switch on and
off, change settings, update and remove. A ZIP can also be unpacked into `data/plugins/` by hand. Activating,
deactivating and updating a running plugin restart the server. Docker starts it again by itself; without Docker,
use a process manager that does. To write a plugin, see [docs/plugins](docs/plugins/start.md).

- `PLUGINS_LOCKED=true` forbids installing and updating in the browser.
- `PAGEPRESS_SAFE_MODE=1` starts without plugins and custom scripts, to repair a site.
- A plugin that crashes the server at start, or fails 10 times in 5 minutes, is deactivated.
- Before activating and updating, a backup is made. If it fails, the backup is restored.
- **Backups contain the data of plugins, but not their code.** Keep a copy of `data/plugins/` as well.

## Problems

| What you see | Cause and fix |
|---|---|
| `Put COOKIE_SECRET into .env` | `.env` is missing or has no secret. See step 1. |
| Login works, then you are logged out at once | The page is opened over `http://`. Use HTTPS. |
| "Too many requests" for every visitor | `TRUST_PROXY` is not set behind a proxy. |
| Container is `unhealthy` | `docker compose logs pagepress` shows why. |

## Releasing a new version

For maintainers: set `version` in the root `package.json`, add the `## [vX.Y.Z]` entry to `CHANGELOG.md`,
merge, then `git tag vX.Y.Z && git push origin vX.Y.Z`. The release workflow tests the image, publishes it
and creates the GitHub release.
