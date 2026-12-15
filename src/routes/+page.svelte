<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import ActualSettings from '$lib/ActualSettings.svelte';
	import { hasActualGoals, hasPendingGoals, refreshActualTiers } from '$lib/actual';
	import { previewBudget } from '$lib/actual-client';
	import Contributions from '$lib/Contributions.svelte';
	import LedgerRow from '$lib/LedgerRow.svelte';
	import { calculateStatement } from '$lib/calculation';
	import { newStatement, parseHouseholdState } from '$lib/household';
	import { formatMoney, parseMoney } from '$lib/money';
	import { tiersForPeople } from '$lib/tiers';
	import TierList from '$lib/TierList.svelte';
	import type { HouseholdState, LineItem, Person, Statement, Tier } from '$lib/types';

	type View = 'billing' | 'archive' | 'settings';
	type AddMode = 'special-income' | 'person' | 'month' | null;

	let household = $state<HouseholdState | null>(null);
	let editingKey = $state<string | null>(null);
	let addMode = $state<AddMode>(null);
	let addLabel = $state('');
	let addAmount = $state('');
	let newMonth = $state('');
	let personEditId = $state<string | null>(null);
	let personDraftName = $state('');
	let loadError = $state('');
	let formError = $state('');
	let saveStatus = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let changingStatus = $state(false);
	let refreshing = $state(false);
	let actualError = $state('');
	let saveError = $state('');
	let refreshNumber = 0;
	let saving = Promise.resolve();
	let saveTimer: ReturnType<typeof setTimeout> | undefined;

	let view = $derived<View>(
		page.url.searchParams.get('ansicht') === 'archiv'
			? 'archive'
			: page.url.searchParams.get('ansicht') === 'einstellungen'
				? 'settings'
				: 'billing'
	);
	let requestedMonth = $derived(page.url.searchParams.get('abrechnung'));
	let statements = $derived(
		[...(household?.statements ?? [])].sort((a, b) => b.month.localeCompare(a.month))
	);
	let activeStatement = $derived(
		view === 'billing'
			? requestedMonth
				? (household?.statements.find((statement) => statement.month === requestedMonth) ?? null)
				: (statements[0] ?? null)
			: null
	);
	let result = $derived(activeStatement ? calculateStatement(activeStatement) : null);
	let hasContributions = $derived(result && Object.values(result.contributionsByPerson).some(Boolean));
	let activePeople = $derived(household?.persons.filter((person) => person.active) ?? []);
	let locked = $derived(activeStatement?.status === 'final');
	let billingHref = $derived(activeStatement ? statementHref(activeStatement) : '/');

	let linked = $derived(activeStatement?.tiers.some(hasActualGoals));
	let pending = $derived(activeStatement?.tiers.some(hasPendingGoals));

	$effect(() => {
		const statement = activeStatement;
		const isDraft = statement?.status === 'draft';
		untrack(() => {
			refreshNumber++;
			actualError = '';
			refreshing = false;
			if (isDraft && linked) void refreshDraft();
		});
	});

	async function refreshDraft() {
		const statement = activeStatement;
		if (!statement || locked || changingStatus) return;
		const number = ++refreshNumber;
		const original = statement.tiers;
		refreshing = true;
		actualError = '';
		try {
			const tiers = await refreshActualTiers(statement, previewBudget);
			if (number !== refreshNumber || activeStatement !== statement || locked) return;
			// A tier may have been changed or reordered during the download.
			if (original !== statement.tiers) return void refreshDraft();
			const changed = tiers.some((tier, i) => tier.goals.some((goal, j) => {
				const previous = original[i].goals[j];
				return goal.actual && (!previous.actual?.fetchedAt ||
					previous.amount !== goal.amount || previous.actual.budgetName !== goal.actual.budgetName);
			}));
			if (changed) {
				statement.tiers = tiers;
				touchStatement();
			}
		} catch (error) {
			if (number === refreshNumber) {
				actualError = error instanceof Error ? error.message : 'Abruf fehlgeschlagen.';
			}
		} finally {
			if (number === refreshNumber) refreshing = false;
		}
	}

	onMount(() => {
		void loadState();
		return () => {
			if (saveTimer) clearTimeout(saveTimer);
		};
	});

	async function loadState() {
		try {
			const response = await fetch('/api/state');
			if (!response.ok) throw new Error('Die gespeicherten Daten konnten nicht geladen werden.');
			household = (await response.json()) as HouseholdState;
			const latestStatement = [...household.statements].sort((a, b) =>
				b.month.localeCompare(a.month)
			)[0];
			if (view === 'billing' && !requestedMonth && latestStatement) {
				await goto(statementHref(latestStatement), {
					replaceState: true,
					noScroll: true
				});
			}
			saveStatus = 'saved';
		} catch (error) {
			loadError = error instanceof Error ? error.message : 'Unbekannter Fehler';
		}
	}

	function scheduleSave() {
		if (!household) return;
		saveStatus = 'saving';
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = setTimeout(() => {
			saving = saving.then(() => saveNow());
		}, 450);
	}

	async function writeHousehold(state: HouseholdState, query = '') {
		const response = await fetch('/api/state' + query, {
			method: 'PUT',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(state)
		});
		const result = await response.json();
		if (!response.ok) throw new Error(result.error || 'Speichern fehlgeschlagen.');
		return result;
	}

	async function saveNow() {
		if (!household) return;
		try {
			await writeHousehold(household);
			saveStatus = 'saved';
			saveError = '';
		} catch (error) {
			saveStatus = 'error';
			saveError = error instanceof Error ? error.message : 'Speichern fehlgeschlagen.';
		}
	}

	function touchStatement() {
		if (!activeStatement) return;
		activeStatement.updatedAt = new Date().toISOString();
		scheduleSave();
	}

	function prepareNavigation() {
		editingKey = null;
		addMode = null;
		personEditId = null;
	}

	function statementHref(statement: Statement): string {
		return `/?abrechnung=${encodeURIComponent(statement.month)}`;
	}

	function personName(statement: Statement, personId: string): string {
		return (
			statement.personNames[personId] ??
			household?.persons.find((person) => person.id === personId)?.name ??
			'Unbekannte Person'
		);
	}

	function openRow(key: string | null) {
		editingKey = key;
		addMode = null;
	}

	function updateIncome(personId: string, amount: number) {
		if (!activeStatement || locked) return;
		activeStatement.incomeByPerson[personId] = amount;
		touchStatement();
	}

	function updateTiers(tiers: Tier[]) {
		if (!activeStatement || locked) return;
		activeStatement.tiers = tiers;
		touchStatement();
	}

	function updateSpecialIncome(item: LineItem, label: string, amount: number) {
		if (!activeStatement || locked) return;
		item.label = label;
		item.amount = amount;
		touchStatement();
	}

	function removeSpecialIncome(itemId: string) {
		if (!activeStatement || locked) return;
		activeStatement.specialIncomes = activeStatement.specialIncomes.filter(
			(item) => item.id !== itemId
		);
		editingKey = null;
		touchStatement();
	}

	function beginAdd(mode: AddMode) {
		editingKey = null;
		addMode = addMode === mode ? null : mode;
		addLabel = '';
		addAmount = '';
		formError = '';
	}

	function addSpecialIncome(event: SubmitEvent) {
		event.preventDefault();
		if (!activeStatement || locked) return;
		const amount = parseMoney(addAmount);
		if (!addLabel.trim() || amount === null || amount < 0) {
			formError = 'Bitte Bezeichnung und einen gültigen Betrag eingeben.';
			return;
		}
		const item: LineItem = {
			id: crypto.randomUUID(),
			label: addLabel.trim(),
			amount
		};
		activeStatement.specialIncomes.push(item);
		addMode = null;
		touchStatement();
	}

	async function toggleFinalStatus() {
		if (!activeStatement || !household || changingStatus || refreshing) return;
		if (locked && !confirm('Soll die abgeschlossene Abrechnung wieder bearbeitbar werden?')) return;
		const query = `?${locked ? 'reopen' : 'close'}=${encodeURIComponent(activeStatement.id)}`;
		changingStatus = true;
		saveError = '';
		const unsaved = saveStatus !== 'saved';
		if (saveTimer) clearTimeout(saveTimer);
		try {
			await saving;
			// Persist edits first so a failed refresh cannot lose an unsaved draft.
			if (unsaved) {
				await writeHousehold(household);
				saveStatus = 'saved';
			}
			const result = await writeHousehold(household, query);
			household = result.state;
			editingKey = null;
			addMode = null;
			saveStatus = 'saved';
		} catch (error) {
			if (saveStatus === 'saving') saveStatus = 'error';
			saveError = error instanceof Error ? error.message : 'Speichern fehlgeschlagen.';
		} finally {
			changingStatus = false;
		}
	}

	function deleteDraftStatement() {
		if (!household || !activeStatement || activeStatement.status !== 'draft') return;
		if (!confirm(`Entwurf für ${monthLabel(activeStatement.month)} endgültig löschen?`)) return;

		const deletedId = activeStatement.id;
		household.statements = household.statements.filter((statement) => statement.id !== deletedId);
		editingKey = null;
		addMode = null;
		scheduleSave();
		void goto('/?ansicht=archiv');
	}

	function startPersonEdit(person: Person) {
		addMode = null;
		personEditId = personEditId === person.id ? null : person.id;
		personDraftName = person.name;
		formError = '';
	}

	function renamePerson(event: SubmitEvent, personId: string) {
		event.preventDefault();
		if (!household || !personDraftName.trim()) {
			formError = 'Bitte einen Namen eingeben.';
			return;
		}
		const person = household.persons.find((entry) => entry.id === personId);
		if (!person) return;
		person.name = personDraftName.trim();
		for (const statement of household.statements.filter((entry) => entry.status === 'draft')) {
			if (statement.personIds.includes(personId)) {
				statement.personNames[personId] = person.name;
			}
		}
		personEditId = null;
		scheduleSave();
	}

	function addPerson(event: SubmitEvent) {
		event.preventDefault();
		if (!household || !addLabel.trim()) {
			formError = 'Bitte einen Namen eingeben.';
			return;
		}
		const id = crypto.randomUUID();
		const person: Person = {
			id,
			name: addLabel.trim(),
			active: true,
			createdAt: new Date().toISOString()
		};
		household.persons.push(person);
		for (const statement of household.statements.filter((entry) => entry.status === 'draft')) {
			statement.personIds.push(id);
			statement.personNames[id] = person.name;
			statement.incomeByPerson[id] = 0;
		}
		addMode = null;
		scheduleSave();
	}

	function removePerson(personId: string) {
		if (!household || activePeople.length <= 1) {
			formError = 'Mindestens eine Person muss aktiv bleiben.';
			return;
		}
		if (!confirm('Person samt Einkommen und eigenen Zielen aus offenen und zukünftigen Abrechnungen entfernen?')) return;
		const person = household.persons.find((entry) => entry.id === personId);
		if (!person) return;
		person.active = false;
		for (const statement of household.statements.filter((entry) => entry.status === 'draft')) {
			statement.personIds = statement.personIds.filter((id) => id !== personId);
			statement.tiers = tiersForPeople(statement.tiers, statement.personIds);
			delete statement.incomeByPerson[personId];
			delete statement.personNames[personId];
		}
		personEditId = null;
		scheduleSave();
	}

	function suggestNextMonth(): string {
		const sourceMonth = statements[0]?.month ?? new Date().toISOString().slice(0, 7);
		const [year, month] = sourceMonth.split('-').map(Number);
		const date = new Date(Date.UTC(year, month, 1));
		return date.toISOString().slice(0, 7);
	}

	function beginNewMonth() {
		addMode = 'month';
		newMonth = suggestNextMonth();
		formError = '';
	}

	function createMonth(event: SubmitEvent) {
		event.preventDefault();
		if (!household || !newMonth) return;
		if (household.statements.some((statement) => statement.month === newMonth)) {
			formError = 'Für diesen Monat existiert bereits eine Abrechnung.';
			return;
		}
		const statement = newStatement(newMonth, activePeople, statements[0]);
		household.statements.push(statement);
		addMode = null;
		scheduleSave();
		void goto(statementHref(statement));
	}

	function changeStatement(event: Event) {
		const statementId = (event.currentTarget as HTMLSelectElement).value;
		const statement = household?.statements.find((entry) => entry.id === statementId);
		if (!statement) return;
		editingKey = null;
		addMode = null;
		void goto(statementHref(statement));
	}

	function exportBackup() {
		if (!household) return;
		const blob = new Blob([JSON.stringify(household, null, 2)], { type: 'application/json' });
		const link = document.createElement('a');
		link.href = URL.createObjectURL(blob);
		link.download = `monatsabrechnung-${new Date().toISOString().slice(0, 10)}.json`;
		link.click();
		URL.revokeObjectURL(link.href);
	}

	async function importBackup(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file || !confirm('Die aktuelle Datenbank durch diese Sicherung ersetzen?')) return;
		try {
			const imported = parseHouseholdState(JSON.parse(await file.text()));
			if (saveTimer) clearTimeout(saveTimer);
			await saving;
			await writeHousehold(imported, '?restore=1');
			household = imported;
			saveStatus = 'saved';
			saveError = '';
			const latestStatement = [...imported.statements].sort((a, b) =>
				b.month.localeCompare(a.month)
			)[0];
			if (latestStatement) await goto(statementHref(latestStatement));
			formError = '';
		} catch {
			formError = 'Die Sicherungsdatei konnte nicht gelesen werden.';
		} finally {
			input.value = '';
		}
	}

	function monthLabel(month: string): string {
		const [year, monthIndex] = month.split('-').map(Number);
		return new Intl.DateTimeFormat('de-DE', {
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(new Date(Date.UTC(year, monthIndex - 1, 1)));
	}
</script>

<svelte:head>
	<title>Monatsabrechnung</title>
	<meta
		name="description"
		content="Gemeinsames Einkommen monatlich nach Priorität auf gemeinsame und persönliche Ziele verteilen."
	/>
</svelte:head>

<header class="topbar" inert={changingStatus}>
	<a class="brand" href={billingHref} onclick={prepareNavigation}>
		<span class="brand-mark" aria-hidden="true"></span>
		<span>Monatsabrechnung</span>
	</a>
	<nav aria-label="Hauptnavigation">
		<a class:active={view === 'billing'} href={billingHref} onclick={prepareNavigation}>
			Abrechnung
		</a>
		<a class:active={view === 'archive'} href="/?ansicht=archiv" onclick={prepareNavigation}>
			Archiv
		</a>
		<a
			class:active={view === 'settings'}
			href="/?ansicht=einstellungen"
			onclick={prepareNavigation}
		>
			Einstellungen
		</a>
	</nav>
	<div class="top-actions">
		{#if view === 'billing' && activeStatement}
			<button class="print-button" type="button" disabled={pending} onclick={() => window.print()}>Druckansicht</button>
		{/if}
		{#if page.data.authMode === 'oidc' && page.data.user}
			<span class="auth-user" title={page.data.user.displayName}>
				{page.data.user.displayName}
			</span>
			<form method="POST" action="/auth/logout">
				<button class="logout-button" type="submit">Abmelden</button>
			</form>
		{/if}
	</div>
</header>

{#if loadError}
	<main class="center-state">
		<h1>Die App konnte nicht gestartet werden</h1>
		<p>{loadError}</p>
		<button class="button primary-small" type="button" onclick={loadState}>Erneut versuchen</button>
	</main>
{:else if !household}
	<main class="center-state" aria-live="polite">
		<p>Monatsabrechnungen werden geladen …</p>
	</main>
{:else if view === 'billing' && activeStatement && result}
	<main>
		<article class="sheet billing-sheet" inert={changingStatus}>
			<header class="sheet-heading">
				<div>
					<p class="eyebrow">Monatliche Verteilung</p>
					<h1>Monatsabrechnung</h1>
				</div>
				<label class="month-control">
					<span>Abrechnungsmonat</span>
					<select value={activeStatement.id} onchange={changeStatement}>
						{#each statements as statement}
							<option value={statement.id}>{monthLabel(statement.month)}</option>
						{/each}
					</select>
				</label>
			</header>

			{#if linked && !locked}
				<div class="actual-refresh">
					<div role="status">
						<strong>Actual Budget</strong>
						{#if changingStatus}
							Die Zielbeträge werden abgerufen und festgeschrieben …
						{:else if refreshing}
							Die Zielbeträge werden aktualisiert …
						{:else if pending}
							Zielbeträge fehlen. Die Verteilung ist noch nicht verfügbar.
						{:else if actualError}
							Aktualisierung fehlgeschlagen. Die zuletzt geladenen Beträge bleiben erhalten.
						{:else}
							Beim Abschließen werden die Beträge erneut abgerufen und festgeschrieben.
						{/if}
						{#if actualError}<p class="form-error">{actualError}</p>{/if}
					</div>
					<button class="button secondary" type="button" disabled={refreshing} onclick={refreshDraft}>Actual aktualisieren</button>
				</div>
			{/if}

			<section class="summary-strip" aria-label="Übersicht">
				<div>
					<span>Gesamteinkommen</span>
					<strong>{formatMoney(result.totalIncome)}</strong>
				</div>
				<div>
					<span>{hasContributions ? 'Feste Ziele nach Zuschüssen' : 'Feste Zielbeträge'}</span>
					<strong>{pending ? '–' : formatMoney(result.fixedTargetTotal)}</strong>
				</div>
				<div class:negative={!pending && result.shortfall > 0}>
					{#if pending}
						<span>Restbetrag</span>
						<strong>–</strong>
					{:else if result.shortfall > 0}
						<span>Offene Zielbeträge</span>
						<strong>{formatMoney(result.shortfall)}</strong>
					{:else if result.tiers.at(-1)?.target === null}
						<span>Rest für {activeStatement.tiers.at(-1)?.label}</span>
						<strong>{formatMoney(result.totalIncome - result.fixedTargetTotal)}</strong>
					{:else}
						<span>Noch nicht verteilt</span>
						<strong>{formatMoney(result.unallocated)}</strong>
					{/if}
				</div>
			</section>

			{#if locked}
				<div class="locked-banner">
					Diese Abrechnung ist abgeschlossen. Sie kann gedruckt oder wieder als Entwurf geöffnet werden.
				</div>
			{/if}

			<div class="workgrid">
				<div class="ledger-column">
					<section class="section">
						<div class="section-title">
							<h2>01 — Einnahmen</h2>
							<span>{activeStatement.personIds.length + activeStatement.specialIncomes.length} Positionen</span>
						</div>
						<div class="ledger">
							{#each activeStatement.personIds as personId (personId)}
								<LedgerRow
									rowKey={`income-${personId}`}
									label={personName(activeStatement, personId)}
									hint="Einkommen"
									amount={activeStatement.incomeByPerson[personId]}
									disabled={locked}
									{editingKey}
									onOpen={openRow}
									onSave={(_, amount) => updateIncome(personId, amount)}
								/>
							{/each}
							{#each activeStatement.specialIncomes as item (item.id)}
								<LedgerRow
									rowKey={`special-${item.id}`}
									label={item.label}
									hint="Sondereinnahme"
									amount={item.amount}
									mode="full"
									disabled={locked}
									{editingKey}
									onOpen={openRow}
									onSave={(label, amount) => updateSpecialIncome(item, label, amount)}
									onDelete={() => removeSpecialIncome(item.id)}
								/>
							{/each}
							<div class="ledger-total">
								<strong>Gesamteinkommen</strong><span></span><strong>{formatMoney(result.totalIncome)}</strong>
							</div>
						</div>
						{#if !locked}
							<button class="add-row" type="button" onclick={() => beginAdd('special-income')}>
								Sondereinnahme hinzufügen
							</button>
							{#if addMode === 'special-income'}
								<form class="add-editor" onsubmit={addSpecialIncome}>
									<p class="editor-title">Neue Sondereinnahme</p>
									<div class="editor-fields">
										<label><span>Bezeichnung</span><input bind:value={addLabel} placeholder="z. B. Geschenk" /></label>
										<label><span>Betrag</span><input class="money-input" bind:value={addAmount} inputmode="decimal" placeholder="0,00" /></label>
									</div>
									{#if formError}<p class="form-error">{formError}</p>{/if}
									<div class="editor-actions">
										<span></span>
										<div class="button-group">
											<button class="button secondary" type="button" onclick={() => (addMode = null)}>Abbrechen</button>
											<button class="button primary-small" type="submit">Übernehmen</button>
										</div>
									</div>
								</form>
							{/if}
						{/if}
						<Contributions
							statement={activeStatement}
							{editingKey}
							onOpen={openRow}
							onChange={updateTiers}
						/>
					</section>

					{#key activeStatement.id}
						<TierList
							statement={activeStatement}
							allocations={result.tiers}
							{editingKey}
							onOpen={openRow}
							onChange={updateTiers}
						/>
					{/key}
				</div>

				<aside>
					{#if pending}
						<p class="rounding-note">Verteilung und Überweisungen erscheinen, sobald alle Zielbeträge für diesen Monat vorliegen.</p>
					{:else}
						<section class="section">
							<div class="section-title">
								<h2>03 — Verteilung</h2>
								<span>Tatsächliche Beträge</span>
							</div>
							<div class="calculation">
								<div><span></span><span>Gemeinsame Ziele</span><strong>{formatMoney(result.communityTotal)}</strong></div>
								<div><span>+</span><span>Persönliche Ziele</span><strong>{formatMoney(result.distributedTotal - result.communityTotal)}</strong></div>
								<div class="calculation-result"><span>=</span><span>Verteilt</span><strong>{formatMoney(result.distributedTotal)}</strong></div>
							</div>
							{#if result.shortfall > 0}
								<p class="warning-note">
									Für die festen Ziele fehlen {formatMoney(result.shortfall)}. Das gesamte Einkommen ist verteilt.
								</p>
							{:else if result.unallocated > 0}
								<p class="rounding-note">
									{formatMoney(result.unallocated)} bleiben ohne Zuordnung auf dem Gemeinschaftskonto.
									{#if !locked}Eine letzte Stufe kann den gesamten Restbetrag aufnehmen.{/if}
								</p>
							{/if}
						</section>

						<section class="section">
							<div class="section-title">
								<h2>04 — Überweisungen</h2>
								<span>Pro Person</span>
							</div>
							<div class="distribution">
								<div class="result-table">
									{#each activeStatement.personIds as personId (personId)}
										{@const communityTransfer = result.communityTransferByPerson[personId] ?? 0}
										<div class="person-result">
											<div class="person-breakdown">
												<strong>{personName(activeStatement, personId)}</strong>
												<span>
													{formatMoney(activeStatement.incomeByPerson[personId])} Einkommen
												</span>
												{#if result.contributionsByPerson[personId]}
													<span>+ {formatMoney(result.contributionsByPerson[personId])} zweckgebunden</span>
												{/if}
											</div>
											<div class="person-receives">
												<span>Persönlich verfügbar</span>
												<strong>{formatMoney(result.personalTotalByPerson[personId] ?? 0)}</strong>
											</div>
											<div class:incoming-transfer={communityTransfer < 0} class="person-transfer">
												<span>
													{communityTransfer >= 0
														? 'Ans Gemeinschaftskonto überweisen'
														: 'Vom Gemeinschaftskonto erhalten'}
												</span>
												<strong>{formatMoney(Math.abs(communityTransfer))}</strong>
											</div>
										</div>
									{/each}
								</div>

								<div class="community-transfer-total">
									<span>Auf dem Gemeinschaftskonto verbleiben</span>
									<strong>{formatMoney(result.communityTotal + result.unallocated)}</strong>
								</div>
								{#if result.specialIncomeTotal > 0}
									<p class="transfer-note">
										{formatMoney(result.specialIncomeTotal)} Sondereinnahmen werden direkt auf dem Gemeinschaftskonto berücksichtigt.
									</p>
								{/if}
								{#if result.roundingToCommunity > 0}
									<p class="transfer-note">
										Im gemeinsamen Betrag sind {formatMoney(result.roundingToCommunity)} Rundungsrest aus der gleichmäßigen Verteilung enthalten.
									</p>
								{/if}
							</div>
						</section>
					{/if}

					{#if saveError}<p class="warning-note" role="alert">{saveError}</p>{/if}
					<div class="statement-actions">
						<p>
							{activeStatement.status === 'final' ? 'Abgeschlossen' : 'Entwurf'} ·
							{saveStatus === 'saving'
								? ' wird gespeichert'
								: saveStatus === 'error'
									? ' Speichern fehlgeschlagen'
									: ' gespeichert'}
						</p>
						<div class="statement-action-buttons">
							{#if activeStatement.status === 'draft'}
								<button class="text-danger" type="button" onclick={deleteDraftStatement}>
									Entwurf löschen
								</button>
							{/if}
							<button class="button primary" type="button" disabled={refreshing || changingStatus} onclick={toggleFinalStatus}>
								{changingStatus ? 'Wird gespeichert …' : activeStatement.status === 'final'
									? 'Wieder als Entwurf öffnen'
									: 'Abrechnung abschließen'}
							</button>
						</div>
					</div>
				</aside>
			</div>
		</article>
	</main>
{:else if view === 'archive'}
	<main>
		<article class="sheet archive-sheet">
			<header class="sheet-heading">
				<div>
					<p class="eyebrow">Vergangene Monate</p>
					<h1>Archiv</h1>
				</div>
				<button class="button primary-small" type="button" onclick={beginNewMonth}>Neuen Monat anlegen</button>
			</header>

			{#if addMode === 'month'}
				<form class="new-month-form" onsubmit={createMonth}>
					<label><span>Abrechnungsmonat</span><input type="month" bind:value={newMonth} required /></label>
					<div class="button-group">
						<button class="button secondary" type="button" onclick={() => (addMode = null)}>Abbrechen</button>
						<button class="button primary-small" type="submit">Monat anlegen</button>
					</div>
					{#if formError}<p class="form-error">{formError}</p>{/if}
				</form>
			{/if}

			<div class="archive-list">
				<div class="archive-header">
					<span>Monat</span><span>Einkommen</span><span>Gemeinsame Ziele</span><span>Status</span>
				</div>
				{#each statements as statement (statement.id)}
					{@const archiveResult = calculateStatement(statement)}
					<a class="archive-row" href={statementHref(statement)} onclick={prepareNavigation}>
						<strong>{monthLabel(statement.month)}</strong>
						<span>{formatMoney(archiveResult.totalIncome)}</span>
						<span>{statement.tiers.some(hasPendingGoals) ? '–' : formatMoney(archiveResult.communityTotal)}</span>
						<span>{statement.status === 'final' ? 'Abgeschlossen' : 'Entwurf'}</span>
					</a>
				{/each}
			</div>
		</article>
	</main>
{:else if view === 'settings'}
	<main>
		<article class="sheet settings-sheet">
			<header class="sheet-heading">
				<div>
					<p class="eyebrow">Haushalt</p>
					<h1>Einstellungen</h1>
				</div>
			</header>
			<p class="settings-intro">
				Neue Personen erhalten in allen offenen und zukünftigen Abrechnungen eine eigene Einkommenszeile. Du kannst ihnen Ziele zuweisen. An gleich aufgeteilten Beträgen nehmen sie automatisch teil.
			</p>

			<section class="settings-section">
				<div class="section-title">
					<h2>Personen</h2>
					<span>{activePeople.length} Personen</span>
				</div>
				<div class="person-definitions">
					{#each activePeople as person (person.id)}
						<button class="person-definition" type="button" onclick={() => startPersonEdit(person)}>
							<strong>{person.name}</strong>
							<span>Einkommen und persönliche Ziele</span>
						</button>
						{#if personEditId === person.id}
							<form class="person-editor" onsubmit={(event) => renamePerson(event, person.id)}>
								<p class="editor-title">Person bearbeiten</p>
								<p class="locked-description">
									Der neue Name wird in offenen Abrechnungen übernommen. Abgeschlossene Monate behalten ihren bisherigen Namen.
								</p>
								<div class="editor-fields single">
									<label><span>Name</span><input bind:value={personDraftName} /></label>
								</div>
								{#if formError}<p class="form-error">{formError}</p>{/if}
								<div class="editor-actions">
									<button class="text-danger" type="button" onclick={() => removePerson(person.id)}>Person entfernen</button>
									<div class="button-group">
										<button class="button secondary" type="button" onclick={() => (personEditId = null)}>Abbrechen</button>
										<button class="button primary-small" type="submit">Änderungen übernehmen</button>
									</div>
								</div>
							</form>
						{/if}
					{/each}
				</div>
				<button class="add-row" type="button" onclick={() => beginAdd('person')}>Person hinzufügen</button>
				{#if addMode === 'person'}
					<form class="add-editor" onsubmit={addPerson}>
						<p class="editor-title">Neue Person</p>
						<div class="editor-fields single">
							<label><span>Name</span><input bind:value={addLabel} /></label>
						</div>
						{#if formError}<p class="form-error">{formError}</p>{/if}
						<div class="editor-actions">
							<span></span>
							<div class="button-group">
								<button class="button secondary" type="button" onclick={() => (addMode = null)}>Abbrechen</button>
								<button class="button primary-small" type="submit">Person anlegen</button>
							</div>
						</div>
					</form>
				{/if}
			</section>

			<ActualSettings />

			<section class="settings-section backup-section">
				<div class="section-title">
					<h2>Datensicherung</h2>
					<span>JSON-Datei</span>
				</div>
				<p>
					Exportiere regelmäßig eine Sicherung. Beim Import werden Personen und Abrechnungen ersetzt. Verbindungen zu Actual Budget bleiben erhalten.
				</p>
				<div class="backup-actions">
					<button class="button secondary" type="button" onclick={exportBackup}>Sicherung exportieren</button>
					<label class="button secondary file-button">
						Sicherung importieren
						<input type="file" accept="application/json,.json" onchange={importBackup} />
					</label>
				</div>
				{#if formError}<p class="form-error">{formError}</p>{/if}
			</section>
		</article>
	</main>
{:else if view === 'billing'}
	<main class="center-state">
		<h1>Abrechnung nicht gefunden</h1>
		<p>Unter diesem Link ist keine Abrechnung gespeichert.</p>
		<a class="button primary-small" href="/?ansicht=archiv">Zum Archiv</a>
	</main>
{/if}
