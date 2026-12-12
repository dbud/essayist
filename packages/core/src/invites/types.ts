import { Schema } from "effect";
import { Model } from "effect/schema";

/** An email that may sign up. */
export class Invite extends Model.Class<Invite>("Invite")({
  email: Schema.String,
  createdAt: Model.DateTimeInsert,
}) {}
