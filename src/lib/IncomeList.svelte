<script lang="ts">
	import { formatMoney, formatMoneyInput, parseMoney } from './money';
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
	let personId = $state('');
	let label = $state('');
	let amount = $state('');
	let oneTime = $state(false);
	let error = $state('');

	function open(key: string, item?: LineItem, owner?: string, isOneTime = false) {
		personId = owner ?? (statement.personIds.length === 1 ? statement.personIds[0] : '');
		label = item?.label ?? '';
		amount = item ? formatMoneyInput(item.amount) : '';
		oneTime = isOneTime;
		error = '';
		onOpen(editingKey === key ? null : key);
	}

	function saveItem<T extends LineItem>(items: T[], item: T): T[] {
		const next = [...items];
		const index = next.findIndex((entry) => entry.id === item.id);
		if (index === -1) next.push(item);
		else next[index] = item;
		return next;
	}

	function save(event: SubmitEvent, isPersonal: boolean, previous?: LineItem) {
		event.preventDefault();
		const parsed = parseMoney(amount);
		if (isPersonal && !statement.personIds.includes(personId)) {
			error = 'Bitte eine Person auswählen.';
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
		const item = { id: previous?.id ?? crypto.randomUUID(), label: label.trim(), amount: parsed };
		if (isPersonal) onChange(saveItem(personal, { ...item, personId, oneTime }), special);
		else onChange(personal, saveItem(special, item));
		onOpen(null);
	}

	function remove(isPersonal: boolean, id: string) {
		if (isPersonal) onChange(personal.filter((item) => item.id !== id), special);
		else onChange(personal, special.filter((item) => item.id !== id));
		onOpen(null);
	}
</script>

{#snippet editor(isPersonal: boolean, item?: LineItem)}
	{@const kind = isPersonal ? 'Einkommensquelle' : 'Sondereinnahme'}
	<form class="row-editor" onsubmit={(event) => save(event, isPersonal, item)} oninput={() => error = ''}>
		<p class="editor-title">{item ? `${kind} bearbeiten` : `Neue ${kind}`}</p>
		{#if !isPersonal}
			<p class="locked-description">Die Sondereinnahme zählt nur für diesen Monat und geht direkt aufs Gemeinschaftskonto.</p>
		{/if}
		<div class="editor-fields">
			{#if isPersonal}
				<label class="owner">
					<span>Person</span>
					<select bind:value={personId} required>
						<option value="" disabled>Person auswählen</option>
						{#each statement.personIds as id (id)}
							<option value={id}>{statement.personNames[id]}</option>
						{/each}
					</select>
				</label>
			{/if}
			<label>
				<span>Bezeichnung</span>
				<input bind:value={label} required placeholder={isPersonal ? 'z. B. Gehalt, Nebenjob' : 'z. B. Geschenk'} />
			</label>
			<label>
				<span>Betrag (€)</span>
				<input class="money-input" bind:value={amount} required inputmode="decimal" placeholder="0,00" />
			</label>
		</div>
		{#if isPersonal}
			<label class="recurrence-choice">
				<input type="checkbox" bind:checked={oneTime} />
				Einmalig (nur für diesen Monat)
			</label>
		{/if}
		{#if error}<p class="form-error" role="alert">{error}</p>{/if}
		<div class="editor-actions">
			{#if item}
				<button class="text-danger" type="button" onclick={() => remove(isPersonal, item.id)}>{kind} entfernen</button>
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
		{@render editor(!!owner, item)}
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
		{@render editor(true)}
	{/if}
	<button class="add-row" type="button" aria-expanded={editingKey === 'new-special'} onclick={() => open('new-special')}>
		Sondereinnahme hinzufügen
	</button>
	{#if editingKey === 'new-special'}
		{@render editor(false)}
	{/if}
{/if}

<style>
	.owner {
		grid-column: 1 / -1;
		min-width: 0;
	}
	.ledger-row strong, .row-hint {
		overflow-wrap: anywhere;
		padding: 5px 0;
	}
</style>
