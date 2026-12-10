//keeps secrets out of what a run prints and keeps: the pipeline's own keys, sign-in tokens and cookie or authorization
//headers are replaced wherever they appear. with no argument it filters its input to its output (run.sh pipes every
//step through it); with a folder it rewrites the text files of that folder in place (the results before upload)
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const secrets = ['EBRU_E2E_KEY', 'KALEMSIM_KEY', 'BROWSERSTACK_ACCESS_KEY']
  .map((name) => process.env[name] ?? '')
  .filter((value) => value.length >= 8);

export function redact(text: string): string {
  let out = text;
  for (const value of secrets) out = out.split(value).join('[secret]');
  for (const value of secrets) out = out.split(encodeURIComponent(value)).join('[secret]');
  return out
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[token]')
    .replace(/\b(cookie|set-cookie|authorization)(\s*[:=]\s*)[^\n"]*/gi, '$1$2[hidden]')
    .replace(/(__Secure-ebru-(?:access|refresh)=)[^;\s"]+/g, '$1[hidden]');
}

function rewrite(folder: string) {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) {
      rewrite(path);
    } else if (/\.(json|xml|md|txt|jsonl|log)$/.test(name)) {
      const text = readFileSync(path, 'utf8');
      const clean = redact(text);
      if (clean !== text) writeFileSync(path, clean);
    }
  }
}

if (process.argv[2]) {
  rewrite(process.argv[2]);
} else {
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) process.stdout.write(redact(line) + '\n');
}
