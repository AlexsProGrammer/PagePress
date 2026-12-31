export function build(folder: string): Promise<{ id: string; version: string; zip: string }>;
export function link(folder: string, dataDir: string): string;
export function dev(folder: string, options?: { data?: string; pagepress?: string }): Promise<void>;
