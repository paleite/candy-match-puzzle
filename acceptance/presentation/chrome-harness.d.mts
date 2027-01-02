export function findChromeExecutable(): string | null

export function runBrowserHarness(
  url: string,
  options?: Readonly<{ chromePath?: string; timeoutMs?: number; windowSize?: Readonly<{ width: number; height: number }> }>,
): Promise<Readonly<{ available: boolean; status: string; text: string }>>
