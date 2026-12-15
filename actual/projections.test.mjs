import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import api from '@actual-app/api';
import { expect, it } from 'vitest';
import { projectPriorities } from './projections.mjs';

it('uses Actual’s monthly projections, including mixed priorities, limits and hidden categories', async () => {
	const dataDir = await mkdtemp(join(tmpdir(), 'actual-projection-test-'));
	try {
		const engine = await api.init({ dataDir, verbose: false });
		await engine.send('create-budget', { budgetName: 'Test', avoidUpload: true });
		const [first, second, hidden] = (await api.getCategories()).filter((cat) => !cat.is_income);
		const group = (await api.getCategoryGroups()).find((group) => group.id === first.group_id).name;
		await api.updateCategory(hidden.id, { hidden: true });
		const fixed = (priority, monthly) => ({ directive: 'template', type: 'simple', priority, monthly });
		const month = (await api.getBudgetMonths()).at(-1);
		await engine.send('budget/set-category-automations', {
			source: 'ui',
			categoriesWithTemplates: [
				{ id: first.id, templates: [
					fixed(0, 20), fixed(0, 5), fixed(2, 13), fixed(3, 10),
					{ directive: 'template', type: 'limit', amount: 30, period: 'monthly', priority: null, hold: false }
				] },
				{ id: second.id, templates: [
					fixed(0, 2.03), fixed(1, 120),
					{ directive: 'goal', type: 'goal', amount: 800 },
					{ directive: 'template', type: 'remainder', weight: 1, priority: null }
				] },
				{ id: hidden.id, templates: [fixed(10, 123)] }
			]
		});
		const before = await api.getBudgetMonth(month);
		expect(await projectPriorities(engine, month)).toEqual([
			{ priority: 0, amount: 2703, categories: [{ group, name: first.name }, { group, name: second.name }] },
			{ priority: 1, amount: 12000, categories: [{ group, name: second.name }] },
			{ priority: 2, amount: 500, categories: [{ group, name: first.name }] },
			{ priority: 3, amount: 0, categories: [] }
		]);
		expect(await api.getBudgetMonth(month)).toEqual(before);
		await expect(projectPriorities(engine, '1900-01')).rejects.toMatchObject({ code: 'missing-month' });
	} finally {
		await api.shutdown();
		await rm(dataDir, { recursive: true, force: true });
	}
}, 15000);
