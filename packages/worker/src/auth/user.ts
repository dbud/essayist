import { User } from "@essayist/core";
import { Schema } from "effect";

import type { UserData } from "#/app/state.ts";

export const encodeUser: (user: User) => UserData = Schema.encodeSync(User.json);
