import { v4 as uuidv4 } from "uuid";

import { detectImageMimeType } from "@/convex/id3";
import { MAX_IMAGE_UPLOAD_BYTES, MAX_IMAGE_UPLOAD_LABEL } from "@/convex/uploadLimits";

// Client-side checks give instant feedback; the server re-checks everything
// (convex/files.ts:confirmImageUpload), so these are not a security boundary.
export const validateImageFile = (file: Blob): string | null => {
  if (!file.type.startsWith("image/")) return "Please choose an image file";
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) return `Image must be ${MAX_IMAGE_UPLOAD_LABEL} or smaller`;
  return null;
};

// Checks the final file that will be uploaded (after any JPEG conversion).
export const validateThumbnailForUpload = (file: File): string | null => {
  if (file.type !== "image/jpeg" && file.type !== "image/png") {
    return "This image format is not supported. Please use JPEG or PNG";
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) return `Image must be ${MAX_IMAGE_UPLOAD_LABEL} or smaller`;
  return null;
};

const JPEG_QUALITY = 0.92;
const FALLBACK_SIZE = 1080; // for images without intrinsic size (e.g. some SVGs)

const loadImage = (blob: Blob) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new window.Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image"));
    };
    img.src = url;
  });

const toJpeg = async (blob: Blob): Promise<Blob> => {
  const img = await loadImage(blob);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth || FALLBACK_SIZE;
  canvas.height = img.naturalHeight || FALLBACK_SIZE;

  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not supported");

  // JPEG has no transparency: paint a white background first.
  context.fillStyle = "#FFFFFF";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(img, 0, 0, canvas.width, canvas.height);

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (jpeg) => (jpeg ? resolve(jpeg) : reject(new Error("JPEG encoding failed"))),
      "image/jpeg",
      JPEG_QUALITY
    )
  );
};

// Ensures a thumbnail is stored as JPEG or PNG with the correct content type.
// Other formats (WebP, GIF, SVG, ...) are converted to JPEG, because podcast and
// music apps only display JPEG/PNG cover art in downloaded MP3 files.
export const normalizeThumbnail = async (blob: Blob): Promise<File> => {
  const header = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  const mimeType = detectImageMimeType(header);
  const name = `thumbnail-${uuidv4()}`;

  if (mimeType) {
    return new File([blob], `${name}.${mimeType === "image/png" ? "png" : "jpg"}`, {
      type: mimeType,
    });
  }

  try {
    return new File([await toJpeg(blob)], `${name}.jpg`, { type: "image/jpeg" });
  } catch (error) {
    // Return the original if the browser cannot convert it; validateThumbnailForUpload
    // then rejects it with a clear message (the server only accepts JPEG/PNG).
    console.warn("Thumbnail conversion failed", error);
    return new File([blob], name, { type: blob.type || "application/octet-stream" });
  }
};
