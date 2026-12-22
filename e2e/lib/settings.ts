import type { PlaywrightTestConfig } from '@playwright/test';

// shared playwright config; traces off so cookies/keys aren't saved
// action/nav timeouts stay under browserstack's 90s idle cutoff
export function shared(name: string): PlaywrightTestConfig {
  return {
    timeout: 120_000,
    expect: { timeout: 20_000 },
    fullyParallel: false,
    retries: 1,
    reporter: [['list'], ['json', { outputFile: `results/${name}.json` }], ['junit', { outputFile: `results/${name}.xml` }]],
    outputDir: `results/${name}-artifacts`,
    use: { trace: 'off', screenshot: 'only-on-failure', locale: 'en-GB', actionTimeout: 30_000, navigationTimeout: 60_000 },
  };
}
