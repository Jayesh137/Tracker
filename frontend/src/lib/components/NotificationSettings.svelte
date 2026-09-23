<script lang="ts">
  import { onMount } from 'svelte';
  import { Switch } from '$lib/components/ui/switch';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { setupPushNotifications, unsubscribePushNotifications, isPushEnabled } from '../utils/push';
  import { soundEnabled, testSound } from '../utils/sound';
  import { compactMode } from '../stores/preferences';
  import { api, getApiToken, setApiToken } from '../api/client';

  let apiToken = $state(getApiToken());
  let pushEnabled = $state(false);
  let loading = $state(true);
  let error = $state('');
  let testStatus = $state('');

  function saveApiToken() {
    setApiToken(apiToken.trim());
  }

  async function sendTestNotification() {
    testStatus = 'Sending…';
    try {
      const result = await api.testNotification();
      testStatus = `Sent to ${result.sent} device(s) — close the app to verify`;
    } catch (e: any) {
      testStatus = `Failed: ${e.message}`;
    }
  }

  onMount(async () => {
    pushEnabled = await isPushEnabled();
    loading = false;
  });

  async function setNotifications(enable: boolean) {
    loading = true;
    error = '';
    try {
      if (!enable) {
        await unsubscribePushNotifications();
        pushEnabled = false;
      } else {
        const success = await setupPushNotifications();
        pushEnabled = success;
        if (!success) error = 'Notifications could not be enabled. Check browser and PWA permissions.';
      }
    } catch (e: any) {
      error = e.message;
    }
    loading = false;
  }
</script>

{#snippet row(title: string, hint: string, id: string)}
  <label for={id} class="flex min-w-0 flex-col gap-0.5">
    <span class="text-[0.9375rem] font-medium text-foreground">{title}</span>
    <span class="text-xs text-subtle">{hint}</span>
  </label>
{/snippet}

<div class="flex flex-col gap-6">
  <section class="flex flex-col gap-2">
    <h3 class="px-1 text-[0.6875rem] font-semibold tracking-wider text-subtle uppercase">Alerts</h3>
    <div class="divide-y divide-border-subtle overflow-hidden rounded-[var(--radius-lg)] border border-border-subtle bg-card">
      <div class="flex flex-col gap-3 p-4">
        <div class="flex items-center justify-between gap-4">
          {@render row('Push notifications', 'Trade alerts when the app is closed', 'push-switch')}
          <Switch
            size="lg"
            id="push-switch"
            class="data-checked:bg-profit"
            disabled={loading}
            bind:checked={() => pushEnabled, (v) => setNotifications(v)}
          />
        </div>
        {#if error}
          <p class="text-xs text-loss">{error}</p>
        {/if}
        {#if pushEnabled}
          <Button variant="secondary" size="sm" class="self-start" onclick={sendTestNotification}>Send test</Button>
          {#if testStatus}
            <p class="text-xs text-subtle">{testStatus}</p>
          {/if}
        {/if}
      </div>

      <div class="flex flex-col gap-3 p-4">
        <div class="flex items-center justify-between gap-4">
          {@render row('Open-app sound', 'A short beep for live fills', 'sound-switch')}
          <Switch size="lg" id="sound-switch" class="data-checked:bg-profit" bind:checked={$soundEnabled} />
        </div>
        {#if $soundEnabled}
          <Button variant="secondary" size="sm" class="self-start" onclick={testSound}>Play test</Button>
        {/if}
      </div>
    </div>
  </section>

  <section class="flex flex-col gap-2">
    <h3 class="px-1 text-[0.6875rem] font-semibold tracking-wider text-subtle uppercase">Display</h3>
    <div class="flex items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-border-subtle bg-card p-4">
      {@render row('Compact mode', 'Denser cards and tighter spacing', 'compact-switch')}
      <Switch size="lg" id="compact-switch" class="data-checked:bg-profit" bind:checked={$compactMode} />
    </div>
  </section>

  <section class="flex flex-col gap-2">
    <h3 class="px-1 text-[0.6875rem] font-semibold tracking-wider text-subtle uppercase">Server</h3>
    <div class="flex flex-col gap-2.5 rounded-[var(--radius-lg)] border border-border-subtle bg-card p-4">
      {@render row('API token', "Matches the server's API_TOKEN env var", 'api-token')}
      <Input
        id="api-token"
        type="password"
        class="h-10 bg-background font-mono dark:bg-background"
        bind:value={apiToken}
        onblur={saveApiToken}
        placeholder="Not set"
        autocomplete="off"
      />
    </div>
  </section>
</div>
