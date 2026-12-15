import { beforeEach, expect, it, vi } from 'vitest';
import { createDefaultState } from '$lib/default-state';
import { loadPreview } from '$lib/server/actual';
import { readState, writeState } from '$lib/server/database';
import type { HouseholdState } from '$lib/types';
import { GET, PUT } from './+server';

vi.mock('$lib/server/database', () => ({ readState: vi.fn(), writeState: vi.fn() }));
vi.mock('$lib/server/actual', () => ({ loadPreview: vi.fn(), actualMessage: () => 'Actual offline' }));

let stored: HouseholdState;
let close: string;
beforeEach(() => {
	vi.resetAllMocks();
	stored = createDefaultState();
	const statement = stored.statements[0];
	close = '?close=' + statement.id;
	statement.tiers[0].goals[0].actual = {
		budgetId: 'home', budgetName: 'Haushalt', priorities: [0, 1], fetchedAt: statement.createdAt
	};
	vi.mocked(readState).mockImplementation(() => structuredClone(stored));
	vi.mocked(writeState).mockImplementation((state) => { stored = structuredClone(state); });
	vi.mocked(loadPreview).mockResolvedValue({
		budget: { id: 'home', name: 'Haushalt' },
		month: statement.month,
		fetchedAt: '2026-07-26T14:00:00Z',
		priorities: [
			{ priority: 0, amount: 15000, categories: [{ group: 'Wohnen', name: 'Strom' }] },
			{ priority: 1, amount: 5026, categories: [{ group: 'Wohnen', name: 'Internet' }] }
		]
	});
});

function put(query = '', state = stored) {
	const url = new URL('http://localhost/api/state' + query);
	const request = new Request(url, { method: 'PUT', body: JSON.stringify(state) });
	return PUT({ url, request } as Parameters<typeof PUT>[0]);
}

it('fetches the closing amount on the server, then protects it from stale autosaves', async () => {
	const draft = structuredClone(stored);
	expect((await put(close)).status).toBe(200);
	const frozen = stored.statements[0];
	expect(frozen.status).toBe('final');
	expect(frozen.tiers[0].goals[0].amount).toBe(20026);
	expect(frozen.tiers[0].goals[0].actual?.categories).toEqual([
		{ group: 'Wohnen', name: 'Strom' }, { group: 'Wohnen', name: 'Internet' }
	]);
	expect((await put('', draft)).status).toBe(409);
	const edited = structuredClone(stored);
	edited.statements[0].tiers[0].goals[0].amount = 0;
	expect((await put('', edited)).status).toBe(409);
	expect((await put()).status).toBe(200);
	const response = await GET({} as Parameters<typeof GET>[0]);
	expect((await response.json()).statements[0]).toEqual(frozen);
	expect(loadPreview).toHaveBeenCalledTimes(1);
	expect((await put('?reopen=' + frozen.id)).status).toBe(200);
	expect(stored.statements[0].status).toBe('draft');
});

it('does not close when the server is unreachable or a selected priority disappears', async () => {
	vi.mocked(loadPreview).mockRejectedValueOnce(new Error('offline'));
	expect((await put(close)).status).toBe(502);
	stored.statements[0].tiers[0].goals[0].actual!.priorities = [7];
	expect((await put(close)).status).toBe(502);
	expect(writeState).not.toHaveBeenCalled();
	expect(stored.statements[0].status).toBe('draft');
});

it('includes a newly added P6 in the remaining goal at close and freezes the resolved priorities', async () => {
	const statement = stored.statements[0];
	const tier = statement.tiers[0];
	const source = tier.goals[0].actual!;
	tier.goals = [0, 1, 2].map((priority) => ({
		...tier.goals[0], actual: { ...source, priorities: [priority] }
	}));
	statement.tiers[2].goals[0] = {
		label: 'Übrige', recipient: 'community', amount: 1500,
		actual: { ...source, priorities: [3, 4, 5], trackRemaining: true }
	};
	vi.mocked(loadPreview).mockResolvedValueOnce({
		budget: { id: 'home', name: 'Haushalt' }, month: statement.month, fetchedAt: statement.createdAt,
		priorities: Array.from({ length: 7 }, (_, priority) => ({
			priority, amount: (priority + 1) * 100, categories: [{ group: 'Test', name: `P${priority}` }]
		}))
	});
	expect((await put(close)).status).toBe(200);
	const frozen = stored.statements[0];
	expect(frozen.status).toBe('final');
	expect(frozen.tiers[0].goals.map((goal) => goal.amount)).toEqual([100, 200, 300]);
	expect(frozen.tiers[2].goals[0]).toMatchObject({
		amount: 2200, actual: { trackRemaining: true, priorities: [3, 4, 5, 6] }
	});
	const changed = structuredClone(stored);
	changed.statements[0].tiers[2].goals[0].actual!.priorities.pop();
	expect((await put('', changed)).status).toBe(409);
	expect(loadPreview).toHaveBeenCalledTimes(1);
});

it('saves named income sources, rejects unknown owners and protects closed income', async () => {
	const draft = structuredClone(stored);
	const incomes = draft.statements[0].personalIncomes;
	incomes.push({ id: 'bonus', personId: 'person-1', label: 'Bonus', amount: 45001, oneTime: true });
	expect((await put('', draft)).status).toBe(200);
	expect(stored.statements[0].personalIncomes).toEqual(incomes);

	const invalid = structuredClone(stored);
	invalid.statements[0].personalIncomes[0].personId = 'missing';
	expect((await put('', invalid)).status).toBe(400);
	expect((await put(close)).status).toBe(200);
	const changed = structuredClone(stored);
	changed.statements[0].personalIncomes[0].label = 'Changed';
	expect((await put('', changed)).status).toBe(409);
	expect(stored.statements[0].personalIncomes).toEqual(incomes);
});

it('retains the payment alongside the full Actual target at closing and locks both', async () => {
	const goal = stored.statements[0].tiers[0].goals[0];
	goal.recipient = 'person:person-1';
	goal.contributions = [{ id: 'ticket', label: 'Ticket', amount: 8000, recurring: true }];
	expect((await put(close)).status).toBe(200);
	const frozen = stored.statements[0].tiers[0].goals[0];
	expect(frozen.amount).toBe(20026);
	expect(frozen.contributions).toEqual(goal.contributions);
	const changed = structuredClone(stored);
	delete changed.statements[0].tiers[0].goals[0].contributions;
	expect((await put('', changed)).status).toBe(409);
});

it('freezes all goals in a tier together and leaves the draft intact if a later goal fails', async () => {
	const tier = stored.statements[0].tiers[0];
	tier.split = 'equal';
	const first = tier.goals[0];
	first.actual!.priorities = [0];
	tier.goals.push({
		label: 'B', recipient: 'person:person-2', amount: 0,
		actual: { ...first.actual!, priorities: [5], fetchedAt: null }
	});
	const original = structuredClone(stored);
	expect((await put(close)).status).toBe(502);
	expect(stored).toEqual(original);
	expect(writeState).not.toHaveBeenCalled();

	tier.goals[1].actual!.priorities = [1];
	expect((await put(close)).status).toBe(200);
	expect(loadPreview).toHaveBeenCalledTimes(2);
	const frozen = stored.statements[0];
	expect(frozen.status).toBe('final');
	expect(frozen.tiers[0].split).toBe('equal');
	expect(frozen.tiers[0].goals.map((goal) => goal.amount)).toEqual([15000, 5026]);
	const changed = structuredClone(stored);
	changed.statements[0].tiers[0].split = 'proportional';
	expect((await put('', changed)).status).toBe(409);
});

it('restores a frozen snapshot even when its budget has been disconnected', async () => {
	const backup = structuredClone(stored);
	backup.statements[0].status = 'final';
	expect((await put('?restore=1', backup)).status).toBe(200);
	expect(stored).toEqual(backup);
	expect(loadPreview).not.toHaveBeenCalled();
});
