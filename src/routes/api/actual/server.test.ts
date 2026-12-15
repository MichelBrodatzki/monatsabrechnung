import { fork, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { beforeEach, expect, it, vi } from 'vitest';
import { env } from '$env/dynamic/private';
import { getBudgetConnection, listBudgets, removeBudget, storeBudget } from '$lib/server/database';
import { DELETE, GET, POST } from './+server';
import { POST as preview } from './preview/+server';

vi.mock('$env/dynamic/private', () => ({ env: { ACTUAL_SERVER_URL: 'https://actual.example.test/' } }));
vi.mock('$lib/server/database', () => ({
	getBudgetConnection: vi.fn(), listBudgets: vi.fn(), storeBudget: vi.fn(), removeBudget: vi.fn()
}));
vi.mock('node:child_process', () => ({ fork: vi.fn() }));

const serverURL = 'https://actual.example.test';
const home = { syncId: 'home', name: 'Haushalt', apiKey: 'secret-key', encryptionPassword: ' secret password ' };
const personal = { syncId: 'a', name: 'Anna', apiKey: 'another-key' };
const saved = { id: 'b', name: 'Ben' };
const previous = { id: 'home', name: 'Altes Budget' };
const priorities = [{ priority: 0, amount: 12500, categories: [{ group: 'Wohnen', name: 'Strom' }] }];
const send = vi.fn();

beforeEach(() => {
	vi.resetAllMocks();
	env.ACTUAL_BUDGETS_JSON = JSON.stringify({ budgets: [home, personal] });
	vi.mocked(listBudgets).mockReturnValue([previous, saved]);
	vi.mocked(getBudgetConnection).mockReturnValue({ ...previous, apiKey: 'old-key' });
	const reader = new EventEmitter();
	send.mockImplementation(() => {
		reader.emit('message', { priorities });
		reader.emit('close');
	});
	vi.mocked(fork).mockReturnValue(Object.assign(reader, { send }) as unknown as ChildProcess);
});

function call(method: 'GET' | 'POST' | 'DELETE', body?: object) {
	const request = new Request('http://localhost/api/actual', { method, body: JSON.stringify(body) });
	return { GET, POST, DELETE }[method]({ request } as Parameters<typeof GET>[0]);
}

function project(body: object) {
	const request = new Request('http://localhost/api/actual/preview', {
		method: 'POST', body: JSON.stringify(body)
	});
	return preview({ request } as Parameters<typeof preview>[0]);
}

it('merges by sync ID and lists only metadata, marking managed budgets read-only', async () => {
	const response = await call('GET');
	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({
		serverURL,
		budgets: [
			{ id: 'a', name: 'Anna', readOnly: true },
			saved,
			{ id: 'home', name: 'Haushalt', readOnly: true }
		]
	});
	expect(listBudgets).toHaveBeenCalledWith(serverURL);
	expect(storeBudget).not.toHaveBeenCalled();
	expect(fork).not.toHaveBeenCalled();
});

it('previews with the selected environment credentials and falls back when the entry is removed', async () => {
	const selection = { id: 'home', month: '2026-12' };
	const response = await project(selection);
	expect(await response.json()).toEqual({
		budget: { id: 'home', name: home.name }, month: selection.month, priorities, fetchedAt: expect.any(String)
	});
	expect(getBudgetConnection).not.toHaveBeenCalled();
	expect(send).toHaveBeenCalledWith({
		...selection, serverURL, name: home.name, apiKey: home.apiKey,
		password: home.encryptionPassword, dataDir: expect.any(String)
	});
	expect(vi.mocked(fork).mock.calls[0][2]?.env?.ACTUAL_BUDGETS_JSON).toBeUndefined();

	env.ACTUAL_BUDGETS_JSON = '';
	expect((await (await call('GET')).json()).budgets).toEqual([previous, saved]);
	expect((await project(selection)).status).toBe(200);
	expect(getBudgetConnection).toHaveBeenCalledWith(serverURL, selection.id);
	expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ apiKey: 'old-key' }));
});

it('can read an environment budget without an encryption password', async () => {
	expect((await project({ id: 'a', month: '2026-12' })).status).toBe(200);
	expect(send).toHaveBeenCalledWith(expect.objectContaining({ apiKey: personal.apiKey, password: undefined }));
});

it('blocks edits and removal of managed budgets, including a shadowed manual connection', async () => {
	for (const id of [' home ', 'a']) {
		expect((await call('POST', { id, name: 'New', apiKey: 'new-key' })).status).toBe(403);
		expect((await call('DELETE', { id })).status).toBe(403);
	}
	expect(fork).not.toHaveBeenCalled();
	expect(storeBudget).not.toHaveBeenCalled();
	expect(removeBudget).not.toHaveBeenCalled();
});

it('keeps manual connections editable alongside managed budgets', async () => {
	const edit = { ...saved, apiKey: 'new-key', password: 'passphrase' };
	const response = await call('POST', edit);
	expect(response.status).toBe(200);
	expect((await response.json()).budgets).toContainEqual({ id: 'a', name: 'Anna', readOnly: true });
	expect(storeBudget).toHaveBeenCalledWith(serverURL, edit);
	expect((await call('DELETE', saved)).status).toBe(200);
	expect(removeBudget).toHaveBeenCalledWith(serverURL, saved.id);
});

it.each([
	'secret-key {',
	JSON.stringify({ budgets: home }),
	JSON.stringify({ budgets: [home, { ...home, syncId: ' home ' }] }),
	JSON.stringify({ budgets: [{ ...home, name: ' ' }] }),
	JSON.stringify({ budgets: [{ ...home, apiKey: '' }] }),
	JSON.stringify({ budgets: [{ ...home, syncId: 123 }] }),
	JSON.stringify({ budgets: [{ ...home, encryptionPassword: false }] })
])('rejects invalid configuration without leaking input or changing saved budgets (case %#)', async (config) => {
	env.ACTUAL_BUDGETS_JSON = config;
	const response = await call('GET');
	expect(response.status).toBe(500);
	const error = (await response.json()).error;
	expect(error).toContain('ACTUAL_BUDGETS_JSON');
	expect(error).not.toContain(home.apiKey);
	expect(error).not.toContain(home.encryptionPassword);
	expect((await call('DELETE', previous)).ok).toBe(false);
	expect(removeBudget).not.toHaveBeenCalled();
});
