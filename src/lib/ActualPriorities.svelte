<script lang="ts">
	import { actualTarget, remainingPriorities } from './actual';
	import { formatMoney } from './money';
	import type { ActualPreview } from './types';

	let {
		preview, selected = $bindable(), trackRemaining = $bindable(), assignedTo, onRetry
	}: {
		preview: ActualPreview | string | undefined;
		selected: number[];
		trackRemaining: boolean;
		assignedTo: (priority: number | 'remaining') => string | undefined;
		onRetry: () => void;
	} = $props();

	let remainingAssignedTo = $derived(assignedTo('remaining'));
	let available = $derived.by(() => {
		if (typeof preview !== 'object') return [];
		if (trackRemaining) return remainingPriorities(preview, (p) => !!assignedTo(p));
		return selected.filter((priority) => preview.priorities.some((row) => row.priority === priority));
	});
</script>

{#if typeof preview === 'string'}
	<p class="form-error" role="alert">{preview}</p>
	<button type="button" class="button secondary" onclick={onRetry}>Erneut versuchen</button>
{:else if !preview}
	<p role="status">Automationen werden berechnet …</p>
{:else}
	<fieldset>
		<legend>Prioritäten der Automationen · {preview.month}</legend>
		<label class:assigned={!!remainingAssignedTo}>
			<input
				type="checkbox" bind:checked={trackRemaining} disabled={!!remainingAssignedTo}
				onchange={() => selected = selected.filter((p) => !assignedTo(p))}
			/>
			<span>
				Alle übrigen Prioritäten verfolgen{remainingAssignedTo ? ` · bereits in ${remainingAssignedTo}` : ''}
				{#if !remainingAssignedTo}
					<small>Beim Aktualisieren oder Abschließen kommen neue Prioritäten ohne eigenes Ziel automatisch hinzu.</small>
				{/if}
			</span>
		</label>
		{#each preview.priorities as row (row.priority)}
			{@const assigned = assignedTo(row.priority)}
			<label class:assigned class:automatic={trackRemaining}>
				{#if trackRemaining}
					<input type="checkbox" checked={!assigned} disabled />
				{:else}
					<input type="checkbox" value={row.priority} bind:group={selected} disabled={!!assigned} />
				{/if}
				<span>Priorität {row.priority}{assigned ? ` · bereits in ${assigned}` : ''}</span>
				<strong>{formatMoney(row.amount)}</strong>
			</label>
		{:else}
			<p>Für diesen Monat gibt es keine Automationen mit Priorität in den sichtbaren Ausgabenkategorien.</p>
		{/each}
		<div aria-live="polite">Zielbetrag <strong>{formatMoney(actualTarget(preview, available).amount)}</strong></div>
	</fieldset>
	{#if !trackRemaining && selected.length !== available.length}
		<p class="form-error" role="alert">Einige Prioritäten fehlen in Actual. Bitte die Auswahl prüfen.</p>
		<button type="button" class="button secondary" onclick={() => selected = available}>
			Fehlende Prioritäten entfernen
		</button>
	{/if}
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
	fieldset label.automatic { cursor: default; }
	small { display: block; font-size: 11px; color: var(--muted); }
	fieldset p { padding: 9px 10px; }
	fieldset label.assigned { color: var(--muted); cursor: default; }
	fieldset label:has(input:checked) { background: #f3faf6; color: var(--accent-dark); }
	input { margin: 0; accent-color: var(--accent); flex-shrink: 0; width: 16px; height: 16px; }
	fieldset div { font-weight: 650; color: var(--accent-dark); border-color: var(--line-strong); }
	strong { margin-left: auto; font-family: var(--mono); white-space: nowrap; }
</style>
