import type { User } from "@essayist/core";

import { createModelContext } from "#/models/utils/context.ts";

export type UserData = typeof User.json.Encoded;

export interface AppState {
  readonly user?: UserData;
  readonly sessionId?: string;
  /** Guessed from the IP address on the server, and read from the browser on the client. */
  readonly timeZone: string;
}

export const { Provider: AppStateProvider, use: useAppState } =
  createModelContext<AppState>("AppState");
