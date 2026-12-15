<script lang="ts">
	import { hasPendingGoals, tierCategoryGroups } from './actual';
	import type { Tier } from './types';

	let { tier, locked }: { tier: Tier; locked: boolean } = $props();
	const id = $props.id();
	let trigger: HTMLButtonElement;
	let panel: HTMLDivElement;
	let groups = $derived(tierCategoryGroups(tier));
	let missing = $derived(tier.goals.some(({ actual }) => actual && !actual.categories));

	function position(event: ToggleEvent) {
		if (event.newState !== 'open') return;
		const rect = trigger.getBoundingClientRect();
		const above = rect.top > window.innerHeight / 2;
		panel.style.left = `${window.scrollX + rect.right}px`;
		panel.style.top = `${window.scrollY + (above ? rect.bottom : rect.top)}px`;
		panel.style.transform = above ? 'translateY(-100%)' : '';
	}
</script>

<div
	class="categories"
	role="group"
	onpointerleave={(event) => {
		if (event.pointerType !== 'touch') panel.hidePopover();
	}}
	onfocusout={(event) => {
		if (!event.currentTarget.contains(event.relatedTarget as Node | null)) panel.hidePopover();
	}}
>
	<button
		bind:this={trigger}
		type="button"
		aria-label={`Kategorien aus Actual Budget für ${tier.label}`}
		aria-describedby={id}
		popovertarget={id}
		onpointerenter={(event) => {
			if (event.pointerType !== 'touch') panel.showPopover({ source: trigger });
		}}
		onfocus={() => {
			if (trigger.matches(':focus-visible')) panel.showPopover({ source: trigger });
		}}
	>
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path d="M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1" />
		</svg>
	</button>
	<div bind:this={panel} {id} popover="auto" onbeforetoggle={position}>
		<strong>Kategorien aus Actual Budget</strong>
		{#each groups as { budgetName, group, names }}
			<div class="group">
				<h3>{budgetName} · {group}</h3>
				<ul>
					{#each names as name}
						<li>{name}</li>
					{/each}
				</ul>
			</div>
		{/each}
		{#if hasPendingGoals(tier)}
			<p>Die Vorschau für diesen Monat steht noch aus.</p>
		{:else if missing}
			<p>{locked ? 'Für diesen Monat wurden keine Kategorien gespeichert.' : 'Bitte Actual aktualisieren, um die Kategorien zu laden.'}</p>
		{:else if !groups.length}
			<p>Für diesen Monat ist kein Betrag vorgesehen.</p>
		{/if}
	</div>
</div>

<style>
	.categories {
		position: absolute;
		top: 39px;
		left: -3px;
	}
	button {
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		padding: 0;
		border: 0;
		border-radius: 50%;
		color: var(--accent);
		background: transparent;
	}
	button:hover, button:focus-visible, .categories:has(:popover-open) button {
		color: var(--accent-dark);
		background: var(--accent-soft);
	}
	svg {
		width: 16px;
		height: 16px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}
	[popover] {
		position: absolute;
		inset: auto;
		margin: 0;
		width: min(300px, 100vw - 76px);
		max-height: min(360px, 48dvh);
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 14px 16px;
		border: 1px solid var(--line);
		border-radius: 6px;
		background: var(--white);
		color: var(--ink);
		box-shadow: 0 6px 24px rgb(35 40 37 / 15%);
		font-size: 13px;
		line-height: 1.5;
		overflow-wrap: anywhere;
	}
	.group, p {
		margin: 9px 0 0;
		padding-top: 8px;
		border-top: 1px solid var(--line);
	}
	h3 {
		margin: 0 0 4px;
		color: var(--accent-dark);
		font-size: 12px;
		font-weight: 650;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	p {
		color: var(--muted);
		font-size: 12px;
	}
	@media print {
		.categories, [popover] { display: none; }
	}
</style>
