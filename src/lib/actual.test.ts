import { describe, expect, it, vi } from 'vitest';
import { refreshActualTiers } from './actual';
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
			goals: [{ label: '', recipient: budgetId === 'shared' ? 'community' : `person:${budgetId}`, amount: 0 }],
			actual: { budgetId, budgetName: budgetId, priorities, fetchedAt: null }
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

async function project(id: string, month: string): Promise<ActualPreview> {
	return {
		budget: { id, name: id }, month, fetchedAt: '2026-07-14T12:00:00.000Z',
		priorities: [
			{ priority: 0, amount: id === 'person-2' ? 10000 : 8000 },
			{ priority: 1, amount: 3012 },
			{ priority: 2, amount: 2000 }
		]
	};
}

describe('Actual Budget', () => {
	it('combines multiple priorities once per budget and funds recipients in tier order', async () => {
		const { statement } = example();
		const load = vi.fn(project);
		statement.tiers = await refreshActualTiers(statement, load);
		expect(load).toHaveBeenCalledTimes(3);
		expect(load).toHaveBeenCalledWith('person-1', statement.month);
		expect(statement.tiers.map(t => t.goals[0].amount)).toEqual([11012, 10000, 2000, 8000, null]);
		statement.incomeByPerson = { 'person-1': 21300, 'person-2': 0 };
		const result = calculateStatement(statement);
		expect(result.tiers.map(t => t.funded)).toEqual([11012, 10000, 288, 0, 0]);
		expect(result.personalTotalByPerson).toEqual({ 'person-1': 11300, 'person-2': 10000 });
	});

	it('preserves frozen amounts on restore and starts the next month without old amounts', async () => {
		const { state, statement } = example();
		statement.tiers = await refreshActualTiers(statement, project);
		statement.status = 'final';
		const restored = parseHouseholdState(JSON.parse(JSON.stringify(state))).statements[0];
		const load = vi.fn(project);
		expect(await refreshActualTiers(restored, load)).toEqual(statement.tiers);
		expect(load).not.toHaveBeenCalled();
		const next = newStatement('2026-08', state.persons, restored);
		expect(next.tiers[0].goals[0].amount).toBe(0);
		expect(next.tiers[0].actual?.fetchedAt).toBeNull();
		next.tiers[0].actual!.priorities.pop();
		expect(restored.tiers[0].actual?.priorities).toEqual([0, 1]);
		next.tiers = await refreshActualTiers(next, load);
		expect(load).toHaveBeenCalledWith('person-1', '2026-08');
		expect(next.tiers[0].goals[0].amount).toBe(8000);
		expect(restored.tiers[0].goals[0].amount).toBe(11012);
	});

	it('fails without partially updating amounts when a priority disappears or a connection fails', async () => {
		const { statement } = example();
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

	it('rejects invalid and overlapping priorities, missing snapshots and remainder links', () => {
		const { state, statement } = example();
		expect(parseHouseholdState(state)).toEqual(state);
		const tier = statement.tiers[2];
		for (const values of [[], [0], [1, 2], [2, 2], [-1], [1.5]]) {
			tier.actual!.priorities = values;
			expect(() => parseHouseholdState(state)).toThrow();
		}
		tier.actual!.priorities = [2];
		statement.status = 'final';
		expect(() => parseHouseholdState(state)).toThrow();
		statement.status = 'draft';
		statement.tiers.at(-1)!.actual = { ...tier.actual!, priorities: [5] };
		expect(() => parseHouseholdState(state)).toThrow();
	});
});
