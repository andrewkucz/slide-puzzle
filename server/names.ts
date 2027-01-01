/** Nobody moderates the board, so the obvious ones are turned away. */
const BLOCKED = new Set(
  (
    "ASS AZZ CNT COC COK COQ CUK CUM CUN DIC DIK DIX DYK FAG FAP FCK FGT FKU FUC FUK FUQ FUX FVK " +
    "GOK GYP HOE HOR JAP JIZ JIS KIK KKK KOC KOK KUM KUN KYS NAZ NGA NGR NIG NGG NUT PAK PNS POO " +
    "PUS RPE SEX SHT SLT SPC SUK TIT TWT VAG WOP WTF XXX"
  ).split(" "),
);

/** Three capital letters, arcade style. */
export const isName = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Z]{3}$/.test(value);

export const isAllowed = (name: string): boolean => !BLOCKED.has(name);
