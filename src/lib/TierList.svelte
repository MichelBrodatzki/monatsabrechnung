<script lang="ts">
	import { hasActualGoals, hasPendingGoals, priorityLabel, updateRemainingGoals, type PreviewCache } from './actual';
	import ActualCategories from './ActualCategories.svelte';
	import { formatMoney } from './money';
	import { contributionTotal, incomeTarget, isRemainder, moveTier, saveTier } from './tiers';
	import TierEditor from './TierEditor.svelte';
	import type { Goal, Recipient, Statement, Tier, TierAllocation } from './types';

	let {
		statement, allocations, editingKey, onOpen, onChange
	}: {
		statement: Statement;
		allocations: TierAllocation[];
		editingKey: string | null;
		onOpen: (key: string | null) => void;
		onChange: (tiers: Tier[]) => void;
	} = $props();

	let tiers = $derived(statement.tiers);
	let pending = $derived(tiers.some(hasPendingGoals));
	let locked = $derived(statement.status === 'final');

	function recipientName(recipient: Recipient) {
		if (recipient === 'community') return 'Gemeinschaftskonto';
		if (recipient === 'equal') return 'Gleich auf alle verteilt';
		if (recipient === 'equalize') return 'Ausgleich der persönlichen Beträge';
		return statement.personNames[recipient.slice('person:'.length)];
	}

	function goalCaption(goal: Goal) {
		const recipient = recipientName(goal.recipient);
		return goal.label ? `${goal.label} · ${recipient}` : recipient;
	}

	function save(tier: Tier, previews: PreviewCache) {
		onChange(updateRemainingGoals(tiers, saveTier(tiers, tier), previews));
		onOpen(null);
	}

	function remove(tier: Tier) {
		const contents = tier.goals.some(contributionTotal) ? 'Zielen und Zuschüssen' : 'Zielen';
		if (confirm(`Stufe „${tier.label}“ mit allen ${contents} löschen?`)) {
			onChange(updateRemainingGoals(tiers, tiers.filter((entry) => entry.id !== tier.id)));
			onOpen(null);
		}
	}
</script>

<section class="section">
	<div class="section-title">
		<h2>02 — Ziele nach Priorität</h2>
		<span>{tiers.length} {tiers.length === 1 ? 'Stufe' : 'Stufen'}</span>
	</div>
	<p class="instructions">
		Das Einkommen fließt von oben nach unten. Bei mehreren Zielen kannst du je Stufe wählen, wie ein knapper Betrag verteilt wird.
	</p>
	<div class="ledger">
		{#each tiers as tier, index (tier.id)}
			{@const allocation = allocations[index]}
			{@const target = allocation.target}
			{@const incomplete = !pending && target !== null && allocation.funded < target}
			{@const awaitingAmount = hasPendingGoals(tier)}
			{@const amount = pending ? (awaitingAmount ? null : target) : allocation.funded}
			{@const key = 'tier-' + tier.id}
			{@const editing = !locked && editingKey === key}
			<div class="tier" class:editing class:incomplete class:empty={incomplete && !allocation.funded}>
				<button
					class="tier-detail"
					type="button"
					disabled={locked}
					aria-expanded={editing}
					title={locked ? undefined : 'Stufe bearbeiten'}
					onclick={() => onOpen(editing ? null : key)}
				>
					<span class="priority">{index + 1}</span>
					<span class="tier-info">
						<span class="line heading">
							<strong>{tier.label}</strong>
							<strong class="amount">{amount === null ? '–' : formatMoney(amount)}</strong>
						</span>
						<span class="line caption">
							<span>
								{#if tier.goals.length > 1}
									{tier.goals.length} Ziele · {tier.split === 'equal' ? 'Gleiche Beträge' : 'Anteilig'} bei Engpass
								{:else}
									{goalCaption(tier.goals[0])}
								{/if}
							</span>
							{#if target === null}
								<span class="state">Restbetrag</span>
							{:else if pending}
								<span class="state">{awaitingAmount ? 'Ausstehend' : 'Zielbetrag'}</span>
							{:else if incomplete}
								<span class="state">von {formatMoney(target)}</span>
							{:else}
								<span class="state">{target === 0 && !tier.goals.some(contributionTotal) ? 'Kein Betrag' : 'Gedeckt'}</span>
							{/if}
						</span>
						{#if !pending && target !== null && target > 0}
							<span class="track" aria-hidden="true">
								<span style:width={`${100 * allocation.funded / target}%`}></span>
							</span>
						{/if}
						{#each tier.goals as goal, i}
							{@const net = incomeTarget(goal)}
							{@const contribution = contributionTotal(goal)}
							{#if tier.goals.length > 1}
								<span class="line goal">
									<span>{goalCaption(goal)}</span>
									<span class="amount">
										{goal.actual?.fetchedAt === null ? '–' : formatMoney(pending ? net ?? 0 : allocation.goalAmounts[i])}
										{#if !pending && net !== allocation.goalAmounts[i]} von {formatMoney(net ?? 0)}{/if}
									</span>
								</span>
							{/if}
							{#if goal.actual}
								<span class="line goal source">
									<span>Actual · {goal.actual.budgetName} · {priorityLabel(goal.actual)}</span>
									{#if locked}<span>Festgeschrieben</span>{/if}
								</span>
							{/if}
							{#if contribution && goal.amount !== null && goal.actual?.fetchedAt !== null}
								<span class="line goal contribution">
									<span>Ziel {formatMoney(goal.amount)} · Zuschuss {formatMoney(contribution)}</span>
									<span>Bedarf aus Einkommen {formatMoney(net ?? 0)}</span>
								</span>
								{#if contribution > goal.amount}
									<span class="line goal">{formatMoney(contribution - goal.amount)} bleiben zweckgebunden übrig.</span>
								{/if}
							{/if}
						{/each}
						{#if !pending && allocation.equalizedShares}
							{#each statement.personIds as id}
								<span class="line goal">
									<span>{statement.personNames[id]}</span>
									<span class="amount">{formatMoney(allocation.equalizedShares[id])}</span>
								</span>
							{/each}
						{/if}
					</span>
					{#if !locked}
						<svg class="edit-icon" viewBox="0 0 24 24" aria-hidden="true">
							<path d="M4 20l4.6-1.1L20 7.5a2.48 2.48 0 0 0-3.5-3.5L5.1 15.4 4 20ZM14 6.5 17.5 10"/>
						</svg>
					{/if}
				</button>
				{#if hasActualGoals(tier)}
					<ActualCategories {tier} {locked} />
				{/if}
				{#if !locked && !isRemainder(tier)}
					<div class="reorder">
						<button type="button" disabled={index === 0}
							aria-label={`${tier.label} nach oben`} title="Nach oben"
							onclick={() => onChange(moveTier(tiers, index, -1))}>
							<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
						</button>
						<button type="button" disabled={!tiers[index + 1] || isRemainder(tiers[index + 1])}
							aria-label={`${tier.label} nach unten`} title="Nach unten"
							onclick={() => onChange(moveTier(tiers, index, 1))}>
							<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
						</button>
					</div>
				{/if}
			</div>
			{#if editing}
				<TierEditor {statement} {tier} onSave={save} onCancel={() => onOpen(null)} onDelete={() => remove(tier)} />
			{/if}
		{/each}
		{#if !locked}
			<button class="add-row" type="button" aria-expanded={editingKey === 'new-tier'}
				onclick={() => onOpen(editingKey === 'new-tier' ? null : 'new-tier')}>
				+ Stufe hinzufügen
			</button>
			{#if editingKey === 'new-tier'}
				<TierEditor {statement} onSave={save} onCancel={() => onOpen(null)} />
			{/if}
		{/if}
	</div>
</section>

<style>
	.instructions {
		margin-bottom: 12px;
		color: var(--muted);
		font-size: 12px;
		line-height: 1.5;
	}
	.tier {
		--status: var(--accent);
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 32px;
		align-items: center;
		border-bottom: 1px solid var(--line);
		break-inside: avoid;
	}
	.tier.incomplete {
		--status: var(--warning);
	}
	.tier.empty {
		--status: var(--muted);
	}
	.tier button {
		padding: 0;
		border: 0;
		background: transparent;
		color: inherit;
	}
	.tier button:disabled {
		cursor: default;
	}
	.tier button:not(:disabled):hover, .tier.editing {
		background: var(--accent-soft);
	}
	.tier .tier-detail {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 13px 0;
		text-align: left;
	}
	.tier-detail:disabled {
		grid-column: 1 / -1;
	}
	.priority {
		min-width: 24px;
		padding: 5px;
		color: var(--status);
		background: var(--accent-soft);
		font: 650 12px/14px var(--mono);
		border-radius: 50%;
		text-align: center;
	}
	.incomplete .priority {
		background: #f3e9dc;
	}
	.empty .priority {
		background: #e9e9e5;
	}
	.tier-info {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 5px;
	}
	.line {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 6px 12px;
		font-size: 13px;
		line-height: 1.3;
		overflow-wrap: anywhere;
	}
	.line strong {
		font-weight: 630;
	}
	.amount {
		font-family: var(--mono);
		font-variant-numeric: tabular-nums;
		letter-spacing: -.02em;
		text-align: right;
	}
	.heading .amount, .state {
		white-space: nowrap;
	}
	.caption, .goal {
		color: var(--muted);
		font-size: 12px;
	}
	.goal .amount {
		color: var(--ink);
	}
	.source {
		margin-top: -2px;
		font-size: 11px;
	}
	.contribution {
		color: var(--accent-dark);
		flex-wrap: wrap;
	}
	.state {
		color: var(--status);
		font-size: 11px;
		font-weight: 600;
	}
	.track {
		height: 3px;
		margin: 2px 0;
		background: #e1e4df;
	}
	.track span {
		display: block;
		height: 100%;
		background: var(--status);
	}
	.reorder {
		align-self: start;
		display: grid;
		margin-top: 6px;
	}
	.reorder button {
		display: grid;
		place-items: center;
		height: 28px;
		color: var(--accent-dark);
	}
	.reorder button:disabled {
		opacity: .2;
	}
	svg {
		width: 18px;
		height: 18px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.edit-icon {
		width: 15px;
		margin: 7px 6px;
		color: var(--muted);
	}
	@media (max-width: 600px) {
		.tier .tier-detail {
			gap: 7px;
			padding-right: 6px;
		}
		.edit-icon {
			display: none;
		}
		.goal, .caption, .heading {
			flex-wrap: wrap;
		}
		.line > :last-child:not(:only-child) {
			margin-left: auto;
		}
	}
	@media print {
		.instructions, .edit-icon, .reorder {
			display: none;
		}
		.tier .tier-detail {
			grid-column: 1 / -1;
			padding: 6px 0;
			gap: 8px;
		}
		.tier-info {
			gap: 2px;
		}
		.line {
			font-size: 10px;
		}
		.caption, .state, .goal, .priority {
			font-size: 9px;
		}
		.priority {
			padding: 2px;
			min-width: 18px;
		}
		.track {
			margin: 0;
			height: 2px;
		}
	}
</style>
