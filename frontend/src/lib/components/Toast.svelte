<script lang="ts">
  import { Toaster } from '$lib/components/ui/sonner';
</script>

<Toaster
  position="top-center"
  offset={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
  mobileOffset={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)', left: '16px', right: '16px' }}
  visibleToasts={3}
  gap={8}
/>
