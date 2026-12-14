import { Brief } from "#/files/brief.ts";

import { subjectInput } from "./input.ts";

export const briefInput = subjectInput({
  kind: "brief",
  schema: Brief,
  read: (version) => version.brief,
});
