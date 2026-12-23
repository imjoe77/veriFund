import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

export const RECEIPT_MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export function sha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

/**
 * Difference hash (dHash) of the image, 64 bits as 16 hex characters.
 * Robust to resizing and mild compression, so resubmitted receipts can be
 * compared even when the file bytes differ.
 */
export async function perceptualHash(buffer: Buffer): Promise<string | null> {
  try {
    const { data } = await sharp(buffer)
      .greyscale()
      .resize(9, 8, { fit: "fill" })
      .raw()
      .toBuffer({ resolveWithObject: true });

    let hash = "";
    for (let row = 0; row < 8; row += 1) {
      let nibble = 0;
      for (let col = 0; col < 8; col += 1) {
        const left = data[row * 9 + col];
        const right = data[row * 9 + col + 1];
        nibble = (nibble << 1) | (left < right ? 1 : 0);
      }
      hash += nibble.toString(16).padStart(2, "0");
    }
    return hash;
  } catch (error) {
    console.warn("Perceptual hash unavailable:", (error as Error).message);
    return null;
  }
}

export async function inspectImage(buffer: Buffer) {
  try {
    return await sharp(buffer).metadata();
  } catch {
    return null;
  }
}

/** Validate file signatures rather than trusting the browser supplied MIME type. */
export function sniffMime(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "image/png";
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP")
    return "image/webp";
  if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  return null;
}

export type StoredReceipt = {
  storageProvider: "local" | "cloudinary";
  storageKey: string;
  warning?: string;
};

function localStorageRoot() {
  return path.resolve(process.cwd(), process.env.LOCAL_STORAGE_DIR || ".data/receipts");
}

export async function storeReceiptFile(input: {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  sha256: string;
}): Promise<StoredReceipt> {
  const extension = RECEIPT_MIME_EXTENSIONS[input.mimeType] ?? "bin";
  const key = `${new Date().getFullYear()}/${input.sha256.slice(0, 16)}-${crypto.randomUUID().slice(0, 8)}.${extension}`;

  if (process.env.RECEIPT_STORAGE === "cloudinary") {
    try {
      return await uploadToCloudinary(input.buffer, input.mimeType, key);
    } catch (error) {
      console.error("Cloudinary upload failed, falling back to local storage:", (error as Error).message);
      const local = await storeLocally(input.buffer, key);
      return {
        ...local,
        warning:
          "Cloud storage is unavailable right now. The receipt was stored locally and remains accessible to reviewers.",
      };
    }
  }

  return storeLocally(input.buffer, key);
}

async function storeLocally(buffer: Buffer, key: string): Promise<StoredReceipt> {
  const root = localStorageRoot();
  const target = path.join(root, key);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, buffer);
  return { storageProvider: "local", storageKey: key };
}

async function uploadToCloudinary(buffer: Buffer, mimeType: string, key: string): Promise<StoredReceipt> {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Cloudinary credentials are not configured.");
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const folder = process.env.CLOUDINARY_FOLDER || "verifund/receipts";
  const publicId = key.replace(/\.(jpg|png|webp|pdf)$/, "").replace(/\//g, "_");
  const signaturePayload = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash("sha1").update(signaturePayload).digest("hex");

  const resource = mimeType === "application/pdf" ? "raw" : "image";
  const extension = RECEIPT_MIME_EXTENSIONS[mimeType] ?? "bin";
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(buffer)], { type: mimeType }), `${publicId}.${extension}`);
  form.append("api_key", apiKey);
  form.append("timestamp", timestamp);
  form.append("folder", folder);
  form.append("public_id", publicId);
  form.append("signature", signature);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/${resource}/upload`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`Cloudinary rejected the upload (${response.status}).`);
  }
  const json = (await response.json()) as { secure_url?: string; public_id?: string };
  if (!json.secure_url || !json.public_id) throw new Error("Cloudinary response was incomplete.");
  return { storageProvider: "cloudinary", storageKey: json.public_id };
}

export async function readReceiptFile(receipt: {
  storageProvider: string;
  storageKey: string;
  mimeType?: string;
}): Promise<Buffer> {
  if (receipt.storageProvider === "cloudinary") {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    if (!cloudName) throw new Error("Cloudinary is not configured.");
    // PDFs are uploaded as raw resources; images as image resources.
    const resource = receipt.mimeType === "application/pdf" ? "raw" : "image";
    const url = `https://res.cloudinary.com/${cloudName}/${resource}/upload/${receipt.storageKey}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error("Receipt file could not be downloaded.");
    return Buffer.from(await response.arrayBuffer());
  }

  const root = localStorageRoot();
  const target = path.join(root, receipt.storageKey);
  if (!target.startsWith(root)) throw new Error("Invalid receipt storage key.");
  return fs.readFile(target);
}
