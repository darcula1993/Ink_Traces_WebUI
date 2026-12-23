# Installation Guide

This guide covers installing, configuring, starting and testing Ink Traces WebUI on a single Linux or macOS host.

## 1. Requirements

- Python 3.10 or later, Node.js 18 or 20+, and npm.
- Bash, `setsid` and `lsof` for the service scripts.
- `ffmpeg` and `ffprobe` on `PATH` for media handling and the 1.x library migration.
- A BytePlus Ark or Cupsy account to generate media. You can start the app and add a profile later.

For an existing installation, check the [upgrade guide](#6-upgrade-an-existing-installation) before running setup. Run commands from the repository root.

## 2. Install

```bash
python3 -m venv .venv
. .venv/bin/activate
./setup.sh
```

Setup installs the Python and frontend dependencies. It creates missing `config.json` and `server/prompts.json` files from the examples. An existing configuration must pass validation. For local use, leave the public source URL empty. With a configured Cupsy source URL and `auto_configure` enabled, setup also runs the [public source installer](#5-optional-https-for-public-sources).

## 3. Configure

Use [config.json.example](config.json.example) as a reference for the v2 format. Keep your actual configuration, session secret and database private.

| Setting | Purpose |
|---|---|
| `auth.username`, `auth.password` | Configure sign-in before exposing the app to a network. The example listens on all interfaces. |
| `auth.secret_key` | Session signing secret. You can use `INK_TRACES_SECRET_KEY` instead. Without either setting the server creates `.flask_secret_key`. |
| `server.port`, `client.port` | API and UI ports, initially `5000` and `4545`. |
| `providers.byteplus`, `providers.cupsy` | Optional initial credentials and endpoints. First startup imports profile settings into SQLite. Manage subsequent changes in **Interface Management**. |
| `providers.byteplus.endpoint_ids.seedance_2_5` | Your Ark endpoint for Seedance 2.5. The example value is a placeholder. |
| `generation.image`, `generation.video`, `generation.audio` | Initial models by capability. Layer decomposition uses the BytePlus image model. The obsolete `generation.layer` section fails validation. |
| `deployment.public_base_url` | Public origin for Ark video references. |
| `deployment.cupsy_source.base_url` | Public origin from which Cupsy can fetch references. See [Cupsy compatibility](doc/providers/cupsy.md#asset-contract). |

Run `python3 server/config_v2.py check` after editing. The startup script also checks the file. Missing or unsupported format versions, obsolete sections, unknown settings and invalid values block startup.

## 4. Start and stop

**Check ports and running tasks first.** The startup script can terminate processes using the configured ports. The stop script also matches process names across the host. On a shared machine, use a service manager scoped to this installation or verify the specific processes before stopping them.

```bash
./start.sh
```

Open <http://localhost:4545> with the default UI port. In production mode Gunicorn serves `client/dist` on both configured ports. A separate Worker processes generation tasks. Check `/api/health` and `/api/ready` to confirm the API, database and Worker are available.

- For hot reload, start with `NANOBANANA_FRONTEND_MODE=dev ./start.sh` from a configured checkout.
- To skip public source automation **at startup**, set `NANOBANANA_SKIP_PUBLIC_SOURCE_DEPLOY=1`. Setup reads `deployment.cupsy_source.auto_configure` separately.
- On a dedicated host, use `./stop.sh` once all generation tasks and node-group runs have finished. Verify the API and Worker have stopped before restarting.

## 5. Optional HTTPS for public sources

When using Cupsy references, configure a reachable HTTP or HTTPS origin in `deployment.cupsy_source`. HTTPS is recommended. Check `base_url`, `auto_configure` and `certificate_email` before applying changes.

```bash
./deploy/configure-public-source.sh --dry-run
sudo ./deploy/configure-public-source.sh
./deploy/configure-public-source.sh --check
```

HTTP-01 validation requires port 80. Check that the selected HTTPS port is also reachable. For a systemd deployment, preview the changes with `python3 deploy/restart_with_https.py --service nanobanana.service --dry-run` using the actual unit name. Review the [Nginx templates](deploy/nginx/) and [Certbot hook](deploy/certbot/) before applying.

## 6. Upgrade an existing installation

| Starting version | What to do |
|---|---|
| 2.9.0 | [Update the frontend, API and Worker](#from-290-to-2100). |
| 2.8.0 | Follow the same [2.10.0 steps](#from-290-to-2100). Version 2.9.0 changed only the frontend. |
| Earlier 2.x | Check the [changelog](CHANGELOG.md) for intervening service and model changes. If upgrading from 2.0 or 2.1, review the [2.2 library changes](#library-changes-in-22) first. |
| 1.x | Follow the [global library migration](#7-upgrade-from-1x-to-20) before continuing through the 2.x updates. |

### From 2.9.0 to 2.10.0

This release updates the frontend, API and Worker. Package dependencies and the `config.json` format are unchanged. The first start adds two tables, `agent_tokens` and `agent_submissions`. Existing tasks, library files and canvases stay in place.

1. Confirm that tasks and node-group runs are idle. Record the running revision and preserve the current `client/dist`. Take a consistent SQLite backup and check that `PRAGMA integrity_check` returns `ok`.
2. In a separate, clean checkout of `v2.10.0`, run `npm --prefix client ci` and `npm --prefix client run build` to produce a complete `client/dist`.
3. Recheck active tasks, then stop the API and the Worker. Update the service checkout to `v2.10.0`, deploy the new `client/dist` as a unit and start both services again.
4. Confirm that `/api/health` and `/api/ready` succeed. Open the homepage, check the linked JavaScript and CSS, then open an existing canvas and the task list.

**Returning to 2.9.0.** Version 2.9.0 refuses to save a canvas that contains any of the following. Deal with them before switching back:

- **Shots.** The script in step 3 below removes them. Shot names and order can only be recovered from the backup.
- **Video nodes that use Kling**, now or in an earlier version of the node. Delete these nodes in 2.10.0. Changing the provider is not enough, because the version history keeps the old settings.
- **Seedance 2.6 video nodes with a watermark setting**, on or off, now or in an earlier version. Delete these nodes in 2.10.0. The script does not change them.

Deleting a node leaves its generated results in the library.

1. Delete the nodes listed above while 2.10.0 is still running, and wait for the canvases to save.
2. Wait for tasks and node-group runs to finish, then stop the API and the Worker.
3. From the 2.10.0 checkout, preview with `python3 scripts/strip-canvas-shots.py --db <tasks.db>`. Add `--apply --backup-dir <private-dir>` to make a backup and remove the shots.
4. Restore the 2.9.0 source and its matching `client/dist` together, then start both services.

Alternatively, restore the database backup made before the upgrade together with the 2.9.0 source and assets. This discards every change made since that backup. Kling profiles stay in the database after a code rollback but cannot be used in 2.9.0.

<a id="6-upgrade-an-existing-2x-installation-to-22"></a>

### Library changes in 2.2

On the first start, v2.2 updates the SQLite media table to support independent copies of a result. Existing library IDs and files stay in place. A task in the trash now hides its generation history results. Permanent task deletion removes those history items after showing the references affected. Copies in other folders remain available.

1. Confirm there are no active generation tasks or node-group runs. Stop the API and the Worker.
2. Take a consistent SQLite backup of the current database and check it with `PRAGMA integrity_check` (expected result: `ok`). For a full rollback point, also keep snapshots of the library files and task output directory. Store backups privately: the database can contain provider credentials.
3. Check out the v2.2 release and start the API, Worker and frontend. The schema update runs during startup. The [1.x library migration](#7-upgrade-from-1x-to-20) is for older installations with per-project libraries.
4. Check `/api/health`, `/api/ready` and the homepage. Sign in and check that the existing library, task history and canvas references are readable before resuming work.

A code rollback to v2.1.0 was tested with the updated schema. Its earlier rules apply while it runs: results from trashed tasks become visible again, and permanent task deletion leaves library results behind. If a deletion was interrupted, let v2.2 finish library recovery before switching back. To restore the exact pre-upgrade state, use the matching database and file snapshots together. Restoring them discards changes made since the backup.

## 7. Upgrade from 1.x to 2.0

2.0 replaces the per-project libraries, tags and per-canvas copies with one global library and migrates existing data once (see [CHANGELOG](CHANGELOG.md)). Run the steps below from the 2.0 checkout, next to the existing `tasks.db`; `canvas_assets/` and `output/` are expected beside it (otherwise pass `--asset-root` / `--output-dir`).

1. Install ffmpeg and check that `ffprobe -version` works; the migration stops part-way without it.
2. Make sure no generation task or node-group run is active, then stop the API and the Worker.
3. Back up: `python3 scripts/migrate-library-global.py --db tasks.db --make-backup <new-dir>` (SQLite backup, hard-link snapshot of `canvas_assets/` and `output/`, checksums).
4. Dry run: `python3 scripts/migrate-library-global.py --db tasks.db` prints what will be imported, skipped, deduplicated and cleaned up, and anything that blocks the migration. Nothing is written.
5. Apply: `python3 scripts/migrate-library-global.py --db tasks.db --apply --backup-dir <new-dir>`. It refuses while tasks or runs are active, while the Worker is still running, or without a fresh backup of this database. If interrupted, run the same command again; a repeated run changes nothing.
6. Check: `python3 scripts/migrate-library-global.py --db tasks.db --verify`, then start the services and open the library.

Copies held only by already-deleted canvases or projects are removed during the migration (`--include-archived` imports them instead); tags and project folders are deleted and their assets placed in the library root. Keep the backup until you have checked the new library.

To roll back: stop the services, export what changed after the migration with `--new-since <apply finish time> --export-dir <new-empty-dir>` (new files plus a `changes.json` of moves, renames, deletions, folders and groups), restore `tasks.db` from the backup directory and `canvas_assets/` / `output/` from its snapshot (for example `cp -al`), and go back to the 1.x code.

## 8. Run the tests (mock providers, no paid requests)

Use a clean checkout without a real `config.json`. The backend test runner rejects a configured working directory. The browser fixture harness is internal. To check the published package, run the backend tests and build the frontend.

```bash
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install -r server/requirements-dev.txt
python3 -m pytest server/tests
npm --prefix client ci
npm --prefix client run build
```

## 9. Maintenance

- **Development caches.** Preview with `./clean.sh --dry-run`. Run `./clean.sh` to remove the reported test caches and first-party Python bytecode. It keeps the served frontend, installed dependencies, configuration, logs, databases and media.
- **Stored data.** Before maintenance, back up `tasks.db`, `canvas_assets/` and `output/` together. With the services stopped, `python3 server/maintenance.py all --grace-hours 24` removes expired task media, compacts legacy data and vacuums SQLite. Results retained by the library stay available. Run this only when you intend to change stored data.
