import { Schema } from "effect";
import { ErrorCode, outputs } from "../packages/contracts/src/index";
import type { Operation, Output } from "../packages/contracts/src/index";

const envelope = Schema.Struct({
  value: Schema.optionalKey(Schema.Json),
  error: Schema.optionalKey(Schema.Struct({ code: ErrorCode, message: Schema.String })),
});

/** Decode the wire response so test assertions exercise the public contract. */
export async function operationData<K extends Operation>(
  name: K,
  response: Pick<Response, "json">,
) {
  return commandData(name, Schema.decodeUnknownSync(envelope)(await response.json()));
}

export function commandData<K extends Operation>(name: K, response: typeof envelope.Type) {
  const data = Schema.decodeUnknownSync(envelope)(response);

  return {
    error: data.error,
    get value(): Output<K> {
      // SAFETY: the operation key selects its output schema; decoding verifies the
      // value before restoring the key/output correlation lost by indexed access.
      return Schema.decodeUnknownSync(outputs[name])(data.value);
    },
  };
}
