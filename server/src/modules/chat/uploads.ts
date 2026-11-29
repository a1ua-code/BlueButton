// Image uploads for chat photos (FR-97) and settlement receipts (FR-122). OWNER: D
//
// - Only real JPG/PNG files: the content is checked with sharp, not just the file name.
// - At most 5 MB.
// - Re-encoded, which strips EXIF data such as GPS location, and saved under a random name.
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import sharp from "sharp";
import { config } from "../../config";
import { badRequest } from "../../lib/errors";

export const uploadDir = path.resolve(config.uploadDir);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxImageBytes, files: 1 },
});

/** Express middleware: reads one file from the form field "image" into req.file. */
export function readImage(req: Request, res: Response, next: NextFunction) {
  upload.single("image")(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return next(badRequest("The image is too large (max 5 MB)."));
    }
    if (err) return next(badRequest("Could not read the uploaded file."));
    next();
  });
}

/** Validates and saves the uploaded image. Returns its public URL, e.g. /uploads/ab12.jpg */
export async function saveImage(file: Express.Multer.File | undefined): Promise<string> {
  if (!file) throw badRequest("Choose an image to upload.");
  let format: string | undefined;
  try {
    format = (await sharp(file.buffer).metadata()).format;
  } catch {
    format = undefined;
  }
  if (format !== "jpeg" && format !== "png")
    throw badRequest("Only JPG and PNG images are allowed.");

  const image = sharp(file.buffer)
    .rotate()
    .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true });
  const output =
    format === "png" ? await image.png().toBuffer() : await image.jpeg({ quality: 85 }).toBuffer();
  const name = `${randomUUID()}.${format === "png" ? "png" : "jpg"}`;
  await mkdir(uploadDir, { recursive: true });
  await writeFile(path.join(uploadDir, name), output);
  return `/uploads/${name}`;
}
