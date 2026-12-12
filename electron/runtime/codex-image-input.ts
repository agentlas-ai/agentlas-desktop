import path from "node:path";
import type { StagedCliImage } from "./image-attachments";

/** Only pass paths created by stageCliImageAttachments for this owner turn. */
export function codexTurnInput(text: string, images: readonly StagedCliImage[]) {
  return [
    { type: "text" as const, text },
    ...images.map(image => ({ type: "localImage" as const, path: image.path })),
  ];
}

export function codexImageArgs(images: readonly StagedCliImage[], cwd: string): string[] {
  return images.flatMap(image => {
    // Codex splits comma-delimited arguments, including commas in a parent folder.
    const file = image.path.includes(",") ? path.relative(cwd, image.path) : image.path;
    if (!file || file.includes(",")) throw new Error("codex_image_path_unrepresentable");
    return ["--image", file];
  });
}
