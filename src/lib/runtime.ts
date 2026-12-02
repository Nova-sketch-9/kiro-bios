/**
 * runtime.ts
 * Unified dual-target adapter: Tauri v2 native shell ↔ web browser.
 *
 * Rules enforced by steering/tech.md:
 *   - This is the ONLY file that may import from @tauri-apps/api.
 *   - All React components and store code must call these helpers instead.
 *   - Every helper has a full browser fallback so the Vercel deploy works
 *     identically for judges without a Rust binary.
 */

// ---------------------------------------------------------------------------
// Tauri detection
// ---------------------------------------------------------------------------

/**
 * Returns true when the page is running inside a Tauri v2 WebView shell.
 * Uses the official @tauri-apps/api/core detection (checks __TAURI_INTERNALS__).
 * Falls back to false on any error so the web build never breaks.
 */
export function isTauri(): boolean {
  try {
    // The global is injected by the Tauri runtime before the page loads.
    return typeof window !== 'undefined' &&
      typeof (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ !== 'undefined'
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Lazy Tauri invoke — imported only at call-time to keep browser bundle clean
// ---------------------------------------------------------------------------

type TauriInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>

let _invoke: TauriInvoke | null = null

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!_invoke) {
    // Dynamic import keeps @tauri-apps/api out of the browser critical path.
    // Vite tree-shakes it when isTauri() is never true.
    const mod = await import('@tauri-apps/api/core')
    _invoke = mod.invoke as TauriInvoke
  }
  return _invoke(cmd, args) as Promise<T>
}

// ---------------------------------------------------------------------------
// Telemetry
// ---------------------------------------------------------------------------

export interface TelemetrySnapshot {
  cpuUsage: number       // 0–100 %
  memoryUsedPct: number  // 0–100 %
  osName: string
  isSandbox: boolean     // true in browser/web mode
}

/** Browser session memory stats using the Performance API (best-effort). */
function browserTelemetry(): TelemetrySnapshot {
  let memPct = 0
  if ('memory' in performance) {
    const mem = (performance as unknown as { memory: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory
    if (mem.jsHeapSizeLimit > 0) {
      memPct = Math.round((mem.usedJSHeapSize / mem.jsHeapSizeLimit) * 100)
    }
  }
  return {
    cpuUsage: 0,           // Not available in browser
    memoryUsedPct: memPct,
    osName: navigator.platform || 'Web Browser',
    isSandbox: true,
  }
}

export async function getTelemetry(): Promise<TelemetrySnapshot> {
  if (isTauri()) {
    try {
      const snap = await tauriInvoke<{ cpuUsage: number; memoryUsedPct: number; osName: string }>(
        'get_system_telemetry',
      )
      return { ...snap, isSandbox: false }
    } catch {
      // Fallback to browser stats if Tauri command fails
    }
  }
  return browserTelemetry()
}

// ---------------------------------------------------------------------------
// App launcher
// ---------------------------------------------------------------------------

/** Map of allowlisted app IDs to browser fallback URLs. */
const WEB_FALLBACK_URLS: Record<string, string> = {
  vscode:   'https://vscode.dev',
  terminal: 'https://www.google.com/search?q=open+terminal',
  steam:    'https://store.steampowered.com',
  browser:  '', // opens first saved link instead
}

/**
 * Launch the cartridge's configured desktop app (Tauri) or open the first
 * saved link in a new tab (browser fallback).
 */
export async function launchCartridgeApp(
  localLaunchCmd: string | undefined,
  savedLinks: { label: string; url: string }[],
): Promise<void> {
  if (isTauri() && localLaunchCmd) {
    try {
      await tauriInvoke('launch_desktop_app', { appId: localLaunchCmd })
      return
    } catch {
      // Fall through to browser fallback
    }
  }

  // Browser fallback: open the first saved link or the mapped URL
  const fallbackUrl = localLaunchCmd
    ? (WEB_FALLBACK_URLS[localLaunchCmd] ?? '')
    : ''
  const target = fallbackUrl || savedLinks[0]?.url || ''
  if (target) {
    window.open(target, '_blank', 'noopener,noreferrer')
  }
}

// ---------------------------------------------------------------------------
// Memory card file I/O
// ---------------------------------------------------------------------------

/**
 * Export a .kiromc snapshot.
 * - Tauri: writes to the OS app-data memory_cards/ directory.
 * - Browser: triggers a file download.
 */
export async function exportMemoryCardFile(
  filename: string,
  jsonPayload: string,
): Promise<void> {
  if (isTauri()) {
    try {
      await tauriInvoke('write_memory_card', { filename, jsonPayload })
      return
    } catch {
      // Fall through to download
    }
  }

  // Browser: download as a .kiromc file
  const blob = new Blob([jsonPayload], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename.endsWith('.kiromc') ? filename : `${filename}.kiromc`
  document.body.appendChild(a)
  a.click()
  setTimeout(() => {
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }, 100)
}

/**
 * List saved .kiromc snapshots.
 * - Tauri: reads from the OS memory_cards/ directory.
 * - Browser: returns an empty list (browser uses drag-drop import instead).
 */
export async function listMemoryCards(): Promise<string[]> {
  if (isTauri()) {
    try {
      return await tauriInvoke<string[]>('list_memory_cards')
    } catch {
      return []
    }
  }
  return []
}

/**
 * Read a file from the user's filesystem via the browser File API.
 * Pass the File object obtained from an <input type="file"> or drag-drop event.
 */
export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = (e) => resolve(e.target?.result as string ?? '')
    reader.onerror = reject
    reader.readAsText(file)
  })
}
