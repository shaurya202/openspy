"use client";

import type { LoggerMessage, Page, Worker } from "tesseract.js";

/**
 * On-device signage OCR. The image never leaves the browser; only the
 * recognized text is sent to the OSM grounding endpoint.
 */

export interface OcrReading {
  text: string;
  confidence: number;
}

const OCR_TIMEOUT_MS = 20_000;
const MIN_LINE_CONFIDENCE = 55;

/**
 * Drops low-confidence OCR hallucinations (e.g. foliage, water ripples, clouds)
 * while preserving real sign lines.
 */
export function extractConfidentText(
  data: Pick<Page, "text" | "confidence" | "blocks">
): string | null {
  if (data.blocks && data.blocks.length > 0) {
    const kept: string[] = [];
    for (const block of data.blocks) {
      for (const paragraph of block.paragraphs ?? []) {
        for (const line of paragraph.lines ?? []) {
          const text = line.text?.trim();
          if (!text || line.confidence < MIN_LINE_CONFIDENCE) continue;
          const hasConfidentWord = line.words?.some(
            (w) =>
              w.confidence >= MIN_LINE_CONFIDENCE && w.text.trim().length >= 2
          );
          if (hasConfidentWord) kept.push(text);
        }
      }
    }
    const joined = kept.join("\n").trim();
    return joined || null;
  }

  if ((data.confidence ?? 0) < MIN_LINE_CONFIDENCE) return null;
  return data.text?.trim() || null;
}

let workerPromise: Promise<Worker> | null = null;
let progressListener: ((progress: number) => void) | null = null;

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = import("tesseract.js")
      .then(({ createWorker }) =>
        createWorker("eng", 1, {
          logger: (m: LoggerMessage) => {
            if (m.status === "recognizing text") {
              progressListener?.(m.progress);
            }
          },
        })
      )
      .catch((err) => {
        workerPromise = null;
        throw err;
      });
  }
  return workerPromise;
}

export async function readSignage(
  image: string,
  onProgress?: (progress: number) => void
): Promise<OcrReading | null> {
  progressListener = onProgress ?? null;
  let worker: Worker | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    worker = await getWorker();
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("OCR timed out.")), OCR_TIMEOUT_MS);
    });
    const result = await Promise.race([
      worker.recognize(image, {}, { text: true, blocks: true }),
      timeout,
    ]);
    const text = extractConfidentText(result.data);
    if (!text) return null;
    return { text, confidence: result.data.confidence ?? 0 };
  } catch {
    // Discard a failed or timed-out worker so the next scan starts clean.
    if (worker) {
      void worker.terminate().catch(() => {});
      workerPromise = null;
    }
    return null;
  } finally {
    if (timer) clearTimeout(timer);
    progressListener = null;
  }
}
