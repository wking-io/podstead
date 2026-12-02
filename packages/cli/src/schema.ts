import { Schema } from "effect";

export const mcpSchema = <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  Schema.toStandardSchemaV1(Schema.toStandardJSONSchemaV1(schema), {
    parseOptions: { onExcessProperty: "error" },
  });
