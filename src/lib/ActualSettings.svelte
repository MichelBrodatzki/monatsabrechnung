<script lang="ts">
	import { onMount } from 'svelte';
	import { actualRequest } from './actual-client';
	import type { ActualBudget, ActualSettings } from './types';

	let settings = $state<ActualSettings>();
	let editing = $state<string | null>(null);
	let name = $state('');
	let id = $state('');
	let apiKey = $state('');
	let password = $state('');
	let busy = $state(false);
	let error = $state('');

	onMount(() => { void request(); });

	function edit(budget?: ActualBudget) {
		editing = budget?.id ?? '';
		name = budget?.name ?? '';
		id = budget?.id ?? '';
		apiKey = password = error = '';
	}

	async function request(data?: object, method?: string) {
		busy = true;
		error = '';
		try {
			settings = await actualRequest('', data, method);
			editing = null;
			apiKey = password = '';
		} catch (e) {
			error = e instanceof Error ? e.message : 'Verbindung fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}

	function save(event: SubmitEvent) {
		event.preventDefault();
		const existing = settings?.budgets.find((budget) => budget.id === id.trim());
		if (existing?.readOnly) {
			error = 'Diese Sync-ID ist in der Serverkonfiguration hinterlegt und schreibgeschützt.';
			return;
		}
		if (existing && existing.id !== editing) {
			error = 'Diese Sync-ID ist bereits verbunden. Bitte das vorhandene Budget bearbeiten.';
			return;
		}
		void request({ id, name, apiKey, password });
	}

	function remove(budget: ActualBudget) {
		if (confirm(`Verbindung zu „${budget.name}“ entfernen? Offene Stufen können dann nicht mehr aktualisiert werden. Abgeschlossene Monate bleiben unverändert.`)) {
			void request({ id: budget.id }, 'DELETE');
		}
	}
</script>

<section class="settings-section actual-settings" id="actual">
	<div class="section-title">
		<h2>Actual Budget</h2>
		{#if settings}<span>{settings.budgets.length} verbunden</span>{/if}
	</div>
	{#if settings?.serverURL}
		<p>Server <strong>{settings.serverURL}</strong></p>
		<p>Wähle für jedes Actual-Ziel ein Budget und die gewünschten Prioritäten.</p>
		{#each settings.budgets as budget (budget.id)}
			<div class="connection">
				<div><strong>{budget.name}</strong><small>{budget.id}</small></div>
				{#if budget.readOnly}
					<small>Schreibgeschützt · über die Serverkonfiguration verwaltet</small>
				{:else}
					<button class="button secondary" disabled={busy} onclick={() => edit(budget)}>Bearbeiten</button>
					<button class="text-danger" disabled={busy} onclick={() => remove(budget)}>Trennen</button>
				{/if}
			</div>
		{/each}
		{#if editing === null}
			<button class="add-row" disabled={busy} onclick={() => edit()}>+ Budget verbinden</button>
		{:else}
			<form class="add-editor" onsubmit={save}>
				<div class="editor-fields">
					<label><span>Budgetname</span><input bind:value={name} maxlength="120" placeholder="z. B. Haushalt" required /></label>
					<label><span>Sync-ID</span><input bind:value={id} readonly={!!editing} autocomplete="off" required /></label>
					<label><span>API-Schlüssel</span><input type="password" bind:value={apiKey} autocomplete="new-password" required /></label>
					<label><span>Verschlüsselungspasswort (optional)</span><input type="password" bind:value={password} autocomplete="new-password" /></label>
				</div>
				<p>Die Sync-ID findest du unter den erweiterten Einstellungen in Actual. Das Passwort brauchst du nur bei Ende-zu-Ende-Verschlüsselung. Zugangsdaten sind von der JSON-Sicherung ausgeschlossen.</p>
				<div class="button-group">
					<button class="button secondary" type="button" disabled={busy} onclick={() => { edit(); editing = null; }}>Abbrechen</button>
					<button class="button primary-small" type="submit" disabled={busy}>{busy ? 'Verbindung wird geprüft …' : 'Prüfen und speichern'}</button>
				</div>
			</form>
		{/if}
	{:else if settings}
		<p>Setze <code>ACTUAL_SERVER_URL</code> in der Serverkonfiguration von Monatsabrechnung auf die Adresse deines Actual-Servers und starte die App neu. Danach kannst du hier Budgets verbinden.</p>
	{:else if busy}
		<p>Verbindungen werden geladen …</p>
	{/if}
	{#if error}<p class="form-error" role="alert">{error}</p>{/if}
</section>

<style>
	.actual-settings {
		border-top: 1px solid var(--line-strong);
		padding-top: 22px;
		overflow-wrap: anywhere;
	}
	p:not(.form-error), small {
		font-size: 12px;
		line-height: 1.55;
		color: var(--muted);
	}
	form p { margin: 12px 0; }
	.connection {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px;
		padding: 12px 0;
		border-bottom: 1px solid var(--line);
		font-size: 14px;
	}
	.connection div { flex: 1 1 240px; }
	small { display: block; margin-top: 4px; }
	input { min-width: 0; }
</style>
