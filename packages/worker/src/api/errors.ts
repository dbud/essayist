// An api failure with a message body. Built-in HttpApiError classes return no body, so the failure
// reason reaches the client only through this error. The client reads the message field from the
// failure body (models/utils/http.ts).
//
// Only ApiFailure is reported to Sentry. The other errors are mistakes of the client, which the
// built-in classes do not report either.

import { ErrorReporter, Schema } from "effect";

export class ApiFailure extends Schema.TaggedError<ApiFailure>()(
  "ApiFailure",
  { message: Schema.String },
  { description: "ApiFailure", httpApiStatus: 503 },
) {}

// The bad-request sibling of ApiFailure: an invalid config entity or unresolvable review pass
// reported to the admin client with a readable reason.
export class ApiBadRequest extends Schema.TaggedError<ApiBadRequest>()(
  "ApiBadRequest",
  { message: Schema.String },
  { description: "ApiBadRequest", httpApiStatus: 400 },
) {
  override readonly [ErrorReporter.ignore] = true;
}

// A request that conflicts with work in progress, such as a second review on a file.
export class ApiConflict extends Schema.TaggedError<ApiConflict>()(
  "ApiConflict",
  { message: Schema.String },
  { description: "ApiConflict", httpApiStatus: 409 },
) {
  override readonly [ErrorReporter.ignore] = true;
}

// A document over the size limit, with the limit in the message.
export class ApiTooLarge extends Schema.TaggedError<ApiTooLarge>()(
  "ApiTooLarge",
  { message: Schema.String },
  { description: "ApiTooLarge", httpApiStatus: 413 },
) {
  override readonly [ErrorReporter.ignore] = true;
}
