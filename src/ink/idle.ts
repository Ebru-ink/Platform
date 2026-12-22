// idle task queue for background canvas and mesh setup
type Job = () => void;

const jobs: Job[] = [];
let running = false;

const idle = (f: () => void, patience = 3000) => {
  if ('requestIdleCallback' in window) window.requestIdleCallback(f, { timeout: patience });
  else setTimeout(f, 120);
};

function next() {
  const job = jobs.shift();
  if (!job) {
    running = false;
    return;
  }
  job();
  // yield between jobs to avoid long tasks
  setTimeout(() => idle(next), 60);
}

function start() {
  if (running) return;
  running = true;
  const go = () => setTimeout(() => idle(next), 900);
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
}

// enqueue an idle job (front if soon=true); returns cancel fn
export function whenIdle(job: Job, soon = false): () => void {
  if (soon) jobs.unshift(job);
  else jobs.push(job);
  start();
  return () => {
    const i = jobs.indexOf(job);
    if (i >= 0) jobs.splice(i, 1);
  };
}

// yield to the event loop between async build steps
export const breath = () => new Promise<void>((done) => idle(() => done(), 160));
