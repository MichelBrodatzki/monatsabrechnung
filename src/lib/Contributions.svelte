<script lang="ts">
	import { priorityLabel } from './actual';
	import { formatMoney, formatMoneyInput, parseMoney } from './money';
	import { contributionTotal, updateContribution } from './tiers';
	import type { Contribution, Statement, Tier } from './types';

	let {
		statement, editingKey, onOpen, onChange
	}: {
		statement: Statement;
		editingKey: string | null;
		onOpen: (key: string | null) => void;
		onChange: (tiers: Tier[]) => void;
	} = $props();

	let locked = $derived(statement.status === 'final');
	let options = $derived(statement.tiers.flatMap((tier) => tier.goals.flatMap((goal, index) => {
		if (goal.amount === null || !goal.recipient.startsWith('person:')) return [];
		const person = statement.personNames[goal.recipient.slice('person:'.length)];
		const name = goal.label || (tier.goals.length > 1 ? `Ziel ${index + 1}` : '');
		const caption = [person, tier.label, name].filter(Boolean).join(' · ');
		const source = goal.actual ? ` · ${goal.actual.budgetName} · ${priorityLabel(goal.actual)}` : '';
		return [{ key: `${tier.id}:${index}`, goal, caption, source }];
	})));
	let entries = $derived(options.flatMap((option) =>
		(option.goal.contributions ?? []).map((item) => ({ option, item }))
	));
	let editing = $derived(entries.find(({ item }) => editingKey === 'contribution-' + item.id));
	let adding = $derived(editingKey === 'new-contribution');
	let selection = $state('');
	let label = $state('');
	let amount = $state('');
	let recurring = $state(false);
	let error = $state('');
	let destination = $derived(options.find((option) => option.key === selection)?.goal);
	let parsed = $derived(parseMoney(amount));

	function open(key: string, item?: Contribution) {
		const row = item ? 'contribution-' + item.id : 'new-contribution';
		selection = key;
		label = item?.label ?? '';
		amount = item ? formatMoneyInput(item.amount) : '';
		recurring = item?.recurring ?? false;
		error = '';
		onOpen(editingKey === row ? null : row);
	}

	function save(event: SubmitEvent) {
		event.preventDefault();
		if (!destination || !label.trim() || !parsed) {
			error = 'Bitte ein persönliches Ziel wählen und eine Bezeichnung sowie einen positiven Betrag eingeben.';
			return;
		}
		const item = { id: editing?.item.id ?? crypto.randomUUID(), label: label.trim(), amount: parsed, recurring };
		onChange(updateContribution(statement.tiers, item, destination));
		onOpen(null);
	}

	function remove(item: Contribution) {
		onChange(updateContribution(statement.tiers, item));
		onOpen(null);
	}
</script>

{#if entries.length}
	<div class="section-title">
		<h3>Zweckgebundene Zuschüsse</h3>
		<span>Separat vom Einkommen</span>
	</div>
	<div class="ledger">
		{#each entries as { option, item } (item.id)}
			<button
				type="button" class="ledger-row" class:editable={!locked} class:editing={editing?.item === item}
				disabled={locked} aria-expanded={editing?.item === item} onclick={() => open(option.key, item)}
			>
				<strong>{item.label}</strong>
				<span class="row-hint">{option.caption}{item.recurring ? ' · wiederkehrend' : ''}</span>
				<span class="row-value">{formatMoney(item.amount)}</span>
			</button>
		{/each}
	</div>
{/if}
{#if !locked && options.length}
	<button class="add-row" type="button" aria-expanded={adding}
		onclick={() => open(options.length === 1 ? options[0].key : '')}>
		Zweckgebundenen Zuschuss hinzufügen
	</button>
	{#if adding || editing}
		<form class="add-editor" onsubmit={save} oninput={() => error = ''}>
			<p class="editor-title">{adding ? 'Neuer zweckgebundener Zuschuss' : 'Zuschuss bearbeiten'}</p>
			<p>Der Zuschuss ist schon auf dem persönlichen Konto. Er gilt nur für dieses Ziel. Beim Angleichen der persönlichen Beträge zählt er nicht mit.</p>
			<div class="editor-fields">
				<label class="destination">
					<span>Persönliches Ziel</span>
					<select bind:value={selection} required>
						<option value="" disabled>Ziel auswählen</option>
						{#each options as option (option.key)}
							<option value={option.key}>{option.caption}{option.source}</option>
						{/each}
					</select>
				</label>
				<label>
					<span>Bezeichnung</span>
					<input bind:value={label} required placeholder="z. B. Eltern – Semesterticket" />
				</label>
				<label>
					<span>Betrag (€)</span>
					<input class="money-input" bind:value={amount} required inputmode="decimal" placeholder="0,00" />
				</label>
			</div>
			<label class="recurrence-choice">
				<input type="checkbox" bind:checked={recurring} />
				Wiederkehrend (in neue Monate übernehmen)
			</label>
			{#if destination && destination.amount !== null && destination.actual?.fetchedAt !== null}
				{@const previous = editing?.option.key === selection ? editing.item.amount : 0}
				{@const remaining = destination.amount - contributionTotal(destination) + previous - (parsed ?? 0)}
				<p class="preview" aria-live="polite">
					Zielbetrag {formatMoney(destination.amount)} · Bedarf aus Einkommen {formatMoney(Math.max(0, remaining))}
					{#if remaining < 0} · {formatMoney(-remaining)} bleiben zweckgebunden übrig.{/if}
				</p>
			{/if}
			{#if error}<p class="form-error" role="alert">{error}</p>{/if}
			<div class="editor-actions">
				{#if editing}
					<button class="text-danger" type="button" onclick={() => editing && remove(editing.item)}>Zuschuss entfernen</button>
				{:else}
					<span></span>
				{/if}
				<div class="button-group">
					<button class="button secondary" type="button" onclick={() => onOpen(null)}>Abbrechen</button>
					<button class="button primary-small" type="submit">Übernehmen</button>
				</div>
			</div>
		</form>
	{/if}
{/if}

<style>
	.section-title {
		margin-top: 16px;
		flex-wrap: wrap;
		gap: 4px;
	}
	h3 {
		margin: 0;
		font-size: 13px;
	}
	.ledger-row strong, .row-hint {
		overflow-wrap: anywhere;
		padding: 5px 0;
	}
	.destination {
		grid-column: 1 / -1;
		min-width: 0;
	}
	form p:not(.form-error) {
		font-size: 12px;
		line-height: 1.45;
	}
	.preview {
		margin: 10px 0 0;
		color: var(--accent-dark);
		font-weight: 600;
	}
</style>
