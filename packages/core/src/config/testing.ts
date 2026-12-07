/** Config items for tests, built with the optional fields left out rather than set to none. */

import { Option } from "effect";

import { Category } from "./types.ts";

export const category = ({
  description,
  severity,
  color,
  ...fields
}: {
  id: string;
  label: string;
  description?: string;
  severity?: string;
  color?: string;
}) =>
  new Category({
    ...fields,
    description: Option.fromUndefinedOr(description),
    severity: Option.fromUndefinedOr(severity),
    color: Option.fromUndefinedOr(color),
  });
