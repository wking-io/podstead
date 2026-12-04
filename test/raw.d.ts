declare module "*.base64?raw" {
  const content: string;
  export default content;
}

declare module "*.xml?raw" {
  const content: string;
  export default content;
}

declare module "*.ndjson?raw" {
  const content: string;
  export default content;
}

declare module "docs-snippet:agents/sdk.mdx#publish-episode.ts" {
  import type { Effect } from "effect";
  import type { DomainError, Output } from "@podstead/contracts";

  type Client = {
    readonly call: (...input: Array<never>) => void;
    readonly upload: (...input: Array<never>) => void;
  };

  export const publishEpisode: (
    client: Client,
    slug: string,
    audio: Blob,
  ) => Effect.Effect<Output<"get_release">, DomainError>;
}

declare module "*.mdx?raw" {
  const content: string;
  export default content;
}
