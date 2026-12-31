import type { PluginRequest } from '@pagepress/plugin-sdk';

export type SafeUser = NonNullable<PluginRequest['user']>;
