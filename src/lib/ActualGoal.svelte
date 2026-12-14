<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { actualRequest, previewBudget } from './actual-client';
	import { selectedAmount } from './actual';
	import { formatMoney } from './money';
	import { personRecipient } from './tiers';
	import type { ActualPreview, ActualSettings, Statement, Tier } from './types';

	let { statement, tier }: { statement: Statement; tier?: Tier } = $props();
	let settings = $state<ActualSettings>();
	let budgetId = $state(untrack(() => tier?.actual?.budgetId ?? ''));
	let recipient = $state(untrack(() => {
		const initial = tier?.goals[0].recipient;
		return initial && initial !== 'equalize' ? initial : 'community';
	}));
	let selected = $state<number[]>(untrack(() => [...(tier?.actual?.priorities ?? [])]));
	let preview = $state<ActualPreview>();
	let error = $state('');
	let busy = $state(true);
	let total = $derived(preview && selected.length ? selectedAmount(preview, selected) : 0);

	onMount(() => { void loadSettings(); });

	async function loadSettings() {
		try {
			settings = await actualRequest<ActualSettings>();
			if (!budgetId && settings.budgets.length === 1) budgetId = settings.budgets[0].id;
			if (budgetId) await project(budgetId);
		} catch (e) {
			error = e instanceof Error ? e.message : 'Budgets konnten nicht geladen werden.';
		} finally {
			busy = false;
		}
	}

	async function project(id: string) {
		busy = true;
		preview = undefined;
		error = '';
		if (budgetId !== id) selected = [];
		budgetId = id;
		try {
			if (!id) return;
			preview = await previewBudget(id, statement.month);
			const available = selected.filter((p) => preview?.priorities.some((row) => row.priority === p));
			if (available.length !== selected.length) {
				selected = available;
				error = 'Einige Prioritäten fehlen in Actual. Bitte die Auswahl prüfen.';
			}
		} catch (e) {
			error = e instanceof Error ? e.message : 'Abruf fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}

	function assignedTo(priority: number) {
		return statement.tiers.find((other) =>
			other.id !== tier?.id && other.actual?.budgetId === budgetId &&
			other.actual.priorities.includes(priority)
		)?.label;
	}

	export function selection(): Pick<Tier, 'actual' | 'goals'> | undefined {
		if (busy || !preview || !selected.length || selected.some(assignedTo)) {
			error = 'Bitte ein verbundenes Budget und mindestens eine verfügbare Priorität auswählen.';
			return;
		}
		return {
			goals: [{ label: '', recipient, amount: total }],
			actual: {
				budgetId,
				budgetName: preview.budget.name,
				priorities: [...selected].sort((a, b) => a - b),
				fetchedAt: preview.fetchedAt
			}
		};
	}
</script>

{#if settings?.budgets.length}
	<div class="editor-fields">
		<label>
			<span>Actual-Budget</span>
			<select value={budgetId} disabled={busy} onchange={(e) => project(e.currentTarget.value)}>
				<option value="">Budget auswählen</option>
				{#each settings.budgets as budget}
					<option value={budget.id}>{budget.name}</option>
				{/each}
			</select>
		</label>
		<label>
			<span>Empfänger</span>
			<select bind:value={recipient}>
				<option value="community">Gemeinschaftskonto</option>
				{#each statement.personIds as id}
					<option value={personRecipient(id)}>{statement.personNames[id]}</option>
				{/each}
				<option value="equal">Gleich aufteilen</option>
			</select>
		</label>
	</div>
{:else if settings}
	<p>Verbinde zuerst ein Budget unter <a href="/?ansicht=einstellungen#actual">Einstellungen → Actual Budget</a>.</p>
{/if}
{#if busy}
	<p role="status">{settings ? 'Automationen werden berechnet …' : 'Budgets werden geladen …'}</p>
{:else if preview}
	{#if preview.priorities.length}
		<fieldset>
			<legend>Prioritäten der Automationen · {statement.month}</legend>
			{#each preview.priorities as row (row.priority)}
				{@const assigned = assignedTo(row.priority)}
				<label class:assigned>
					<input type="checkbox" value={row.priority} bind:group={selected} disabled={!!assigned} />
					<span>Priorität {row.priority}{assigned ? ` · bereits in „${assigned}“` : ''}</span>
					<strong>{formatMoney(row.amount)}</strong>
				</label>
			{/each}
			<div aria-live="polite">Zielbetrag <strong>{formatMoney(total)}</strong></div>
		</fieldset>
	{:else}
		<p>Für diesen Monat gibt es keine Automationen mit Priorität in den sichtbaren Ausgabenkategorien.</p>
	{/if}
{/if}
{#if error}
	<p class="form-error" role="alert">{error}</p>
	{#if !preview && budgetId && !busy}
		<button type="button" class="button secondary" onclick={() => project(budgetId)}>Erneut versuchen</button>
	{/if}
{/if}

<style>
	p, fieldset {
		font-size: 12px;
		line-height: 1.5;
		margin: 0;
	}
	a { color: var(--accent-dark); font-weight: 650; }
	fieldset { min-width: 0; border: 0; padding: 0; }
	legend { padding: 0 0 6px; font-weight: 650; }
	fieldset label, fieldset div {
		display: flex;
		align-items: center;
		gap: 9px;
		padding: 9px 10px;
		border-top: 1px solid var(--line);
		background: var(--paper);
	}
	fieldset label { cursor: pointer; }
	fieldset label.assigned { color: var(--muted); cursor: default; }
	fieldset label:has(input:checked) { background: #f3faf6; color: var(--accent-dark); }
	input { margin: 0; accent-color: var(--accent); width: 16px; height: 16px; }
	fieldset div { font-weight: 650; color: var(--accent-dark); border-color: var(--line-strong); }
	strong { margin-left: auto; font-family: var(--mono); white-space: nowrap; }
	.editor-fields label, select { min-width: 0; color: var(--ink); }
</style>
