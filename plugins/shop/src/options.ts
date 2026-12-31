// Options such as size and colour, and the variants they combine to

export interface ProductOption {
  name: string;
  values: string[];
}

export type Choice = Record<string, string>;

export const MAX_VARIANTS = 100;

/** Every combination, in the order of the values. A product without options has one, empty */
export function combinations(options: readonly ProductOption[]): Choice[] {
  return options.filter((option) => option.name.trim() && option.values.length).reduce<Choice[]>((found, option) => {
    const next = found.flatMap((choice) => option.values.map((value) => ({ ...choice, [option.name]: value })));
    if (next.length > MAX_VARIANTS) throw new RangeError(`A product can have at most ${MAX_VARIANTS} variants`);
    return next;
  }, [{}]);
}

export const choiceKey = (choice: Choice) => JSON.stringify(Object.entries(choice).sort(([a], [b]) => a.localeCompare(b)));
export const choiceLabel = (choice: Choice) => Object.entries(choice).map(([name, value]) => `${name}: ${value}`).join(' / ');
