import { Schema } from "effect";
import type { Option } from "effect";
import { Id, Slug } from "../../../packages/contracts/src/index";
import type { Asset, EncodedInput, Operation, Output } from "../../../packages/contracts/src/index";

export const UploadLink = Schema.Union([
  Schema.Struct({ slug: Slug, target: Schema.Literal("cover") }),
  Schema.Struct({ slug: Slug, target: Schema.Literal("audio"), id: Id }),
]);

export type UploadLink = typeof UploadLink.Type;

export const parseUploadLink = (search: string): Option.Option<UploadLink> =>
  Schema.decodeUnknownOption(UploadLink)(Object.fromEntries(new URLSearchParams(search)));

export const acceptFor = (target: UploadLink["target"]) =>
  target === "cover" ? "image/png,image/jpeg" : "audio/mpeg,audio/mp4,audio/x-m4a,.mp3,.m4a";

type Caller = <K extends Operation>(name: K, input: EncodedInput<K>) => Promise<Output<K>>;

export async function attachUpload(
  link: UploadLink,
  asset: Asset,
  call: Caller,
  idempotencyKey: string,
) {
  if (link.target === "cover") {
    const current = await call("get_podcast", { slug: link.slug });

    await call("save_podcast", {
      slug: link.slug,
      revision: current.show.revision,
      show: { cover: asset },
      idempotencyKey,
    });

    return;
  }

  const current = await call("get_episode", { slug: link.slug, id: link.id });

  await call("save_episode", {
    slug: link.slug,
    id: link.id,
    revision: current.working.revision,
    episode: { audio: asset },
    idempotencyKey,
  });
}
