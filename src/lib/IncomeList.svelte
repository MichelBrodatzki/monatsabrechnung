<script lang="ts">
	import { formatMoney, formatMoneyInput, parseMoney } from './money';
	import { personRecipient } from './tiers';
	import type { LineItem, PersonalIncome, Statement } from './types';

	let {
		statement, totalIncome, editingKey, onOpen, onChange
	}: {
		statement: Statement;
		totalIncome: number;
		editingKey: string | null;
		onOpen: (key: string | null) => void;
		onChange: (personal: PersonalIncome[], special: LineItem[]) => void;
	} = $props();

	let locked = $derived(statement.status === 'final');
	let personal = $derived(statement.personalIncomes);
	let special = $derived(statement.specialIncomes);
	let count = $derived(personal.length + special.length);
	let recipient = $state('');
	let isSpecial = $derived(recipient === 'community');
	let label = $state('');
	let amount = $state('');
	let oneTime = $state(false);
	let error = $state('');

	function open(key: string, item?: LineItem, owner?: string, isOneTime = false) {
		if (item) recipient = owner ? personRecipient(owner) : 'community';
		else recipient = statement.personIds.length === 1 ? personRecipient(statement.personIds[0]) : '';
		label = item?.label ?? '';
		amount = item ? formatMoneyInput(item.amount) : '';
		oneTime = isOneTime || (!!item && !owner);
		error = '';
		onOpen(editingKey === key ? null : key);
	}

	function updateItems<T extends LineItem>(items: T[], previous?: LineItem, item?: T): T[] {
		const index = items.findIndex((entry) => entry === previous);
		if (index === -1) return item ? [...items, item] : items;
		return item ? items.with(index, item) : items.toSpliced(index, 1);
	}

	function save(event: SubmitEvent, previous?: LineItem) {
		event.preventDefault();
		const parsed = parseMoney(amount);
		const personId = statement.personIds.find((id) => personRecipient(id) === recipient);
		if (!personId && !isSpecial) {
			error = 'Bitte eine Person oder das Gemeinschaftskonto auswählen.';
			return;
		}
		if (!label.trim() || parsed === null) {
			error = 'Bitte eine Bezeichnung und einen gültigen Betrag eingeben.';
			return;
		}
		if (!Number.isSafeInteger(totalIncome - (previous?.amount ?? 0) + parsed)) {
			error = 'Das Gesamteinkommen ist zu hoch.';
			return;
		}
		const destination: LineItem[] = personId ? personal : special;
		const id = previous && destination.includes(previous) ? previous.id : crypto.randomUUID();
		const item = { id, label: label.trim(), amount: parsed };
		onChange(
			updateItems(personal, previous, personId ? { ...item, personId, oneTime } : undefined),
			updateItems(special, previous, isSpecial ? item : undefined)
		);
		onOpen(null);
	}

	function remove(item: LineItem) {
		onChange(updateItems(personal, item), updateItems(special, item));
		onOpen(null);
	}
</script>

{#snippet editor(item?: LineItem)}
	{@const kind = isSpecial ? 'Sondereinnahme' : 'Einkommensquelle'}
	<form class="row-editor" onsubmit={(event) => save(event, item)} oninput={() => error = ''}>
		<p class="editor-title">{item ? `${kind} bearbeiten` : `Neue ${kind}`}</p>
		<div class="editor-fields">
			<label class="owner">
				<span>Person</span>
				<select bind:value={recipient} required>
					<option value="" disabled>Person auswählen</option>
					{#each statement.personIds as id (id)}
						<option value={personRecipient(id)}>{statement.personNames[id]}</option>
					{/each}
					<option value="community">Gemeinschaftskonto</option>
				</select>
			</label>
			<label>
				<span>Bezeichnung</span>
				<input bind:value={label} required placeholder={isSpecial ? 'z. B. Geschenk' : 'z. B. Gehalt, Nebenjob'} />
			</label>
			<label>
				<span>Betrag (€)</span>
				<input class="money-input" bind:value={amount} required inputmode="decimal" placeholder="0,00" />
			</label>
		</div>
		{#if isSpecial}
			<p class="locked-description">Die Sondereinnahme zählt nur für diesen Monat und geht direkt aufs Gemeinschaftskonto.</p>
		{:else}
			<label class="recurrence-choice">
				<input type="checkbox" bind:checked={oneTime} />
				Einmalig (nur für diesen Monat)
			</label>
		{/if}
		{#if error}<p class="form-error" role="alert">{error}</p>{/if}
		<div class="editor-actions">
			{#if item}
				<button class="text-danger" type="button" onclick={() => remove(item)}>{kind} entfernen</button>
			{:else}
				<span></span>
			{/if}
			<div class="button-group">
				<button class="button secondary" type="button" onclick={() => onOpen(null)}>Abbrechen</button>
				<button class="button primary-small" type="submit">Übernehmen</button>
			</div>
		</div>
	</form>
{/snippet}

{#snippet row(item: LineItem, owner?: string, isOneTime?: boolean)}
	{@const key = (owner ? 'income-' : 'special-') + item.id}
	{@const editing = !locked && editingKey === key}
	<button
		type="button" class="ledger-row" class:editable={!locked} class:editing
		disabled={locked} aria-expanded={editing} onclick={() => open(key, item, owner, isOneTime)}
	>
		<strong>{item.label}</strong>
		<span class="row-hint">
			{owner ? statement.personNames[owner] : 'Gemeinschaftskonto'}{isOneTime ? ' · einmalig' : ''}
		</span>
		<span class="row-value">{formatMoney(item.amount)}</span>
	</button>
	{#if editing}
		{@render editor(item)}
	{/if}
{/snippet}

<div class="section-title">
	<h2>01 — Einnahmen</h2>
	<span>{count} {count === 1 ? 'Position' : 'Positionen'}</span>
</div>
<div class="ledger">
	{#each statement.personIds as id (id)}
		{#each personal.filter((item) => item.personId === id) as item (item.id)}
			{@render row(item, id, item.oneTime)}
		{/each}
	{/each}
	{#each special as item (item.id)}
		{@render row(item)}
	{/each}
	<div class="ledger-total">
		<strong>Gesamteinkommen</strong><span></span><strong>{formatMoney(totalIncome)}</strong>
	</div>
</div>
{#if !locked}
	<button class="add-row" type="button" aria-expanded={editingKey === 'new-income'} onclick={() => open('new-income')}>
		Einkommensquelle hinzufügen
	</button>
	{#if editingKey === 'new-income'}
		{@render editor()}
	{/if}
{/if}

<style>
	.owner {
		grid-column: 1 / -1;
		min-width: 0;
	}
	.locked-description {
		margin: 12px 0 0;
		font-size: 12px;
	}
	.ledger-row strong, .row-hint {
		overflow-wrap: anywhere;
		padding: 5px 0;
	}
</style>
