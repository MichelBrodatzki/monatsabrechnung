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
	statement.tiers[0].actual = {
		budgetId: 'home', budgetName: 'Haushalt', priorities: [0, 1], fetchedAt: statement.createdAt
	};
	vi.mocked(readState).mockImplementation(() => structuredClone(stored));
	vi.mocked(writeState).mockImplementation((state) => { stored = structuredClone(state); });
	vi.mocked(loadPreview).mockResolvedValue({
		budget: { id: 'home', name: 'Haushalt' },
		month: statement.month,
		fetchedAt: '2026-07-26T14:00:00Z',
		priorities: [{ priority: 0, amount: 15000 }, { priority: 1, amount: 5026 }]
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
	stored.statements[0].tiers[0].actual!.priorities = [7];
	expect((await put(close)).status).toBe(502);
	expect(writeState).not.toHaveBeenCalled();
	expect(stored.statements[0].status).toBe('draft');
});

it('restores a frozen snapshot even when its budget has been disconnected', async () => {
	const backup = structuredClone(stored);
	backup.statements[0].status = 'final';
	expect((await put('?restore=1', backup)).status).toBe(200);
	expect(stored).toEqual(backup);
	expect(loadPreview).not.toHaveBeenCalled();
});
