export function findChromeExecutable(): string | null

export function runBrowserHarness(
  url: string,
  options?: Readonly<{ chromePath?: string; timeoutMs?: number }>,
): Promise<Readonly<{ available: boolean; status: string; text: string }>>
