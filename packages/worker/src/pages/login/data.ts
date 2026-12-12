import { Schema } from "effect";

export const LoginData = Schema.Struct({
  googleClientId: Schema.optional(Schema.String),
  next: Schema.String,
  /** The email of a sign-in that was refused. */
  uninvited: Schema.optional(Schema.String),
});

export type LoginData = Schema.Schema.Type<typeof LoginData>;
