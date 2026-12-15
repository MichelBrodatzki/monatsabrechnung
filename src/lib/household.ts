import { validActualSources } from './actual';
import { exampleTiers, personRecipient, tiersForPeople } from './tiers';
import type { ActualSource, Contribution, HouseholdState, LineItem, Person, Statement, Tier } from './types';

type StatementV2 = Omit<Statement, 'personalIncomes'> & {
	incomeByPerson: Record<string, number>;
};

type StatementV1 = Omit<StatementV2, 'tiers' | 'incomeByPerson'> & {
	method: 'equal-total' | 'equal-pocket';
	communityCost: number;
	savings: LineItem[];
	personValues: Record<string, { income: number; need: number }>;
};

function migrateStatement(legacy: StatementV1): StatementV2 {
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

function migrateIncomes({ incomeByPerson, ...statement }: StatementV2): Statement {
	return {
		...statement,
		// Repeated reads must produce identical IDs for the server's frozen snapshot check.
		personalIncomes: statement.personIds.map((personId) => ({
			id: `income-${personId}`, personId, label: 'Einkommen', amount: incomeByPerson[personId]
		}))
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
	const { personIds, personNames, personalIncomes, specialIncomes, tiers } = statement;
	if (
		!/^\d{4}-(0[1-9]|1[0-2])$/.test(statement.month) ||
		!['draft', 'final'].includes(statement.status) ||
		!Array.isArray(personIds) || !personIds.length ||
		new Set(personIds).size !== personIds.length ||
		!personIds.every((id) => isText(id) && id !== '__proto__' && isText(personNames[id])) ||
		!uniqueIds(personalIncomes) || !personalIncomes.every(({ personId, label, oneTime }) =>
			personIds.includes(personId) && isText(label) && (oneTime === undefined || typeof oneTime === 'boolean')
		) ||
		!uniqueIds(specialIncomes) || !specialIncomes.every((item) => isText(item.label)) ||
		!validAmounts([...personalIncomes, ...specialIncomes].map((item) => item.amount)) ||
		!uniqueIds(tiers)
	) return false;

	const recipients = new Set(['community', 'equal', ...personIds.map(personRecipient)]);
	const targets: number[] = [];
	const contributions: Contribution[] = [];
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
		uniqueIds(contributions) && contributions.every(({ label, amount, recurring }) =>
			isText(label) && amount > 0 && (recurring === undefined || typeof recurring === 'boolean')
		) &&
		validAmounts(contributions.map((item) => item.amount));
}

// SQLite and JSON backups share the same migration and validation boundary.
// Reading old data is side-effect free. The next explicit save writes version 3.
export function parseHouseholdState(input: unknown): HouseholdState {
	const state = input as HouseholdState
		| { version: 1; persons: Person[]; statements: StatementV1[] }
		| { version: 2; persons: Person[]; statements: StatementV2[] };
	if ((state?.version !== 1 && state?.version !== 2 && state?.version !== 3) ||
		!uniqueIds(state.persons) || !state.persons.some((person) => person.active) ||
		!state.persons.every(({ name, active }) => isText(name) && typeof active === 'boolean') ||
		!uniqueIds(state.statements)
	) throw new Error('Ungültiger Haushalt.');

	const current = state.version === 3
		? state.statements
		: (state.version === 1 ? state.statements.map(migrateStatement) : state.statements).map(migrateIncomes);
	const statements = current.map((statement) => ({
		...statement,
		tiers: statement.tiers.map(migrateActualTier)
	}));
	if (!statements.every(validStatement) ||
		new Set(statements.map(({ month }) => month)).size !== statements.length
	) throw new Error('Ungültige Abrechnung.');
	return { version: 3, persons: state.persons, statements };
}

export function newStatement(month: string, people: Person[], source?: Statement): Statement {
	const now = new Date().toISOString();
	const personIds = people.map((person) => person.id);
	const tiers = source ? tiersForPeople(source.tiers, personIds) : exampleTiers(personIds);
	for (const { goals } of tiers) {
		for (const goal of goals) {
			const recurring = goal.contributions?.filter((item) => item.recurring);
			if (recurring?.length) goal.contributions = recurring.map((item) => ({ ...item }));
			else delete goal.contributions;
			if (!goal.actual) continue;
			if (goal.actual.trackRemaining) goal.actual.priorities = [];
			delete goal.actual.categories;
			goal.actual.fetchedAt = null;
			goal.amount = 0;
		}
	}
	return {
		id: crypto.randomUUID(),
		month,
		status: 'draft',
		personalIncomes: (source?.personalIncomes ?? [])
			.filter(({ personId, oneTime }) => !oneTime && personIds.includes(personId))
			.map((item) => ({ ...item })),
		specialIncomes: [],
		tiers,
		personIds,
		personNames: Object.fromEntries(people.map(({ id, name }) => [id, name])),
		notes: '',
		createdAt: now,
		updatedAt: now
	};
}
