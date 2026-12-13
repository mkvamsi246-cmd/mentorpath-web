import { doc, getDoc } from "firebase/firestore";
import { db } from "./firebase";

// Kept under Firestore's 1 MiB document limit after base64 expansion (~33%)
export const MAX_PDF_UPLOAD_BYTES = 700 * 1024;
export const MAX_TEXT_UPLOAD_BYTES = 500 * 1024;

export interface ResourcePreviewTarget {
  id: string;
  vaultId?: string;
  title: string;
  type: string;
  url?: string;
  articleContent?: string;
  hasUploadedFile?: boolean;
  fileName?: string;
}

export type ResourcePreviewResult =
  | { kind: "article"; title: string; text: string; fileName?: string }
  | { kind: "pdf"; title: string; objectUrl: string; fileName?: string }
  | { kind: "url"; title: string; url: string }
  | { kind: "empty"; title: string; message: string };

export function formatFileBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read file."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

export function dataUrlToObjectUrl(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) throw new Error("Invalid file data.");
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/data:([^;]+)/i);
  const mime = mimeMatch ? mimeMatch[1] : "application/pdf";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mime });
  return URL.createObjectURL(blob);
}

/**
 * Resolves the viewable content (uploaded PDF blob URL, external URL, or text article)
 * from either inline item fields or Cloud Firestore `vault` / `vaultFiles`.
 */
export async function loadResourcePreview(item: ResourcePreviewTarget): Promise<ResourcePreviewResult> {
  const candidateIds = Array.from(
    new Set([item.vaultId, item.id].filter((x): x is string => Boolean(x)))
  );

  if (item.type === "article") {
    let text = item.articleContent?.trim() ?? "";
    let fileName = item.fileName;
    if (!text) {
      for (const vid of candidateIds) {
        const snap = await getDoc(doc(db, "vault", vid));
        if (snap.exists()) {
          const data = snap.data() as Record<string, unknown>;
          if (typeof data.articleContent === "string" && data.articleContent.trim()) {
            text = data.articleContent.trim();
            if (!fileName && typeof data.fileName === "string") fileName = data.fileName;
            break;
          }
        }
      }
    }
    if (!text) {
      return { kind: "empty", title: item.title, message: "No text content has been added to this article yet." };
    }
    return { kind: "article", title: item.title, text, fileName };
  }

  if (item.type === "pdf") {
    for (const vid of candidateIds) {
      const fileSnap = await getDoc(doc(db, "vaultFiles", vid));
      if (fileSnap.exists()) {
        const data = fileSnap.data() as Record<string, unknown>;
        if (typeof data.dataUrl === "string" && data.dataUrl.startsWith("data:")) {
          const objectUrl = dataUrlToObjectUrl(data.dataUrl);
          const fileName =
            (typeof data.fileName === "string" && data.fileName) ||
            item.fileName ||
            `${item.title.replace(/[^a-z0-9-_]+/gi, "_")}.pdf`;
          return { kind: "pdf", title: item.title, objectUrl, fileName };
        }
      }
    }
    if (item.url && /^https?:\/\//i.test(item.url)) {
      return { kind: "url", title: item.title, url: item.url };
    }
    return { kind: "empty", title: item.title, message: "No PDF file or URL has been attached to this item yet." };
  }

  if (item.url && /^https?:\/\//i.test(item.url)) {
    return { kind: "url", title: item.title, url: item.url };
  }
  return { kind: "empty", title: item.title, message: "No link available for this resource." };
}
