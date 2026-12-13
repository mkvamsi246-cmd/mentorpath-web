"use client";

import { useEffect, useState } from "react";
import { ResourcePreviewResult } from "../lib/vault-files";

interface ResourceViewerModalProps {
  loading: boolean;
  preview: ResourcePreviewResult | null;
  error?: string;
  onClose: () => void;
}

/**
 * Displays uploaded PDFs (with inline preview, download, and open-in-tab) and
 * text articles / uploaded .txt/.md files cleanly across Admin, Mentor, and Learner portals.
 */
export default function ResourceViewerModal({
  loading,
  preview,
  error,
  onClose,
}: ResourceViewerModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    return () => {
      if (preview?.kind === "pdf") {
        URL.revokeObjectURL(preview.objectUrl);
      }
    };
  }, [preview]);

  if (!loading && !preview && !error) return null;

  const title = preview?.title ?? "Resource";

  function downloadText(text: string, fileName?: string) {
    const safeName = fileName || `${title.replace(/[^a-z0-9-_]+/gi, "_")}.txt`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = safeName;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div onClick={onClose} className="app-modal-backdrop" style={{ zIndex: 300 }}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="app-modal-panel"
        style={{
          maxWidth: preview?.kind === "pdf" ? "min(820px, calc(100vw - 24px))" : "min(660px, calc(100vw - 24px))",
          borderRadius: "var(--r)",
          border: "1px solid var(--g200)",
        }}
      >
        <div style={{ background: "var(--navy)", padding: "14px 18px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {title}
            </div>
            {preview && "fileName" in preview && preview.fileName && (
              <div style={{ fontSize: 12, color: "rgba(255,255,255,.65)", marginTop: 2 }}>
                {preview.fileName}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close resource viewer"
            style={{ background: "rgba(255,255,255,.12)", border: "none", borderRadius: 6, width: 32, height: 32, color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
          >
            <i className="ti ti-x" />
          </button>
        </div>

        <div style={{ padding: 18 }}>
          {loading ? (
            <div style={{ padding: 36, textAlign: "center", color: "var(--g400)", fontSize: 15 }}>
              Loading resource…
            </div>
          ) : error ? (
            <div style={{ padding: 20, background: "var(--rp)", border: "1px solid #fecaca", borderRadius: "var(--rs)", color: "var(--red)", fontSize: 14, fontWeight: 600 }}>
              {error}
            </div>
          ) : preview?.kind === "article" ? (
            <>
              <div
                style={{
                  background: "var(--g50)",
                  border: "1px solid var(--g200)",
                  borderRadius: "var(--rs)",
                  padding: "14px 16px",
                  fontSize: 15,
                  lineHeight: 1.7,
                  color: "var(--g900)",
                  whiteSpace: "pre-wrap",
                  maxHeight: "60dvh",
                  overflowY: "auto",
                }}
              >
                {preview.text}
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(preview.text);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  style={{ background: "var(--g100)", color: "var(--navy)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "6px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                >
                  <i className={`ti ${copied ? "ti-check" : "ti-copy"}`} />
                  {copied ? "Copied!" : "Copy Text"}
                </button>
                <button
                  type="button"
                  onClick={() => downloadText(preview.text, preview.fileName)}
                  style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "6px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                >
                  <i className="ti ti-download" />
                  Download .txt
                </button>
              </div>
            </>
          ) : preview?.kind === "pdf" ? (
            <>
              <div style={{ border: "1px solid var(--g200)", borderRadius: "var(--rs)", overflow: "hidden", background: "var(--g100)", height: "62dvh" }}>
                <embed
                  src={preview.objectUrl}
                  type="application/pdf"
                  style={{ width: "100%", height: "100%", border: "none", display: "block" }}
                />
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                <a
                  href={preview.objectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ background: "var(--gold)", color: "var(--navy)", borderRadius: "var(--rs)", padding: "7px 14px", fontSize: 13, fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 5 }}
                >
                  <i className="ti ti-external-link" />Open PDF in New Tab
                </a>
                <a
                  href={preview.objectUrl}
                  download={preview.fileName || "document.pdf"}
                  style={{ background: "var(--navy)", color: "#fff", borderRadius: "var(--rs)", padding: "7px 14px", fontSize: 13, fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 5 }}
                >
                  <i className="ti ti-download" />Download PDF
                </a>
              </div>
            </>
          ) : preview?.kind === "empty" ? (
            <div style={{ padding: 20, background: "var(--amp)", border: "1px solid #fcd34d", borderRadius: "var(--rs)", color: "var(--navy)", fontSize: 14 }}>
              {preview.message}
            </div>
          ) : null}
        </div>

        <div style={{ padding: "10px 18px", borderTop: "1px solid var(--g100)", display: "flex", justifyContent: "flex-end" }}>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "7px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
