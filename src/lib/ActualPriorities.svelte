<script lang="ts">
	import { selectedAmount } from './actual';
	import { formatMoney } from './money';
	import type { ActualPreview } from './types';

	let {
		preview, selected = $bindable(), assignedTo, onRetry
	}: {
		preview: ActualPreview | string | undefined;
		selected: number[];
		assignedTo: (priority: number) => string | undefined;
		onRetry: () => void;
	} = $props();

	let available = $derived(typeof preview === 'object'
		? selected.filter((priority) => preview.priorities.some((row) => row.priority === priority))
		: []);
</script>

{#if typeof preview === 'string'}
	<p class="form-error" role="alert">{preview}</p>
	<button type="button" class="button secondary" onclick={onRetry}>Erneut versuchen</button>
{:else if !preview}
	<p role="status">Automationen werden berechnet …</p>
{:else if preview.priorities.length}
	<fieldset>
		<legend>Prioritäten der Automationen · {preview.month}</legend>
		{#each preview.priorities as row (row.priority)}
			{@const assigned = assignedTo(row.priority)}
			<label class:assigned>
				<input type="checkbox" value={row.priority} bind:group={selected} disabled={!!assigned} />
				<span>Priorität {row.priority}{assigned ? ` · bereits in ${assigned}` : ''}</span>
				<strong>{formatMoney(row.amount)}</strong>
			</label>
		{/each}
		<div aria-live="polite">Zielbetrag <strong>{formatMoney(selectedAmount(preview, available))}</strong></div>
	</fieldset>
	{#if selected.length !== available.length}
		<p class="form-error" role="alert">Einige Prioritäten fehlen in Actual. Bitte die Auswahl prüfen.</p>
		<button type="button" class="button secondary" onclick={() => selected = available}>
			Fehlende Prioritäten entfernen
		</button>
	{/if}
{:else}
	<p>Für diesen Monat gibt es keine Automationen mit Priorität in den sichtbaren Ausgabenkategorien.</p>
{/if}

<style>
	p, fieldset {
		font-size: 12px;
		line-height: 1.5;
		margin: 0;
	}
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
</style>
