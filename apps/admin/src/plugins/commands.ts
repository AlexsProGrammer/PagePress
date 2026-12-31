import { toast } from 'sonner';
import type { AdminCommand } from '@pagepress/plugin-sdk/admin';
import type { Owner } from './store';
import { t } from '@/i18n';

/** A command that throws says so, and nothing else happens */
export function runCommand(command: AdminCommand & Owner, navigate: (path: string) => void): void {
  try {
    command.run({ navigate });
  } catch (error) {
    console.error(error);
    toast.error(t('The plugin "{{pluginName}}" failed: {{value}}', { pluginName: command.pluginName, value: error instanceof Error ? error.message : String(error) }));
  }
}
