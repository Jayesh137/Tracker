import { toast as sonner } from 'svelte-sonner';

// Thin wrapper so call sites keep a stable API; rendering is svelte-sonner's
// <Toaster /> (mounted by components/Toast.svelte), which stacks toasts itself.
export type ToastType = 'success' | 'error' | 'info';

function add(message: string, type: ToastType = 'info', duration: number = 3000) {
  const options = { duration: duration > 0 ? duration : Infinity };
  return String(sonner[type](message, options));
}

export const toast = {
  add,
  remove: (id: string) => sonner.dismiss(id),
  success: (message: string, duration?: number) => add(message, 'success', duration),
  error: (message: string, duration?: number) => add(message, 'error', duration ?? 4000),
  info: (message: string, duration?: number) => add(message, 'info', duration)
};
