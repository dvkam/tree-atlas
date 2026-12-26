import { z } from "zod/mini";

// The browser and worker share these checks. Mini needs an explicit locale
// to retain the detailed English messages returned by the interaction API.
z.config(z.locales.en());

export { z };
export { _default as withDefault } from "zod/mini";
export const nonnegativeInt = z.int().check(z.nonnegative());
export const positiveInt = z.int().check(z.positive());
export const nonemptyString = z.string().check(z.minLength(1));
