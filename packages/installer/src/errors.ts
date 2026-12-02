import { Schema } from "effect";

export class LocalError extends Schema.TaggedError<LocalError>()("LocalError", {
  operation: Schema.String,
  message: Schema.String,
  code: Schema.optionalKey(Schema.String),
  cause: Schema.optionalKey(Schema.Unknown),
}) {}
