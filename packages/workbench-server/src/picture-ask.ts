/**
 * What a person asks their model about one picture (ADR-0082, ADR-0004): who would see it, and the question itself. The picture was
 * shown to the person before, with who gets it; only the picture goes.
 */
import { type AskOnceOptions, askOnce, modelFor } from "./ask-once.js";
import { InvalidParams, MethodError } from "./errors.js";
import type { Methods } from "./methods.js";
import type { createProvidersService } from "./providers.js";

export interface PictureAskOptions extends AskOnceOptions {
  readonly providers: Pick<ReturnType<typeof createProvidersService>, "list">;
}
export type PictureAsk = ReturnType<typeof createPictureAsk>;

/** The most a picture has. */
const MAX_PICTURE = 5 * 1024 * 1024;
const PNG = "data:image/png;base64,";
const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The bytes of a picture that came as a data URL. */
export function pictureOf(dataUrl: string): Buffer {
  if (!dataUrl.startsWith(PNG)) throw new InvalidParams("picture: expected a PNG as a data URL");
  const bytes = Buffer.from(dataUrl.slice(PNG.length), "base64");
  if (!bytes.subarray(0, PNG_START.length).equals(PNG_START))
    throw new InvalidParams("picture: expected a PNG as a data URL");
  if (bytes.length > MAX_PICTURE) throw new MethodError("rejected", "the picture is too large");
  return bytes;
}

export function createPictureAsk(options: PictureAskOptions) {
  function looker(): Methods["pictures.looker"]["result"] {
    const { model } = modelFor(options, "reading");
    const rows = options.providers.list().providers;
    const provider = rows.find(({ id }) => id === model?.provider);
    const reason =
      options.agent.openModels === undefined || options.agent.available?.() === false
        ? "Connect a model in Settings first."
        : model === undefined
          ? "Choose a model in Settings first."
          : undefined;
    return {
      ...(model === undefined ? {} : { provider: provider?.name ?? model.provider }),
      ...(provider?.authMethod === "local" ? { local: true as const } : {}),
      ...(reason === undefined ? {} : { reason }),
    };
  }

  /** What the model says of a picture, as `read` understands it; an answer it does not understand is refused in words. */
  async function ask<T>(
    picture: string,
    question: { readonly system: string; readonly user: string },
    read: (answer: string) => T | undefined,
  ): Promise<{ readonly said: T; readonly by: string }> {
    const data = pictureOf(picture).toString("base64");
    const { text, by } = await askOnce(options, "reading", {
      ...question,
      picture: { data, mimeType: "image/png" },
      timeoutMs: 2 * 60_000,
    }).catch((error: unknown) => {
      // What went wrong with the model is said in words made for a person.
      throw error instanceof MethodError
        ? error
        : new MethodError("rejected", (error as Error).message);
    });
    const said = read(text ?? "");
    if (said === undefined)
      throw new MethodError("rejected", "The model did not answer in a way that could be read.");
    return { said, by };
  }

  return { looker, ask };
}
