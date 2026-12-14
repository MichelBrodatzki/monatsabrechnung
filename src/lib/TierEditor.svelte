<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import ActualGoal from './ActualGoal.svelte';
	import { formatMoneyInput, parseMoney } from './money';
	import { isRemainder, personRecipient } from './tiers';
	import type { Goal, Statement, Tier } from './types';

	let {
		statement, tier, onSave, onCancel, onDelete
	}: {
		statement: Statement;
		tier?: Tier;
		onSave: (tier: Tier) => void;
		onCancel: () => void;
		onDelete?: () => void;
	} = $props();

	function draftGoal(goal?: Goal): Omit<Goal, 'amount'> & { amount: string } {
		return {
			label: goal?.label ?? '',
			recipient: goal?.recipient ?? 'community',
			amount: goal?.amount == null ? '' : formatMoneyInput(goal.amount)
		};
	}

	let useActual = $state(untrack(() => !!tier?.actual));
	let actualEditor = $state<ActualGoal>();
	let label = $state(untrack(() => tier?.label ?? ''));
	let remainder = $state(untrack(() => tier ? isRemainder(tier) : false));
	let goals = $state(untrack(() => tier?.goals.map(draftGoal) ?? [draftGoal()]));
	let error = $state('');
	let otherRemainder = $derived(statement.tiers.find((t) => t.id !== tier?.id && isRemainder(t)));
	let editor: HTMLFormElement;

	onMount(() => editor.scrollIntoView({ block: 'nearest' }));

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!label.trim()) {
			error = 'Bitte einen Namen für die Stufe eingeben.';
			return;
		}
		const id = tier?.id ?? crypto.randomUUID();
		if (useActual) {
			const selection = actualEditor?.selection();
			if (selection) onSave({ id, label: label.trim(), ...selection });
			return;
		}
		const targets: Goal[] = [];
		for (const goal of goals) {
			const amount = remainder ? null : parseMoney(goal.amount);
			if (!remainder && amount === null) {
				error = 'Bitte für jedes Ziel einen gültigen Betrag eingeben.';
				return;
			}
			targets.push({ label: goal.label.trim(), recipient: goal.recipient, amount });
		}
		onSave({ id, label: label.trim(), goals: targets });
	}
</script>

<form class="row-editor tier-editor" bind:this={editor} onsubmit={submit}>
	<p class="editor-title">{tier ? 'Stufe bearbeiten' : 'Neue Stufe'}</p>
	<div class="editor-fields">
		<label>
			<span>Name der Stufe</span>
			<input bind:value={label} required placeholder="z. B. Gemeinsame Fixkosten" />
		</label>
		<label>
			<span>Quelle des Zielbetrags</span>
			<select bind:value={useActual}>
				<option value={false}>Manuelle Eingabe</option>
				<option value={true}>Actual Budget</option>
			</select>
		</label>
	</div>
	{#if useActual}
		<ActualGoal {statement} {tier} bind:this={actualEditor} />
	{:else}
		{#each goals as goal, index (goal)}
			<div class="editor-fields goal-fields" class:remainder>
				<label>
					<span>Ziel (optional)</span>
					<input bind:value={goal.label} placeholder="z. B. Miete" />
				</label>
				<label>
					<span>Empfänger</span>
					<select bind:value={goal.recipient}>
						<option value="community">Gemeinschaftskonto</option>
						{#each statement.personIds as id}
							<option value={personRecipient(id)}>{statement.personNames[id]}</option>
						{/each}
						<option value="equal">Gleich aufteilen</option>
						{#if remainder}
							<option value="equalize">Persönliche Beträge angleichen</option>
						{/if}
					</select>
				</label>
				{#if !remainder}
					<label>
						<span>Betrag (€)</span>
						<input class="money-input" bind:value={goal.amount} required inputmode="decimal" placeholder="0,00" />
					</label>
				{/if}
				{#if goals.length > 1}
					<button
						type="button" class="text-danger" title="Ziel entfernen"
						aria-label={`Ziel ${index + 1} entfernen`}
						onclick={() => goals.splice(index, 1)}
					>×</button>
				{/if}
			</div>
		{/each}
		{#if !remainder}
			<button type="button" class="add-goal" onclick={() => goals.push(draftGoal())}>
				+ Ziel hinzufügen
			</button>
		{/if}
		{#if goals.length > 1}
			<p>Bei zu wenig Einkommen erhält jedes Ziel denselben Anteil seines Zielbetrags.</p>
		{:else if !otherRemainder}
			<label class="remainder-choice">
				<input
					type="checkbox" checked={remainder}
					onchange={(event) => {
						remainder = event.currentTarget.checked;
						if (!remainder && goals[0].recipient === 'equalize') goals[0].recipient = 'equal';
					}}
				/>
				Als letzte Stufe den gesamten Restbetrag verwenden
			</label>
		{:else}
			<p>Der Rest geht an „{otherRemainder.label}“. Diese Stufe steht davor.</p>
		{/if}
		{#if goals.some((goal) => goal.recipient === 'equal')}
			<p>Der Gesamtbetrag wird gleichmäßig auf alle Personen verteilt.</p>
		{:else if goals.some((goal) => goal.recipient === 'equalize')}
			<p>Wer bisher weniger erhält, bekommt zuerst den Ausgleich. Danach wird der Rest gleich verteilt.</p>
		{/if}
	{/if}
	{#if error}<p class="form-error" role="alert">{error}</p>{/if}
	<div class="editor-actions">
		{#if onDelete}
			<button class="text-danger" type="button" onclick={onDelete}>Stufe löschen</button>
		{:else}
			<span></span>
		{/if}
		<div class="button-group">
			<button class="button secondary" type="button" onclick={onCancel}>Abbrechen</button>
			<button class="button primary-small" type="submit">Stufe speichern</button>
		</div>
	</div>
</form>

<style>
	.tier-editor {
		display: grid;
		gap: 12px;
	}

	.tier-editor p, .editor-actions {
		margin: 0;
	}

	.tier-editor p:not(.editor-title, .form-error) {
		font-size: 12px;
		color: var(--accent-dark);
		line-height: 1.45;
	}

	.editor-fields > label, .editor-fields input, .editor-fields select {
		min-width: 0;
		color: var(--ink);
	}

	.goal-fields {
		grid-template-columns: minmax(0, 1fr) minmax(158px, 1.25fr) minmax(88px, .7fr);
		align-items: end;
		gap: 7px;
	}

	.goal-fields:has(button) {
		grid-template-columns: minmax(0, 1fr) minmax(158px, 1.25fr) minmax(88px, .7fr) auto;
	}

	.goal-fields.remainder {
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr);
	}

	.goal-fields button {
		height: 36px;
		width: 25px;
		font-size: 20px;
	}

	.add-goal {
		justify-self: start;
		background: transparent;
		border: 0;
		padding: 4px 0;
		color: var(--accent-dark);
		font-size: 12px;
		font-weight: 650;
	}

	.add-goal:hover {
		text-decoration: underline;
	}

	.remainder-choice {
		display: flex;
		gap: 8px;
		align-items: center;
		font-size: 12px;
		line-height: 1.4;
		cursor: pointer;
	}

	.remainder-choice input {
		margin: 0;
		width: 16px;
		height: 16px;
		accent-color: var(--accent);
	}

	@media (max-width: 620px) {
		.goal-fields, .goal-fields:has(button), .goal-fields.remainder {
			grid-template-columns: minmax(0, 1fr) 25px;
			border-top: 1px solid var(--line-strong);
			padding-top: 12px;
		}
		.goal-fields label {
			grid-column: 1 / -1;
		}
		.goal-fields label:first-child:has(~ button) {
			grid-column: 1;
		}
		.goal-fields button {
			grid-area: 1 / 2;
		}
	}
</style>
