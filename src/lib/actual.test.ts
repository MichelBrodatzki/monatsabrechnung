import { describe, expect, it, vi } from 'vitest';
import { actualTarget, hasPendingGoals, refreshActualTiers, tierCategoryGroups, updateRemainingGoals } from './actual';
import { calculateStatement } from './calculation';
import { createDefaultState } from './default-state';
import { newStatement, parseHouseholdState } from './household';
import type { ActualPreview, Tier } from './types';

function example() {
	const state = createDefaultState();
	const statement = state.statements[0];
	function linked(id: string, budgetId: string, priorities: number[]): Tier {
		return {
			id, label: id,
			goals: [{
				label: '', recipient: budgetId === 'shared' ? 'community' : `person:${budgetId}`, amount: 0,
				actual: { budgetId, budgetName: budgetId, priorities, fetchedAt: null }
			}]
		};
	}
	statement.tiers = [
		linked('A', 'person-1', [0, 1]),
		linked('B', 'person-2', [0]),
		linked('C', 'person-1', [2]),
		linked('D', 'shared', [0]),
		statement.tiers.at(-1)!
	];
	return { state, statement };
}

function grouped() {
	const { state, statement } = example();
	const [a, b, c, ...other] = statement.tiers;
	statement.tiers = [{ ...a, goals: [...a.goals, ...b.goals, ...c.goals], split: 'equal' }, ...other];
	return { state, statement };
}

async function project(id: string, month: string): Promise<ActualPreview> {
	return {
		budget: { id, name: id }, month, fetchedAt: '2026-07-14T12:00:00.000Z',
		priorities: [
			{ priority: 0, amount: id === 'person-2' ? 10000 : 8000, categories: [{ group: 'Fixkosten', name: 'Strom' }] },
			{ priority: 1, amount: 3012, categories: [{ group: 'Fixkosten', name: 'Internet' }] },
			{ priority: 2, amount: 2000, categories: [{ group: 'Mobilität', name: 'Bahn' }] }
		]
	};
}

describe('Actual Budget', () => {
	it('shows each funded category once per budget and group across a tier’s selected priorities', async () => {
		const { statement } = grouped();
		const [tier] = await refreshActualTiers(statement, async (id, month) => {
			const preview = await project(id, month);
			preview.priorities[1].categories.push({ group: 'Fixkosten', name: 'Strom' });
			preview.priorities[2].categories.push({ group: 'Fixkosten', name: 'Strom' });
			preview.priorities.push({ priority: 3, amount: 1, categories: [{ group: 'Anderes', name: 'Kino' }] });
			return preview;
		});
		expect(tier.goals[0].actual?.categories).toHaveLength(2);
		expect(tierCategoryGroups(tier)).toEqual([
			{ budgetName: 'person-1', group: 'Fixkosten', names: new Set(['Strom', 'Internet']) },
			{ budgetName: 'person-1', group: 'Mobilität', names: new Set(['Bahn']) },
			{ budgetName: 'person-2', group: 'Fixkosten', names: new Set(['Strom']) }
		]);
	});

	it('rejects malformed or stale category snapshots on import', () => {
		const { state, statement } = example();
		const source = statement.tiers[0].goals[0].actual!;
		source.categories = [{ group: 'Fixkosten', name: 'Strom' }];
		expect(() => parseHouseholdState(state)).toThrow();
		source.fetchedAt = statement.createdAt;
		Object.assign(source, { categories: [{ group: 'Fixkosten', name: 123 }] });
		expect(() => parseHouseholdState(state)).toThrow();
	});

	it('tracks unassigned priorities per budget regardless of tier or goal order', async () => {
		const { state, statement } = grouped();
		const [a, b, c] = statement.tiers[0].goals;
		a.actual = { ...a.actual!, trackRemaining: true, priorities: [] };
		b.actual = { ...b.actual!, trackRemaining: true, priorities: [] };
		const extra: Tier = {
			id: 'later', label: 'Later',
			goals: [{ ...c, actual: { ...c.actual!, priorities: [0] } }]
		};
		statement.tiers.splice(1, 0, extra);
		const load = vi.fn(project);
		statement.tiers = await refreshActualTiers(statement, load);
		expect(load).toHaveBeenCalledTimes(3);
		expect(statement.tiers[0].goals).toMatchObject([
			{ amount: 3012, actual: { trackRemaining: true, priorities: [1] } },
			{ amount: 15012, actual: { trackRemaining: true, priorities: [0, 1, 2] } },
			{ amount: 2000, actual: { priorities: [2] } }
		]);
		expect(parseHouseholdState(state)).toEqual(state);
	});

	it('allows no matches, drops vanished priorities and carries only the rule into a new month', async () => {
		const { state, statement } = example();
		const goal = statement.tiers[2].goals[0];
		goal.actual = { ...goal.actual!, trackRemaining: true, priorities: [] };
		statement.tiers = await refreshActualTiers(statement, project);
		expect(statement.tiers[2].goals[0].actual?.priorities).toEqual([2]);
		statement.tiers = await refreshActualTiers(statement, async (id, month) => {
			const preview = await project(id, month);
			preview.priorities.pop();
			return preview;
		});
		expect(statement.tiers[2].goals[0]).toMatchObject({ amount: 0, actual: { priorities: [] } });
		expect(hasPendingGoals(statement.tiers[2])).toBe(false);
		statement.status = 'final';
		expect(parseHouseholdState(state)).toEqual(state);
		const next = newStatement('2026-08', state.persons, statement);
		next.tiers = await refreshActualTiers(next, project);
		expect(next.tiers[2].goals[0]).toMatchObject({ amount: 2000, actual: { priorities: [2], trackRemaining: true } });
		next.status = 'final';
		const later = newStatement('2026-09', state.persons, next);
		expect(later.tiers[2].goals[0]).toMatchObject({
			amount: 0, actual: { priorities: [], fetchedAt: null, trackRemaining: true }
		});
		expect(next.tiers[2].goals[0].actual?.priorities).toEqual([2]);
	});

	it('moves priorities to and from explicit goals without double counting between saves', async () => {
		const { state, statement } = example();
		const preview = await project('person-1', statement.month);
		const [fixed, , automatic] = statement.tiers;
		Object.assign(fixed.goals[0], actualTarget(preview, [0]));
		Object.assign(automatic.goals[0], actualTarget(preview, [1, 2], true));
		const edited = { ...fixed, goals: [{ ...fixed.goals[0], ...actualTarget(preview, [0, 2]) }] };
		statement.tiers = updateRemainingGoals(statement.tiers, [edited, automatic], new Map([['person-1', preview]]));
		expect(statement.tiers[1].goals[0]).toMatchObject({ amount: 3012, actual: { priorities: [1] } });
		expect(statement.tiers[1].goals[0].actual?.categories).toEqual([{ group: 'Fixkosten', name: 'Internet' }]);
		expect(parseHouseholdState(state)).toEqual(state);
		statement.tiers = updateRemainingGoals(statement.tiers, statement.tiers.slice(1));
		expect(hasPendingGoals(statement.tiers[0])).toBe(true);
		expect(statement.tiers[0].goals[0].actual?.categories).toBeUndefined();
		expect(parseHouseholdState(state)).toEqual(state);
		statement.tiers = await refreshActualTiers(statement, project);
		expect(statement.tiers[0].goals[0]).toMatchObject({ amount: 13012, actual: { priorities: [0, 1, 2] } });
	});

	it('rejects duplicate tracking rules per budget, overlapping snapshots and malformed rules', () => {
		const { state, statement } = example();
		const first = statement.tiers[0].goals[0];
		const other = statement.tiers[2].goals[0];
		other.actual = { ...other.actual!, priorities: [], trackRemaining: true };
		expect(parseHouseholdState(state)).toEqual(state);
		first.actual!.trackRemaining = true;
		expect(() => parseHouseholdState(state)).toThrow();
		delete first.actual!.trackRemaining;
		other.actual.priorities = [1];
		expect(() => parseHouseholdState(state)).toThrow();
		other.actual.priorities = [];
		other.actual.fetchedAt = statement.createdAt;
		other.amount = 123;
		expect(() => parseHouseholdState(state)).toThrow();
		other.amount = 0;
		Object.assign(other.actual, { trackRemaining: 'true' });
		expect(() => parseHouseholdState(state)).toThrow();
	});

	it('keeps contributions separate from Actual amounts across refresh, close and restore', async () => {
		const { state, statement } = grouped();
		const item = { id: 'a', label: 'Ticket', amount: 8000 };
		statement.tiers[0].goals[0].contributions = [item];
		expect(parseHouseholdState(state)).toEqual(state);
		statement.tiers = await refreshActualTiers(statement, project);
		expect(statement.tiers[0].goals[0].amount).toBe(11012);
		expect(calculateStatement(statement).tiers[0].goalAmounts).toEqual([3012, 10000, 2000]);
		statement.tiers = await refreshActualTiers(statement, async (id, month) => {
			const preview = await project(id, month);
			if (id === 'person-1') preview.priorities[0].amount = 1000;
			return preview;
		});
		statement.status = 'final';
		const restored = parseHouseholdState(JSON.parse(JSON.stringify(state))).statements[0];
		expect(restored.tiers[0].goals[0]).toMatchObject({ amount: 4012, contributions: [item] });
		const result = calculateStatement(restored);
		expect(result.tiers[0].goalAmounts).toEqual([0, 10000, 2000]);
		expect(result.contributionsByPerson['person-1']).toBe(8000);
		const next = newStatement('2026-08', state.persons, restored);
		expect(next.tiers[0].goals[0].contributions).toBeUndefined();
		expect(restored.tiers[0].goals[0].contributions).toEqual([item]);
	});

	it('retains a recurring grant on its own goal while the new Actual amount is pending and after refresh', async () => {
		const { state, statement } = grouped();
		const grant = { id: 'a', label: 'Ticket', amount: 8000, recurring: true };
		statement.tiers[0].goals[0].contributions = [grant];
		const next = newStatement('2026-08', state.persons, statement);
		expect(hasPendingGoals(next.tiers[0])).toBe(true);
		expect(next.tiers[0].goals[0].contributions).toEqual([grant]);
		expect(next.tiers[0].goals[1].contributions).toBeUndefined();
		next.tiers = await refreshActualTiers(next, project);
		expect(next.tiers[0].goals[0].amount).toBe(11012);
		expect(calculateStatement(next).tiers[0].goalAmounts).toEqual([3012, 10000, 2000]);
	});

	it('shares one preview across goals and applies the tier split to their individual targets', async () => {
		const { state, statement } = grouped();
		const load = vi.fn(project);
		statement.tiers = await refreshActualTiers(statement, load);
		expect(load).toHaveBeenCalledTimes(3);
		expect(statement.tiers[0].goals.map((goal) => goal.amount)).toEqual([11012, 10000, 2000]);
		expect(parseHouseholdState(state)).toEqual(state);
		statement.personalIncomes = [{ id: 'salary', personId: 'person-1', label: 'Gehalt', amount: 11506 }];
		const result = calculateStatement(statement);
		expect(result.tiers[0].goalAmounts).toEqual([4753, 4753, 2000]);
		expect(result.personalTotalByPerson).toEqual({ 'person-1': 6753, 'person-2': 4753 });
		expect(result.tiers[1].funded).toBe(0);
		statement.tiers[0].split = 'proportional';
		expect(calculateStatement(statement).tiers[0].goalAmounts).toEqual([5506, 5000, 1000]);
	});

	it('migrates a single tier link from a closed backup without altering the input or snapshot', () => {
		const state = createDefaultState();
		const statement = state.statements[0];
		statement.status = 'final';
		const actual = { budgetId: 'old', budgetName: 'Alt', priorities: [1], fetchedAt: statement.createdAt };
		const tier = statement.tiers[0];
		Object.assign(tier, { actual });
		const before = structuredClone(state);
		const restored = parseHouseholdState(state);
		expect(state).toEqual(before);
		expect(restored.statements[0].tiers[0]).not.toHaveProperty('actual');
		expect(restored.statements[0].tiers[0].goals).toEqual([{ ...tier.goals[0], actual }]);
		expect(parseHouseholdState(restored)).toEqual(restored);
		tier.goals.push({ ...tier.goals[0] });
		expect(() => parseHouseholdState(state)).toThrow();
	});

	it('combines multiple priorities once per budget and funds recipients in tier order', async () => {
		const { statement } = example();
		const load = vi.fn(project);
		statement.tiers = await refreshActualTiers(statement, load);
		expect(load).toHaveBeenCalledTimes(3);
		expect(load).toHaveBeenCalledWith('person-1', statement.month);
		expect(statement.tiers.map(t => t.goals[0].amount)).toEqual([11012, 10000, 2000, 8000, null]);
		statement.personalIncomes = [{ id: 'salary', personId: 'person-1', label: 'Gehalt', amount: 21300 }];
		const result = calculateStatement(statement);
		expect(result.tiers.map(t => t.funded)).toEqual([11012, 10000, 288, 0, 0]);
		expect(result.personalTotalByPerson).toEqual({ 'person-1': 11300, 'person-2': 10000 });
	});

	it('preserves frozen amounts on restore and starts the next month without old amounts', async () => {
		const { state, statement } = grouped();
		statement.tiers = await refreshActualTiers(statement, project);
		statement.status = 'final';
		const restored = parseHouseholdState(JSON.parse(JSON.stringify(state))).statements[0];
		const load = vi.fn(project);
		expect(await refreshActualTiers(restored, load)).toEqual(statement.tiers);
		expect(load).not.toHaveBeenCalled();
		const next = newStatement('2026-08', state.persons, restored);
		expect(next.tiers[0].split).toBe('equal');
		expect(tierCategoryGroups(next.tiers[0])).toEqual([]);
		expect(tierCategoryGroups(restored.tiers[0])).toEqual(tierCategoryGroups(statement.tiers[0]));
		expect(next.tiers[0].goals.map((goal) => goal.amount)).toEqual([0, 0, 0]);
		expect(next.tiers[0].goals.map((goal) => goal.actual?.fetchedAt)).toEqual([null, null, null]);
		next.tiers[0].goals[0].actual!.priorities.pop();
		expect(restored.tiers[0].goals[0].actual?.priorities).toEqual([0, 1]);
		next.tiers = await refreshActualTiers(next, load);
		expect(load).toHaveBeenCalledWith('person-1', '2026-08');
		expect(next.tiers[0].goals[0].amount).toBe(8000);
		expect(restored.tiers[0].goals[0].amount).toBe(11012);
		const singlePerson = newStatement('2026-09', [state.persons[1]], restored);
		expect(singlePerson.tiers[0].goals.map((goal) => goal.actual?.budgetId)).toEqual(['person-2']);
	});

	it('fails without partially updating amounts when a priority disappears or a connection fails', async () => {
		const { statement } = grouped();
		const original = structuredClone(statement);
		await expect(refreshActualTiers(statement, async (id, month) => {
			if (id === 'shared') throw new Error('offline');
			return project(id, month);
		})).rejects.toThrow('offline');
		await expect(refreshActualTiers(statement, async (id, month) => {
			const preview = await project(id, month);
			preview.priorities.pop();
			return preview;
		})).rejects.toThrow('Priorität 2');
		expect(statement).toEqual(original);
	});

	it('checks priorities and pending amounts even for later goals within the same tier', async () => {
		const { state, statement } = grouped();
		statement.tiers = await refreshActualTiers(statement, project);
		const tier = statement.tiers[0];
		const last = tier.goals[2];
		last.actual!.priorities = [1];
		expect(() => parseHouseholdState(state)).toThrow();
		last.actual!.priorities = [2];
		last.actual!.fetchedAt = null;
		delete last.actual!.categories;
		expect(hasPendingGoals(tier)).toBe(true);
		expect(() => parseHouseholdState(state)).toThrow();
		last.amount = 0;
		expect(parseHouseholdState(state)).toEqual(state);
		statement.status = 'final';
		expect(() => parseHouseholdState(state)).toThrow();
		statement.status = 'draft';
		delete last.actual;
		expect(() => parseHouseholdState(state)).toThrow();
	});

	it('rejects invalid and overlapping priorities, missing snapshots and remainder links', () => {
		const { state, statement } = example();
		expect(parseHouseholdState(state)).toEqual(state);
		const tier = statement.tiers[2];
		for (const values of [[], [0], [1, 2], [2, 2], [-1], [1.5]]) {
			tier.goals[0].actual!.priorities = values;
			expect(() => parseHouseholdState(state)).toThrow();
		}
		tier.goals[0].actual!.priorities = [2];
		statement.status = 'final';
		expect(() => parseHouseholdState(state)).toThrow();
		statement.status = 'draft';
		statement.tiers.at(-1)!.goals[0].actual = { ...tier.goals[0].actual!, priorities: [5] };
		expect(() => parseHouseholdState(state)).toThrow();
	});
});
