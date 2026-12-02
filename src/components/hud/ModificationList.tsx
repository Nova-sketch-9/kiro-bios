/**
 * ModificationList.tsx
 * Renders SanitizationModification entries: where (cartridge + field), what kind,
 * and the report's own summary. The summaries are written by the sanitizer and never
 * contain a removed secret or URL part, so this list is safe to show as is.
 */

import type { SanitizationKind, SanitizationModification } from '../../types/bios'

const KIND_LABEL: Record<SanitizationKind, string> = {
  secret_pattern: 'Secret redacted',
  url_userinfo: 'URL credentials',
  url_query: 'URL query',
  url_fragment: 'URL fragment',
  unsafe_scheme: 'Link removed',
  launch_cmd_stripped: 'Launch command',
}

const KIND_TONE: Record<SanitizationKind, string> = {
  secret_pattern: 'border-[#FF6B60]/60 text-[#FFB1AA]',
  url_userinfo: 'border-amber-300/60 text-amber-100',
  url_query: 'border-amber-300/60 text-amber-100',
  url_fragment: 'border-amber-300/60 text-amber-100',
  unsafe_scheme: 'border-[#FF6B60]/60 text-[#FFB1AA]',
  launch_cmd_stripped: 'border-sky-300/60 text-sky-100',
}

interface Props {
  modifications: SanitizationModification[]
  /** Show at most this many rows, then "+N more". */
  max?: number
}

export function ModificationList({ modifications, max }: Props) {
  const shown = max === undefined ? modifications : modifications.slice(0, max)
  const hidden = modifications.length - shown.length

  return (
    <div className="flex flex-col gap-1.5">
      <ul className="flex flex-col gap-1.5">
        {shown.map((m, i) => (
          <li
            key={`${m.cartridgeId}:${m.field}:${m.kind}:${i}`}
            className="flex flex-col gap-1 border border-sky-300/20 bg-black/30 px-3 py-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`border px-1.5 py-px font-sans text-[10px] font-semibold uppercase tracking-widest ${KIND_TONE[m.kind]}`}
              >
                {KIND_LABEL[m.kind]}
              </span>
              <span className="text-[10px] text-sky-200/80" style={{ fontFamily: '"JetBrains Mono", monospace' }}>
                {m.cartridgeId} / {m.field}
              </span>
            </div>
            <span className="font-sans text-xs leading-snug text-white/85">{m.summary}</span>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <p className="font-sans text-[11px] text-sky-200/70">+{hidden} more change{hidden === 1 ? '' : 's'}</p>
      )}
    </div>
  )
}
