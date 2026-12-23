import { z } from "zod";

/** A yes/no query value. z.coerce.boolean() reads the text "false" as true. */
export const queryBoolean = () =>
  z.preprocess((value) => (value === "false" || value === "0" ? false : value), z.coerce.boolean());
