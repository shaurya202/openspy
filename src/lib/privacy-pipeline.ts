"use client";

import type { ExifMetadata, PrivacyReport } from "@/types/openspy";

const MAX_EDGE_PX = 1568;
const TARGET_MAX_BYTES = 345_000;

let faceDetectorPromise: Promise<
  import("@mediapipe/tasks-vision").FaceDetector | null
> | null = null;

async function getFaceDetector(): Promise<
  import("@mediapipe/tasks-vision").FaceDetector | null
> {
  if (faceDetectorPromise) return faceDetectorPromise;

  faceDetectorPromise = (async () => {
    try {
      const vision = await import("@mediapipe/tasks-vision");
      const fileset = await vision.FilesetResolver.forVisionTasks(
        "/mediapipe/wasm"
      );
      const detector = await vision.FaceDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: "/mediapipe/blaze_face_short_range.tflite",
        },
        runningMode: "IMAGE",
        minDetectionConfidence: 0.42,
      });
      return detector;
    } catch {
      faceDetectorPromise = null;
      return null;
    }
  })();

  return faceDetectorPromise;
}

export function warmupFaceDetector(): void {
  void getFaceDetector();
}

export async function extractExifGps(file: File | Blob): Promise<ExifMetadata> {
  try {
    const exifr = await import("exifr");
    const [gps, meta] = await Promise.all([
      exifr.gps(file).catch(() => null),
      exifr
        .parse(file, {
          pick: [
            "Make",
            "Model",
            "DateTimeOriginal",
            "GPSAltitude",
            "GPSImgDirection",
          ],
        })
        .catch(() => null),
    ]);

    if (
      gps &&
      typeof gps.latitude === "number" &&
      typeof gps.longitude === "number" &&
      Number.isFinite(gps.latitude) &&
      Number.isFinite(gps.longitude)
    ) {
      return {
        hasGps: true,
        lat: gps.latitude,
        lng: gps.longitude,
        altitude:
          typeof meta?.GPSAltitude === "number" ? meta.GPSAltitude : undefined,
        cameraMake: typeof meta?.Make === "string" ? meta.Make : undefined,
        cameraModel: typeof meta?.Model === "string" ? meta.Model : undefined,
        takenAt:
          meta?.DateTimeOriginal instanceof Date
            ? meta.DateTimeOriginal.toISOString()
            : typeof meta?.DateTimeOriginal === "string"
              ? meta.DateTimeOriginal
              : undefined,
        headingDeg:
          typeof meta?.GPSImgDirection === "number"
            ? meta.GPSImgDirection
            : undefined,
      };
    }

    return { hasGps: false };
  } catch {
    return { hasGps: false };
  }
}

export interface ProcessedImagePayload {
  dataUrl: string;
  base64: string;
  thumbnailDataUrl: string;
  privacy: PrivacyReport;
}

function loadImageFromFile(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function computeTargetDimensions(w: number, h: number): { w: number; h: number } {
  const longest = Math.max(w, h);
  if (longest <= MAX_EDGE_PX) return { w, h };
  const scale = MAX_EDGE_PX / longest;
  return {
    w: Math.max(1, Math.round(w * scale)),
    h: Math.max(1, Math.round(h * scale)),
  };
}

function base64ByteSize(dataUrl: string): number {
  const b64 = dataUrl.split(",")[1] ?? "";
  return Math.floor((b64.length * 3) / 4);
}

/**
 * Downscales to <=1568px longest edge, runs local MediaPipe FaceDetector to
 * privacy-blur detected faces on canvas, and encodes JPEG <350 KB.
 */
export async function processImageForRecon(
  input: File | HTMLVideoElement,
  sourceKind: PrivacyReport["sourceKind"]
): Promise<ProcessedImagePayload> {
  let originalWidth = 0;
  let originalHeight = 0;
  let drawable: HTMLImageElement | HTMLVideoElement;

  if (input instanceof HTMLVideoElement) {
    drawable = input;
    originalWidth = input.videoWidth || 1280;
    originalHeight = input.videoHeight || 720;
  } else {
    const img = await loadImageFromFile(input);
    drawable = img;
    originalWidth = img.naturalWidth || img.width;
    originalHeight = img.naturalHeight || img.height;
  }

  const target = computeTargetDimensions(originalWidth, originalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = target.w;
  canvas.height = target.h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable.");
  }

  ctx.drawImage(drawable, 0, 0, target.w, target.h);

  // Client-side face privacy blur via MediaPipe FaceDetector (4000ms timeout guard)
  let facesDetected = 0;
  let faceDetectorAvailable = false;

  const detector = await Promise.race([
    getFaceDetector(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
  ]);
  if (detector) {
    faceDetectorAvailable = true;
    try {
      const result = detector.detect(canvas);
      const detections = result.detections ?? [];
      facesDetected = detections.length;

      if (facesDetected > 0) {
        // Keep an unblurred copy offscreen to sample blurred patches cleanly
        const srcCopy = document.createElement("canvas");
        srcCopy.width = target.w;
        srcCopy.height = target.h;
        srcCopy.getContext("2d")?.drawImage(canvas, 0, 0);

        for (const det of detections) {
          const box = det.boundingBox;
          if (!box) continue;

          const padX = box.width * 0.18;
          const padY = box.height * 0.22;
          const x = Math.max(0, box.originX - padX);
          const y = Math.max(0, box.originY - padY);
          const bw = Math.min(target.w - x, box.width + padX * 2);
          const bh = Math.min(target.h - y, box.height + padY * 2);

          if (bw <= 2 || bh <= 2) continue;

          ctx.save();
          ctx.beginPath();
          ctx.ellipse(
            x + bw / 2,
            y + bh / 2,
            bw / 2,
            bh / 2,
            0,
            0,
            Math.PI * 2
          );
          ctx.clip();
          const blurRadius = Math.max(14, Math.round(Math.max(bw, bh) * 0.22));
          ctx.filter = `blur(${blurRadius}px)`;
          ctx.drawImage(srcCopy, 0, 0);
          // Subtle frosted privacy tint so blurred patch has crisp edge-free coverage
          ctx.filter = "none";
          ctx.fillStyle = "rgba(15, 23, 42, 0.14)";
          ctx.fillRect(x, y, bw, bh);
          ctx.restore();
        }
      }
    } catch {
      // Graceful fallback if detection throws on an unusual aspect ratio
    }
  }

  // Encode JPEG at 0.84 quality, stepping down gently if > 345 KB
  let quality = 0.84;
  let dataUrl = canvas.toDataURL("image/jpeg", quality);
  let bytes = base64ByteSize(dataUrl);

  while (bytes > TARGET_MAX_BYTES && quality > 0.52) {
    quality -= 0.08;
    dataUrl = canvas.toDataURL("image/jpeg", quality);
    bytes = base64ByteSize(dataUrl);
  }

  // Create compact thumbnail for IndexedDB history
  const thumbMax = 360;
  const thumbScale = Math.min(1, thumbMax / Math.max(target.w, target.h));
  const thumbCanvas = document.createElement("canvas");
  thumbCanvas.width = Math.max(1, Math.round(target.w * thumbScale));
  thumbCanvas.height = Math.max(1, Math.round(target.h * thumbScale));
  thumbCanvas
    .getContext("2d")
    ?.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
  const thumbnailDataUrl = thumbCanvas.toDataURL("image/jpeg", 0.72);

  return {
    dataUrl,
    base64: dataUrl.split(",")[1] ?? "",
    thumbnailDataUrl,
    privacy: {
      facesDetected,
      facesBlurred: facesDetected > 0,
      faceDetectorAvailable,
      originalWidth,
      originalHeight,
      processedWidth: target.w,
      processedHeight: target.h,
      payloadBytes: bytes,
      sourceKind,
    },
  };
}
