// Checking and upgrading the stored props of a block

import type { BlockDefinition, Props } from './define.js';

/**
 * The props without the values that do not fit the schema, so the block uses its own default for
 * them. Props the schema does not name (styling, metadata, bindings) stay as they are
 */
export function checkProps(block: BlockDefinition, props: Props, warn: (message: string) => void): Props {
  let checked = props;
  for (const [name, field] of Object.entries(block.schema.shape)) {
    const value = props[name];
    if (value === undefined || (field as { safeParse: (v: unknown) => { success: boolean } }).safeParse(value).success) continue;
    warn(`Block "${block.name}": invalid value for "${name}", the default is used`);
    if (checked === props) checked = { ...props };
    delete checked[name];
  }
  return checked;
}

/** Props stored by an older version of the block, in the form of the current one */
export function upgradeProps(block: BlockDefinition, props: Props, fromVersion: number): Props {
  return block.upgrade && fromVersion < block.version ? block.upgrade(props, fromVersion) : props;
}
