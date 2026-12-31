# Hook reference

<!-- Made from packages/plugin-sdk/src/definitions.ts by apps/api/src/test/hook-reference.test.ts. Do not edit -->

| Hook | Kind | When | Data |
|---|---|---|---|
| `page.saved` | action | A page or template was stored, drafts and autosaves included | page, user, reason |
| `page.published` | action | A page or template went live | page, user, ip, bulk |
| `page.unpublished` | action | A page or template was taken offline | page, user, ip, bulk |
| `page.deleted` | action | A page or template was moved to the trash | page, user, ip, bulk, replacementId |
| `entry.saved` | action | An entry of a content type was stored, drafts included | entry, user, reason |
| `entry.published` | action | An entry went live | entry, user, ip, bulk |
| `entry.unpublished` | action | An entry was taken offline | entry, user, ip, bulk |
| `entry.deleted` | action | An entry was moved to the trash | entry, user, ip, bulk |
| `media.uploaded` | action | A file was added to the media library | media, user, ip |
| `media.updated` | action | A file or its details changed | id |
| `media.deleted` | action | A file was deleted | media, user, ip, usedIn, forced |
| `user.created` | action | An account was created | created, user, via, ip |
| `user.login` | action | Someone logged in | user, ip |
| `user.deleted` | action | An account was deleted and its content handed over | deleted, reassignedTo, user, ip |
| `settings.updated` | action | Site settings were changed or reset | keys, reset, user, ip |
| `form.submitted` | action | A visitor sent a form and it is not spam. A plugin can add its own action here | formId, formName, submissionId, page, data |
| `theme.updated` | action | The theme was changed | sections, user, ip |
| `member.deleted` | action | A visitor account was deleted | id, email, everything |
| `page.beforeSave` | guard | Before a page or template is stored. Can change it or stop the save | value: title, contentJson; ctx: pageId, type, user, reason |
| `entry.beforeSave` | guard | Before an entry is stored. Can change it or stop the save | value: title, data, contentJson; ctx: entryId, type, user, reason |
| `member.export` | filter | Everything stored about a member, for the export | value: data; ctx: id, email |
| `media.beforeUpload` | guard | Before an uploaded file is stored. Can rename or refuse it | value: originalName, mimeType, size; ctx: user, replaces |
| `page.head` | filter | HTML added at the end of `<head>` | value: HTML; ctx: site, page, viewer |
| `page.bodyStart` | filter | HTML added at the start of `<body>` | value: HTML; ctx: site, page, viewer |
| `page.bodyEnd` | filter | HTML added at the end of `<body>` | value: HTML; ctx: site, page, viewer |
| `content.query` | filter | The query of a loop before it runs | value: query; ctx: site, page, viewer, item |
| `menu.items` | filter | The entries of a menu before it is shown. A plugin can add its own | value: items; ctx: site, page, viewer, menuId, menuName |
| `page.html` | filter | The whole document of a page | value: HTML; ctx: site, page, viewer |
| `block.props` | filter | The settings of an element before it is rendered. Synchronous | value: props; ctx: nodeId, type, render |
| `block.html` | filter | The HTML of an element. Synchronous | value: HTML; ctx: nodeId, type, render |
| `route.request` | filter | A request for the public site, before the page is looked up | value: decision; ctx: path, query, viewer |
| `sitemap.entries` | filter | The addresses of the sitemap | value: entries; ctx: site |
| `text.translate` | filter | A text PagePress writes on the site, for a language it does not know. Synchronous | value: text; ctx: language, english |
| `content.translate` | filter | The texts of a new translation. A translation service such as DeepL plugs in here | value: texts (may hold HTML); ctx: from, to |
| `email.send` | filter | An email before it is sent. Can change it, or send it with another service and set `handled` | value: to, subject, html, text, handled; ctx: template |
