/**
 * reportSummary.ts
 * One-line, human-readable summary of a SanitizationReport.
 * Counts only: it never echoes any removed secret or URL part.
 */

import type { SanitizationReport } from '../types/bios'

export function summarizeReport(report: SanitizationReport): string {
  if (!report.modified) return 'Nothing needed cleaning.'

  const count = (...kinds: string[]) =>
    report.modifications.filter((m) => kinds.includes(m.kind)).length

  const secrets = count('secret_pattern')
  const urls = count('url_userinfo', 'url_query', 'url_fragment')
  const unsafe = count('unsafe_scheme')
  const launch = count('launch_cmd_stripped')

  const parts: string[] = []
  if (secrets > 0) parts.push(`${secrets} field${secrets === 1 ? '' : 's'} with secrets redacted`)
  if (urls > 0) parts.push(`${urls} URL cleanup${urls === 1 ? '' : 's'}`)
  if (unsafe > 0) parts.push(`${unsafe} unsafe link${unsafe === 1 ? '' : 's'} removed`)
  if (launch > 0) parts.push(`${launch} launch command${launch === 1 ? '' : 's'} stripped`)
  return parts.join(', ')
}
