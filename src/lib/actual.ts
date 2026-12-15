import type { ActualPreview, Statement, Tier } from './types';

export class ActualError extends Error {}

export function hasActualGoals(tier: Tier): boolean {
	return tier.goals.some((goal) => !!goal.actual);
}

export function hasPendingGoals(tier: Tier): boolean {
	return tier.goals.some((goal) => goal.actual?.fetchedAt === null);
}

export function validActualSources(statement: Statement): boolean {
	const used = new Set<string>();
	for (const { goals } of statement.tiers) {
		if (goals.every((goal) => goal.actual === undefined)) continue;
		for (const { actual, amount } of goals) {
			if (
				!actual || amount === null ||
				typeof actual.budgetId !== 'string' || !actual.budgetId.trim() ||
				typeof actual.budgetName !== 'string' || !actual.budgetName.trim() ||
				!Array.isArray(actual.priorities) || !actual.priorities.length
			) return false;
			if (actual.fetchedAt === null) {
				if (statement.status === 'final' || amount !== 0) return false;
			} else if (typeof actual.fetchedAt !== 'string' || !Number.isFinite(Date.parse(actual.fetchedAt))) {
				return false;
			}
			for (const priority of actual.priorities) {
				const key = JSON.stringify([actual.budgetId, priority]);
				if (!Number.isSafeInteger(priority) || priority < 0 || used.has(key)) return false;
				used.add(key);
			}
		}
	}
	return true;
}

export function selectedAmount(preview: ActualPreview, priorities: number[]): number {
	let total = 0;
	for (const priority of priorities) {
		const row = preview.priorities.find((item) => item.priority === priority);
		if (!row) {
			throw new ActualError(`„${preview.budget.name}“ hat keine Automationen mit Priorität ${priority}. Bitte die Stufe bearbeiten.`);
		}
		total += row.amount;
		if (!Number.isSafeInteger(total) || row.amount < 0) throw new ActualError('Ungültiger Zielbetrag.');
	}
	return total;
}

export function actualTarget(preview: ActualPreview, priorities: number[]) {
	return {
		amount: selectedAmount(preview, priorities),
		actual: {
			budgetId: preview.budget.id,
			budgetName: preview.budget.name,
			priorities,
			fetchedAt: preview.fetchedAt
		}
	};
}

type PreviewLoader = (budgetId: string, month: string) => Promise<ActualPreview>;

export async function checkedPreview(load: PreviewLoader, budgetId: string, month: string) {
	const preview = await load(budgetId, month);
	if (preview.budget.id !== budgetId || preview.month !== month) {
		throw new ActualError('Die Antwort von Actual passt nicht zur Abrechnung.');
	}
	return preview;
}

// Resolve the entire statement from one projection per distinct budget. Never
// partially update a month when an individual connection or priority fails.
export async function refreshActualTiers(statement: Statement, load: PreviewLoader): Promise<Tier[]> {
	if (statement.status === 'final') return statement.tiers;
	const { tiers, month } = statement;
	const previews = new Map<string, ActualPreview>();
	for (const { actual } of tiers.flatMap((tier) => tier.goals)) {
		if (!actual || previews.has(actual.budgetId)) continue;
		previews.set(actual.budgetId, await checkedPreview(load, actual.budgetId, month));
	}
	return tiers.map((tier) => {
		if (!hasActualGoals(tier)) return tier;
		const goals = tier.goals.map((goal) => {
			if (!goal.actual) return goal;
			const preview = previews.get(goal.actual.budgetId)!;
			return { ...goal, ...actualTarget(preview, goal.actual.priorities) };
		});
		return { ...tier, goals };
	});
}
