# Publishing

```sh
pagepress plugin build
```

writes `<id>-<version>.zip`. A super admin installs it under **Plugins → Install plugin**, or from an npm package that holds the same files.

For an update, raise `version` in `plugin.json` and describe the change in `CHANGELOG.md`; it is shown before the update. New tables and columns go into new migration files; never change one that was released.

Limits: 20 MB as upload, 50 MB and 2000 files unpacked. No links.
