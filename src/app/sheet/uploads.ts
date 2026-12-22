import { create } from 'zustand';
import { explain, useApp } from '../store.ts';

// matches backend bucket limits (20 mb max)
export const MAX_PROOF_BYTES = 20 * 1024 * 1024;
export const PROOF_EXTENSIONS = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'heic', 'svg', 'txt', 'md', 'csv', 'docx', 'pptx', 'xlsx', 'odt', 'odp', 'ods', 'zip', 'mp4', 'mov', 'mp3', 'm4a', 'fig', 'sketch', 'ipynb', 'json'];

// max concurrent file uploads
const AT_ONCE = 3;

export type UploadState = 'waiting' | 'sending' | 'failed';

export interface Upload {
  id: number;
  task: string;
  name: string;
  percent: number;
  state: UploadState;
  // server or client validation error message
  problem?: string;
  // false for permanent validation failures (size, extension)
  retry: boolean;
}

interface Uploads {
  list: Upload[];
  add: (task: string, files: File[], words: { tooBig: string; kind: string }) => void;
  retry: (id: number) => void;
  dismiss: (id: number) => void;
}

let seq = 0;
const files = new Map<number, File>();

const extension = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';

// global upload queue persisted across task sheet switches
export const useUploads = create<Uploads>((set, get) => {
  const patch = (id: number, change: Partial<Upload>) => set((s) => ({ list: s.list.map((u) => (u.id === id ? { ...u, ...change } : u)) }));

  const pump = () => {
    const { list } = get();
    let free = AT_ONCE - list.filter((u) => u.state === 'sending').length;
    for (const u of list) {
      if (free <= 0) break;
      if (u.state !== 'waiting') continue;
      free -= 1;
      send(u);
    }
  };

  const send = (u: Upload) => {
    const file = files.get(u.id);
    if (!file) return;
    patch(u.id, { state: 'sending', percent: 0, problem: undefined });
    useApp
      .getState()
      .addFile(u.task, file, (percent) => patch(u.id, { percent }))
      .then(() => {
        files.delete(u.id);
        set((s) => ({ list: s.list.filter((x) => x.id !== u.id) }));
      })
      .catch((e) => patch(u.id, { state: 'failed', problem: explain(e), retry: true }))
      .finally(pump);
  };

  return {
    list: [],
    add: (task, picked, words) => {
      const fresh: Upload[] = picked.map((f) => {
        const id = ++seq;
        files.set(id, f);
        if (f.size > MAX_PROOF_BYTES) return { id, task, name: f.name, percent: 0, state: 'failed', problem: words.tooBig, retry: false };
        if (!PROOF_EXTENSIONS.includes(extension(f.name))) return { id, task, name: f.name, percent: 0, state: 'failed', problem: words.kind, retry: false };
        return { id, task, name: f.name, percent: 0, state: 'waiting', retry: true };
      });
      set((s) => ({ list: [...s.list, ...fresh] }));
      pump();
    },
    retry: (id) => {
      patch(id, { state: 'waiting', problem: undefined });
      pump();
    },
    dismiss: (id) => {
      files.delete(id);
      set((s) => ({ list: s.list.filter((u) => u.id !== id) }));
    },
  };
});
