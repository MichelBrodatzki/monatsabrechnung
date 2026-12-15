import { validActualSources } from './actual';
import { exampleTiers, personRecipient, tiersForPeople } from './tiers';
import type { ActualSource, HouseholdState, LineItem, Person, Statement, Tier } from './types';

type LegacyStatement = Omit<Statement, 'tiers' | 'incomeByPerson'> & {
	method: 'equal-total' | 'equal-pocket';
	communityCost: number;
	savings: LineItem[];
	personValues: Record<string, { income: number; need: number }>;
};

function migrateStatement(legacy: LegacyStatement): Statement {
	const { method, communityCost, personValues, savings, ...statement } = legacy;
	if (method !== 'equal-total' && method !== 'equal-pocket') throw new Error('Ungültige Verteilung.');
	const tiers: Tier[] = [
		{
			id: 'community',
			label: 'Gemeinschaftskosten',
			goals: [{ label: '', recipient: 'community', amount: communityCost }]
		},
		{
			id: 'needs',
			label: 'Persönlicher Bedarf',
			goals: statement.personIds.map((id) => ({
				label: '',
				recipient: personRecipient(id),
				amount: personValues[id].need
			}))
		}
	];
	if (savings.length) {
		tiers.push({
			id: 'savings',
			label: 'Sparziele',
			goals: savings.map(({ label, amount }) => ({ label, amount, recipient: 'community' }))
		});
	}
	tiers.push({
		id: 'pocket',
		label: 'Taschengeld',
		goals: [{ label: '', recipient: method === 'equal-total' ? 'equalize' : 'equal', amount: null }]
	});
	return {
		...statement,
		incomeByPerson: Object.fromEntries(statement.personIds.map((id) => [id, personValues[id].income])),
		tiers
	};
}

// Earlier Actual links belonged to a tier with exactly one goal. Keep the
// original amount and fetch time, including for disconnected, closed months.
function migrateActualTier(tier: Tier & { actual?: ActualSource }): Tier {
	if (tier.actual === undefined) return tier;
	const { actual, ...rest } = tier;
	if (!Array.isArray(tier.goals) || tier.goals.length !== 1 || tier.goals[0].actual !== undefined) {
		throw new Error('Ungültige Actual-Verknüpfung.');
	}
	return { ...rest, goals: [{ ...tier.goals[0], actual }] };
}

function isText(value: unknown): value is string {
	return typeof value === 'string' && value.trim().length > 0;
}

function uniqueIds(entries: { id: string }[]): boolean {
	return Array.isArray(entries) && entries.every(({ id }) => isText(id) && id !== '__proto__') &&
		new Set(entries.map(({ id }) => id)).size === entries.length;
}

function validAmounts(amounts: number[]): boolean {
	return amounts.every((value) => Number.isSafeInteger(value) && value >= 0) &&
		Number.isSafeInteger(amounts.reduce((sum, amount) => sum + amount, 0));
}

function validStatement(statement: Statement): boolean {
	const { personIds, personNames, incomeByPerson, specialIncomes, tiers } = statement;
	if (
		!/^\d{4}-(0[1-9]|1[0-2])$/.test(statement.month) ||
		!['draft', 'final'].includes(statement.status) ||
		!Array.isArray(personIds) || !personIds.length ||
		new Set(personIds).size !== personIds.length ||
		!personIds.every((id) => isText(id) && id !== '__proto__' && isText(personNames[id])) ||
		!uniqueIds(specialIncomes) || !specialIncomes.every((item) => isText(item.label)) ||
		!validAmounts([...personIds.map((id) => incomeByPerson[id]), ...specialIncomes.map((item) => item.amount)]) ||
		!uniqueIds(tiers)
	) return false;

	const recipients = new Set(['community', 'equal', ...personIds.map(personRecipient)]);
	const targets: number[] = [];
	const contributions: LineItem[] = [];
	for (const [index, tier] of tiers.entries()) {
		if (!isText(tier.label) || !Array.isArray(tier.goals) || !tier.goals.length) return false;
		if (tier.split !== undefined && tier.split !== 'proportional' && tier.split !== 'equal') return false;
		for (const { recipient, amount, label, contributions: items } of tier.goals) {
			if (typeof label !== 'string') return false;
			if (items !== undefined) {
				if (amount === null || !recipient.startsWith('person:') || !Array.isArray(items)) return false;
				contributions.push(...items);
			}
			if (amount === null) {
				if (index !== tiers.length - 1 || tier.goals.length !== 1) return false;
				if (recipient === 'equalize') continue;
			} else {
				targets.push(amount);
			}
			if (!recipients.has(recipient)) return false;
		}
	}
	return validAmounts(targets) && validActualSources(statement) &&
		uniqueIds(contributions) && contributions.every((item) => isText(item.label) && item.amount > 0) &&
		validAmounts(contributions.map((item) => item.amount));
}

// SQLite and JSON backups share the same migration and validation boundary.
// Reading old data is side-effect free. The next explicit save writes version 2.
export function parseHouseholdState(input: unknown): HouseholdState {
	const state = input as HouseholdState | {
		version: 1;
		persons: HouseholdState['persons'];
		statements: LegacyStatement[];
	};
	if ((state?.version !== 1 && state?.version !== 2) ||
		!uniqueIds(state.persons) || !state.persons.some((person) => person.active) ||
		!state.persons.every(({ name, active }) => isText(name) && typeof active === 'boolean') ||
		!uniqueIds(state.statements)
	) throw new Error('Ungültiger Haushalt.');

	const statements = state.version === 1
		? state.statements.map(migrateStatement)
		: state.statements.map((statement) => ({
			...statement,
			tiers: statement.tiers.map(migrateActualTier)
		}));
	if (!statements.every(validStatement) ||
		new Set(statements.map(({ month }) => month)).size !== statements.length
	) throw new Error('Ungültige Abrechnung.');
	return { version: 2, persons: state.persons, statements };
}

export function newStatement(month: string, people: Person[], source?: Statement): Statement {
	const now = new Date().toISOString();
	const personIds = people.map((person) => person.id);
	const tiers = source ? tiersForPeople(source.tiers, personIds) : exampleTiers(personIds);
	for (const { goals } of tiers) {
		for (const goal of goals) {
			delete goal.contributions;
			if (!goal.actual) continue;
			goal.actual.fetchedAt = null;
			goal.amount = 0;
		}
	}
	return {
		id: crypto.randomUUID(),
		month,
		status: 'draft',
		specialIncomes: [],
		tiers,
		personIds,
		personNames: Object.fromEntries(people.map(({ id, name }) => [id, name])),
		incomeByPerson: Object.fromEntries(
			personIds.map((id) => [id, source?.incomeByPerson[id] ?? 0])
		),
		notes: '',
		createdAt: now,
		updatedAt: now
	};
}
