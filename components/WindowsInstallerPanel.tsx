'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileText,
  Package,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  formatFileSizeBytes,
  getClientReleaseInfo,
  type ReleaseInfo,
} from '@/lib/release/manifest';

interface WindowsInstallerPanelProps {
  compact?: boolean;
}

export default function WindowsInstallerPanel({ compact = false }: WindowsInstallerPanelProps) {
  const [release, setRelease] = useState<ReleaseInfo>(() => getClientReleaseInfo());
  const [showNotes, setShowNotes] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/release/latest', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: ReleaseInfo | null) => {
        if (active && json) setRelease(json);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleCopySha = async () => {
    if (!release.expectedSha256) return;
    try {
      await navigator.clipboard.writeText(release.expectedSha256);
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      setCopiedHash(false);
    }
  };

  return (
    <section className="rounded-lg border border-[#1E2836] bg-[#0F141C]">
      <div
        className={`flex flex-col gap-4 ${compact ? 'p-4' : 'p-5'} lg:flex-row lg:items-center lg:justify-between`}
      >
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-mono font-semibold text-[#EEF2F7]">
              v{release.appVersion}
            </span>
            <span className="text-[#6C7B8F]">{release.architecture}</span>
            {release.sizeLabel && (
              <span className="font-mono text-[#98A6B8]">{release.sizeLabel}</span>
            )}
            <span
              className={`inline-flex items-center gap-1 ${
                release.signed ? 'text-[#10B981]' : 'text-[#98A6B8]'
              }`}
            >
              {release.signed ? (
                <ShieldCheck className="h-3.5 w-3.5" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              {release.signed ? 'Authenticode signed' : 'Unsigned build'}
            </span>
          </div>
          <h2 className="text-base font-semibold text-[#EEF2F7]">
            Windows 11 Desktop Distribution
          </h2>
          <p className="text-xs text-[#98A6B8]">
            {release.published
              ? `Official NSIS installer (${release.installerFilename}) · ${release.minimumWindows}.`
              : release.unavailableReason}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {release.published && release.installerUrl ? (
            <a
              href={release.installerUrl}
              download={release.installerFilename}
              className="inline-flex items-center gap-2 rounded-md bg-[#10B981] px-4 py-2.5 text-xs font-semibold text-[#06110D] transition-colors hover:bg-[#34D399] whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              DOWNLOAD INSTALLER (.EXE)
            </a>
          ) : (
            <button
              type="button"
              disabled
              title="No published Windows installer URL configured yet."
              className="inline-flex cursor-not-allowed items-center gap-2 rounded-md border border-[#2B394D] bg-[#141B26] px-4 py-2.5 text-xs font-semibold text-[#6C7B8F] whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              DOWNLOAD INSTALLER (.EXE)
            </button>
          )}

          {release.portableUrl ? (
            <a
              href={release.portableUrl}
              download={release.portableFilename}
              className="inline-flex items-center gap-2 rounded-md border border-[#22D3EE]/50 bg-[#22D3EE]/10 px-3.5 py-2.5 text-xs font-semibold text-[#22D3EE] transition-colors hover:bg-[#22D3EE]/20 whitespace-nowrap shrink-0"
            >
              <Package className="h-3.5 w-3.5" />
              PORTABLE (.ZIP)
            </a>
          ) : (
            <button
              type="button"
              disabled
              title="Portable ZIP package is not published yet."
              className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#141B26] px-3.5 py-2.5 text-xs font-semibold text-[#6C7B8F] whitespace-nowrap shrink-0"
            >
              <Package className="h-3.5 w-3.5" />
              PORTABLE (.ZIP)
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowNotes((v) => !v)}
            aria-expanded={showNotes}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#080B10] px-3.5 py-2.5 text-xs font-medium text-[#EEF2F7] transition-colors hover:border-[#22D3EE] whitespace-nowrap shrink-0"
          >
            <FileText className="h-3.5 w-3.5" />
            VIEW RELEASE NOTES
            {showNotes ? (
              <ChevronUp className="h-3.5 w-3.5 text-[#98A6B8]" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-[#98A6B8]" />
            )}
          </button>
        </div>
      </div>

      {showNotes && (
        <div className="space-y-4 border-t border-[#1E2836] bg-[#0B0F16] p-5 text-xs">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <p className="text-[#6C7B8F]">Minimum Requirements</p>
              <p className="mt-1 text-[#EEF2F7]">{release.minimumWindows}</p>
            </div>
            <div>
              <p className="text-[#6C7B8F]">Build Pipeline</p>
              <p className="mt-1 font-mono text-[#22D3EE]">{release.workflowPath}</p>
            </div>
            <div>
              <p className="text-[#6C7B8F]">Portable Size</p>
              <p className="mt-1 font-mono text-[#EEF2F7]">
                {formatFileSizeBytes(release.portableSizeBytes) || 'Not published yet'}
              </p>
            </div>
          </div>

          <div className="border-t border-[#1E2836] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-[#EEF2F7]">
                Installer Integrity (SHA-256 Checksum)
              </p>
              {release.expectedSha256 && (
                <button
                  type="button"
                  onClick={() => void handleCopySha()}
                  className="inline-flex items-center gap-1 rounded border border-[#2B394D] px-2 py-1 font-mono text-[11px] text-[#22D3EE] hover:border-[#22D3EE]"
                >
                  {copiedHash ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedHash ? 'Copied' : 'Copy SHA-256'}
                </button>
              )}
            </div>
            <p className="mt-1.5 break-all font-mono text-[11px] text-[#98A6B8]">
              {release.expectedSha256 ||
                (release.checksumUrl
                  ? `Available at ${release.checksumUrl}`
                  : 'Not published yet — verify after downloading via PowerShell: Get-FileHash -Algorithm SHA256 Project-Cortex-Setup-x64.exe')}
            </p>
            {release.portableSha256 && (
              <p className="mt-1 break-all font-mono text-[11px] text-[#98A6B8]">
                Portable ZIP SHA-256: {release.portableSha256}
              </p>
            )}
            <p className="mt-1 text-[11px] text-[#6C7B8F]">
              Checksum verification confirms file integrity against the published build hash. Authenticode signature verification ({release.signed ? 'signed' : 'unsigned'}) separately confirms publisher identity in Windows SmartScreen.
            </p>
          </div>

          <div className="border-t border-[#1E2836] pt-3">
            <p className="mb-2 font-semibold text-[#EEF2F7]">
              Project Cortex v{release.appVersion} Release Notes
            </p>
            <ul className="space-y-1.5 text-[#98A6B8]">
              {release.releaseNotes.map((note) => (
                <li key={note} className="flex gap-2">
                  <span className="text-[#22D3EE]">·</span>
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          </div>

          <p className="border-t border-[#1E2836] pt-3 text-[11px] text-[#6C7B8F]">
            Downloaded files are never executed automatically. Windows retains full control over installation authorization and SmartScreen prompts.
          </p>
        </div>
      )}
    </section>
  );
}
