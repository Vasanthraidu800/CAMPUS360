import { useEffect, useState } from "react";
import { AlertTriangle, Download, FileText } from "lucide-react";

import { downloadAuthenticatedFile, getStoredToken } from "../../services/api";
import { Button, Spinner } from "../ui";

const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");

interface CertificateFilePreviewProps {
  certificateId: string;
  filename: string;
  contentType: string;
}

export function CertificateFilePreview({
  certificateId,
  filename,
  contentType,
}: CertificateFilePreviewProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);

    const token = getStoredToken();
    fetch(`${API_BASE}/api/certificates/${certificateId}/file`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then(async (resp) => {
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
        }
        return resp.blob();
      })
      .then((blob) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobUrl(createdUrl);
      })
      .catch(() => {
        if (active) setError("Could not load secure certificate preview.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [certificateId]);

  const handleDownload = () => {
    void downloadAuthenticatedFile(`/api/certificates/${certificateId}/file`, filename);
  };

  if (loading) {
    return (
      <div className="flex h-72 items-center justify-center rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC]">
        <Spinner size="md" />
      </div>
    );
  }

  if (error || !blobUrl) {
    return (
      <div className="flex h-56 flex-col items-center justify-center gap-2 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-center">
        <AlertTriangle className="h-6 w-6 text-[#DC2626]" />
        <p className="text-xs font-medium text-[#991B1B]">
          {error || "Preview unavailable."}
        </p>
      </div>
    );
  }

  const isPdf = contentType === "application/pdf";
  const isImage = contentType.startsWith("image/");

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] truncate">
          <FileText className="h-3.5 w-3.5 text-[#1D4ED8] shrink-0" />
          <span className="truncate">{filename}</span>
        </span>
        <Button variant="ghost" className="px-2.5 py-1 text-xs" onClick={handleDownload}>
          <Download className="h-3.5 w-3.5" />
          <span>Download</span>
        </Button>
      </div>
      <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC]">
        {isPdf ? (
          <iframe
            src={blobUrl}
            title={filename}
            className="h-[380px] w-full bg-white"
          />
        ) : isImage ? (
          <img
            src={blobUrl}
            alt={filename}
            className="max-h-[380px] w-full object-contain bg-white"
          />
        ) : (
          <div className="p-6 text-center text-xs text-[#64748B]">
            Inline preview unsupported for this file type. Use Download above.
          </div>
        )}
      </div>
    </div>
  );
}
