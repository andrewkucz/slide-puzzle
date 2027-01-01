/** What a name can be made of, in the order the picker goes through them. */
export const CHARACTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** Three capital letters or digits, arcade style. */
export const isName = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Z0-9]{3}$/.test(value);
