import type { PlaywrightTestConfig } from '@playwright/test';

//what the api and ui runs share; each writes its report under results/<name>. no traces: they keep every request's
//headers, sign-in cookies and the run's key among them; a failure keeps its screenshot and page snapshot instead
export function shared(name: string): PlaywrightTestConfig {
  return {
    timeout: 120_000,
    expect: { timeout: 20_000 },
    fullyParallel: false,
    retries: 1,
    reporter: [['list'], ['json', { outputFile: `results/${name}.json` }], ['junit', { outputFile: `results/${name}.xml` }]],
    outputDir: `results/${name}-artifacts`,
    use: { trace: 'off', screenshot: 'only-on-failure', locale: 'en-GB' },
  };
}
