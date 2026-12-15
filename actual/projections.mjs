import api from '@actual-app/api';

// Actual 26.12.0 exposes a single category total through getCategoryTemplateAmount.
// Its editor's dry run also returns the contribution of every automation in cents.
// Project the entire category together so caps and schedules are applied only once.
export async function projectPriorities(engine, month) {
	if (!(await api.getBudgetMonths()).includes(month)) {
		throw Object.assign(new Error(), { code: 'missing-month' });
	}
	const { data: groups } = await api.aqlQuery(
		api.q('category_groups').filter({ hidden: false }).select('*')
	);
	const totals = new Map();
	for (const group of groups) {
		if (group.is_income) continue;
		for (const category of group.categories) {
			if (category.hidden || category.is_income || !category.goal_def) continue;
			const templates = JSON.parse(category.goal_def);
			if (templates.some(t => t.type === 'error')) throw new Error();
			const rows = [];
			for (const [index, t] of templates.entries()) {
				if (t.directive !== 'template' || t.type === 'limit' || t.type === 'remainder') continue;
				t.priority ??= 1;
				if (!Number.isSafeInteger(t.priority) || t.priority < 0) throw new Error();
				rows.push({ index, priority: t.priority });
			}
			if (!rows.length) continue;
			const { errors, perTemplate } = await engine.send('budget/dry-run-category-template', {
				month, categoryId: category.id, templates
			});
			if (errors.length || perTemplate.length !== templates.length) throw new Error();
			const funded = new Set();
			for (const { index, priority } of rows) {
				const cents = perTemplate[index];
				const row = totals.get(priority) ?? { priority, amount: 0, categories: [] };
				row.amount += cents;
				if (!Number.isSafeInteger(cents) || cents < 0 || !Number.isSafeInteger(row.amount)) throw new Error();
				totals.set(priority, row);
				if (cents > 0) funded.add(priority);
			}
			for (const priority of funded) {
				totals.get(priority).categories.push({ group: group.name, name: category.name });
			}
		}
	}
	return [...totals.values()].sort((a, b) => a.priority - b.priority);
}
