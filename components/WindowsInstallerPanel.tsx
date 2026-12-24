'use client';

import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { getClientReleaseInfo } from '@/lib/release/manifest';

interface WindowsInstallerPanelProps {
  compact?: boolean;
}

export default function WindowsInstallerPanel({ compact = false }: WindowsInstallerPanelProps) {
  const release = getClientReleaseInfo();
  const [showNotes, setShowNotes] = useState(false);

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
              ? `Official NSIS installer (${release.installerFilename}) · ${release.minimumWindows}. Large models and Python environments are installed separately inside Setup Center.`
              : release.unavailableReason}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {release.published && release.installerUrl ? (
            <a
              href={release.installerUrl}
              download={release.installerFilename}
              className="inline-flex items-center gap-2 rounded-md bg-[#10B981] px-4 py-2.5 text-xs font-semibold text-[#06110D] transition-colors hover:bg-[#34D399] whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              DOWNLOAD PROJECT CORTEX FOR WINDOWS
            </a>
          ) : (
            <button
              type="button"
              disabled
              title="No published Windows installer URL configured yet."
              className="inline-flex cursor-not-allowed items-center gap-2 rounded-md border border-[#2B394D] bg-[#141B26] px-4 py-2.5 text-xs font-semibold text-[#6C7B8F] whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              DOWNLOAD PROJECT CORTEX FOR WINDOWS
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
              <p className="text-[#6C7B8F]">SHA-256 Verification</p>
              <p className="mt-1 font-mono text-[#EEF2F7]">
                {release.expectedSha256
                  ? `${release.expectedSha256.slice(0, 16)}…`
                  : release.checksumUrl
                    ? 'Published in SHA256SUMS.txt'
                    : 'Not published yet'}
              </p>
            </div>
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
            Downloaded installers are never executed automatically. Windows retains full control over installation authorization and SmartScreen security prompts.
          </p>
        </div>
      )}
    </section>
  );
}
