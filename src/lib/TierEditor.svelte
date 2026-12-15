<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import ActualPriorities from './ActualPriorities.svelte';
	import { actualTarget, checkedPreview, hasActualGoals, type PreviewCache } from './actual';
	import { actualRequest, previewBudget } from './actual-client';
	import { formatMoney, formatMoneyInput, parseMoney } from './money';
	import { contributionTotal, isRemainder, personRecipient } from './tiers';
	import type { ActualPreview, ActualSettings, ActualSource, Goal, Statement, Tier } from './types';

	let {
		statement, tier, onSave, onCancel, onDelete
	}: {
		statement: Statement;
		tier?: Tier;
		onSave: (tier: Tier, previews: PreviewCache) => void;
		onCancel: () => void;
		onDelete?: () => void;
	} = $props();

	function draftGoal(goal?: Goal) {
		return {
			original: goal,
			label: goal?.label ?? '',
			recipient: goal?.recipient ?? 'community',
			amount: goal?.amount == null ? '' : formatMoneyInput(goal.amount),
			budgetId: goal?.actual?.budgetId ?? '',
			trackRemaining: goal?.actual?.trackRemaining ?? false,
			priorities: goal?.actual?.trackRemaining ? [] : [...(goal?.actual?.priorities ?? [])]
		};
	}

	let useActual = $state(untrack(() => tier ? hasActualGoals(tier) : false));
	let label = $state(untrack(() => tier?.label ?? ''));
	let remainder = $state(untrack(() => tier ? isRemainder(tier) : false));
	let split = $state(untrack(() => tier?.split ?? 'proportional'));
	let goals = $state(untrack(() => tier?.goals.map(draftGoal) ?? [draftGoal()]));
	let error = $state('');
	let otherRemainder = $derived(statement.tiers.find((t) => t.id !== tier?.id && isRemainder(t)));
	let editor: HTMLFormElement;

	onMount(() => editor.scrollIntoView({ block: 'nearest' }));

	let settings = $state<ActualSettings>();
	let settingsError = $state('');
	// All goals using the same budget share one in-flight request and snapshot.
	const previews = new SvelteMap<string, ActualPreview | string | undefined>();

	$effect(() => {
		if (!useActual) return;
		if (!settings) {
			void loadSettings();
			return;
		}
		for (const goal of goals) {
			if (!goal.budgetId && settings.budgets.length === 1) goal.budgetId = settings.budgets[0].id;
			if (goal.budgetId && !previews.has(goal.budgetId)) void project(goal.budgetId);
		}
	});

	async function loadSettings() {
		settingsError = '';
		try {
			settings = await actualRequest();
		} catch (e) {
			settingsError = e instanceof Error ? e.message : 'Budgets konnten nicht geladen werden.';
		}
	}

	async function project(id: string) {
		previews.set(id, undefined);
		try {
			previews.set(id, await checkedPreview(previewBudget, id, statement.month));
		} catch (e) {
			previews.set(id, e instanceof Error ? e.message : 'Abruf fehlgeschlagen.');
		}
	}

	function assignedTo(index: number, priority: number | 'remaining') {
		const { budgetId } = goals[index];
		function matches(source: Pick<ActualSource, 'budgetId' | 'trackRemaining' | 'priorities'>) {
			if (source.budgetId !== budgetId) return false;
			if (priority === 'remaining') return source.trackRemaining;
			return !source.trackRemaining && source.priorities.includes(priority);
		}
		const sibling = goals.findIndex((goal, i) => i !== index && matches(goal));
		if (sibling !== -1) return `Ziel ${sibling + 1}`;
		const other = statement.tiers.find((entry) => entry.id !== tier?.id && entry.goals.some(
			({ actual }) => actual && matches(actual)
		));
		return other ? `„${other.label}“` : undefined;
	}

	function setRemainder(enabled: boolean) {
		remainder = enabled;
		if (!enabled && goals[0].recipient === 'equalize') goals[0].recipient = 'equal';
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!label.trim()) {
			error = 'Bitte einen Namen für die Stufe eingeben.';
			return;
		}
		const targets: Goal[] = [];
		for (const [index, goal] of goals.entries()) {
			const contributions = !remainder && goal.recipient === goal.original?.recipient
				? goal.original.contributions : undefined;
			const details = {
				label: goal.label.trim(), recipient: goal.recipient,
				...(contributions?.length && { contributions })
			};
			if (useActual) {
				const preview = previews.get(goal.budgetId);
				if (typeof preview !== 'object') {
					error = `Bitte für Ziel ${index + 1} ein Budget wählen und die Vorschau abwarten.`;
					return;
				}
				// Automatic selections are resolved together after all goals are saved.
				const priorities = goal.trackRemaining ? [] : [...goal.priorities].sort((a, b) => a - b);
				if (goal.trackRemaining) {
					const other = assignedTo(index, 'remaining');
					if (other) {
						error = `Die übrigen Prioritäten werden bereits in ${other} verfolgt.`;
						return;
					}
				} else if (!priorities.length || priorities.some((p) =>
					assignedTo(index, p) || !preview.priorities.some((row) => row.priority === p)
				)) {
					error = `Bitte für Ziel ${index + 1} ein Budget und verfügbare Prioritäten auswählen.`;
					return;
				}
				targets.push({ ...details, ...actualTarget(preview, priorities, goal.trackRemaining) });
			} else {
				const amount = remainder ? null : parseMoney(goal.amount);
				if (!remainder && amount === null) {
					error = 'Bitte für jedes Ziel einen gültigen Betrag eingeben.';
					return;
				}
				targets.push({ ...details, amount });
			}
		}
		const before = tier?.goals.reduce((sum, goal) => sum + contributionTotal(goal), 0) ?? 0;
		const after = targets.reduce((sum, goal) => sum + contributionTotal(goal), 0);
		if (before > after && !confirm(`Mit dieser Änderung entfallen Zuschüsse von ${formatMoney(before - after)}. Trotzdem speichern?`)) return;
		onSave({
			id: tier?.id ?? crypto.randomUUID(), label: label.trim(), goals: targets,
			...(targets.length > 1 && { split })
		}, previews);
	}
</script>

<form class="row-editor tier-editor" bind:this={editor} onsubmit={submit} onchange={() => error = ''}>
	<p class="editor-title">{tier ? 'Stufe bearbeiten' : 'Neue Stufe'}</p>
	<div class="editor-fields">
		<label>
			<span>Name der Stufe</span>
			<input bind:value={label} required placeholder="z. B. Gemeinsame Fixkosten" />
		</label>
		<label>
			<span>Quelle des Zielbetrags</span>
			<select bind:value={useActual} onchange={() => setRemainder(false)}>
				<option value={false}>Manuelle Eingabe</option>
				<option value={true}>Actual Budget</option>
			</select>
		</label>
	</div>
	{#if useActual && settingsError}
		<p class="form-error" role="alert">{settingsError}</p>
		<button type="button" class="button secondary" onclick={loadSettings}>Erneut versuchen</button>
	{:else if useActual && !settings}
		<p role="status">Budgets werden geladen …</p>
	{:else if useActual && !settings?.budgets.length}
		<p>Verbinde zuerst ein Budget unter <a href="/?ansicht=einstellungen#actual">Einstellungen → Actual Budget</a>.</p>
	{:else}
		{#each goals as goal, index (goal)}
			<div class="editor-fields goal-fields" class:remainder class:actual={useActual}>
				<label>
					<span>Ziel {goals.length > 1 ? index + 1 : ''} (optional)</span>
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
				{#if useActual && settings}
					<label>
						<span>Actual-Budget</span>
						<select bind:value={goal.budgetId} onchange={() => {
							goal.priorities = [];
							goal.trackRemaining = false;
						}}>
							<option value="" disabled>Budget auswählen</option>
							{#each settings.budgets as budget}
								<option value={budget.id}>{budget.name}</option>
							{/each}
						</select>
					</label>
				{:else if !remainder}
					<label>
						<span>Betrag (€)</span>
						<input class="money-input" bind:value={goal.amount} required inputmode="decimal" placeholder="0,00" />
					</label>
				{/if}
				{#if goals.length > 1}
					<button
						type="button" class="text-danger" title="Ziel entfernen"
						aria-label={`Ziel ${index + 1} entfernen`}
						onclick={() => { goals.splice(index, 1); error = ''; }}
					>×</button>
				{/if}
			</div>
			{#if useActual && goal.budgetId}
				<ActualPriorities
					preview={previews.get(goal.budgetId)}
					bind:selected={goal.priorities}
					bind:trackRemaining={goal.trackRemaining}
					assignedTo={(priority) => assignedTo(index, priority)}
					onRetry={() => project(goal.budgetId)}
				/>
			{/if}
			{#if goal.original?.contributions?.length}
				<p>
					{formatMoney(contributionTotal(goal.original))} zweckgebundene Zuschüsse für {statement.personNames[goal.original.recipient.slice('person:'.length)]}.
					{#if remainder || goal.original.recipient !== goal.recipient}
						Bei dieser Änderung entfallen die Zuschüsse.
					{:else}
						Du kannst sie unter „Einnahmen“ bearbeiten.
					{/if}
				</p>
			{/if}
		{/each}
		{#if !remainder}
			<button type="button" class="add-goal" onclick={() => goals.push(draftGoal())}>
				+ Ziel hinzufügen
			</button>
		{/if}
		{#if goals.length > 1}
			<div class="editor-fields split-choice">
				<label>
					<span>Bei zu wenig Einkommen</span>
					<select bind:value={split}>
						<option value="proportional">Anteilig nach Zielbetrag</option>
						<option value="equal">Gleiche Beträge</option>
					</select>
				</label>
				{#if split === 'equal'}
					<p>Alle Ziele erhalten gleich viel. Ist ein Ziel gedeckt, teilen sich die übrigen den Rest.</p>
				{:else}
					<p>Jedes Ziel erhält denselben Prozentsatz seines Zielbetrags.</p>
				{/if}
			</div>
		{:else if !useActual && !otherRemainder}
			<label class="remainder-choice">
				<input type="checkbox" checked={remainder} onchange={(event) => setRemainder(event.currentTarget.checked)} />
				Als letzte Stufe den gesamten Restbetrag verwenden
			</label>
		{:else if !useActual && otherRemainder}
			<p>Der Rest geht an „{otherRemainder.label}“. Diese Stufe steht davor.</p>
		{/if}
		{#if goals.some((goal) => goal.recipient === 'equal')}
			<p>Bei „Gleich aufteilen“ wird der Betrag des jeweiligen Ziels gleichmäßig auf alle Personen verteilt.</p>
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

	a { color: var(--accent-dark); font-weight: 650; }

	.split-choice {
		align-items: center;
		padding-top: 12px;
		border-top: 1px solid var(--line-strong);
	}

	.goal-fields {
		--target-width: minmax(88px, .7fr);
		grid-template-columns: minmax(0, 1fr) minmax(158px, 1.25fr) var(--target-width);
		align-items: end;
		gap: 7px;
	}

	.goal-fields.actual {
		--target-width: minmax(105px, 1.25fr);
	}

	.goal-fields:has(button) {
		grid-template-columns: minmax(0, 1fr) minmax(158px, 1.25fr) var(--target-width) auto;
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
