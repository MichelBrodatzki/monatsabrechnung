import type { ActualPreview, ActualSource, Statement, Tier } from './types';

export class ActualError extends Error {}

// Editor entries are either loading, a failed request's message, or a preview.
export type PreviewCache = ReadonlyMap<string, ActualPreview | string | undefined>;

export function hasActualGoals(tier: Tier): boolean {
	return tier.goals.some((goal) => !!goal.actual);
}

export function hasPendingGoals(tier: Tier): boolean {
	return tier.goals.some((goal) => goal.actual?.fetchedAt === null);
}

export function validActualSources(statement: Statement): boolean {
	const used = new Set<string>();
	const tracking = new Set<string>();
	for (const { goals } of statement.tiers) {
		if (goals.every((goal) => goal.actual === undefined)) continue;
		for (const { actual, amount } of goals) {
			if (
				!actual || amount === null ||
				typeof actual.budgetId !== 'string' || !actual.budgetId.trim() ||
				typeof actual.budgetName !== 'string' || !actual.budgetName.trim() ||
				(actual.trackRemaining !== undefined && typeof actual.trackRemaining !== 'boolean') ||
				!Array.isArray(actual.priorities) ||
				(!actual.priorities.length && (!actual.trackRemaining || amount !== 0))
			) return false;
			if (actual.trackRemaining) {
				if (tracking.has(actual.budgetId)) return false;
				tracking.add(actual.budgetId);
			}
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

export function actualTarget(preview: ActualPreview, priorities: number[], trackRemaining = false) {
	return {
		amount: selectedAmount(preview, priorities),
		actual: {
			budgetId: preview.budget.id,
			budgetName: preview.budget.name,
			...(trackRemaining && { trackRemaining }),
			priorities,
			fetchedAt: preview.fetchedAt
		}
	};
}

export function priorityLabel({ trackRemaining, priorities, fetchedAt }: ActualSource): string {
	if (trackRemaining) {
		return fetchedAt === null ? 'Übrige Prioritäten' : `Übrige Prioritäten (${priorities.join(', ') || 'keine'})`;
	}
	return `${priorities.length === 1 ? 'Priorität' : 'Prioritäten'} ${priorities.join(', ')}`;
}

export function remainingPriorities(preview: ActualPreview, assigned: (priority: number) => boolean) {
	return preview.priorities.map(({ priority }) => priority).filter((priority) => !assigned(priority));
}

function explicitPriorities(tiers: Tier[], budgetId: string) {
	const assigned = new Set<number>();
	for (const { goals } of tiers) {
		for (const { actual } of goals) {
			if (actual?.budgetId !== budgetId || actual.trackRemaining) continue;
			for (const priority of actual.priorities) assigned.add(priority);
		}
	}
	return assigned;
}

function remainingTarget(preview: ActualPreview, assigned: Set<number>) {
	return actualTarget(preview, remainingPriorities(preview, (p) => assigned.has(p)), true);
}

// A fixed selection can take priorities from another tier's automatic goal.
// Reuse the editor's preview, or clear a stale snapshot until the next fetch
// when a selection was removed without loading that budget (e.g. tier deletion).
export function updateRemainingGoals(
	previous: Tier[], tiers: Tier[], previews?: PreviewCache
): Tier[] {
	return tiers.map((tier) => {
		if (!tier.goals.some((goal) => goal.actual?.trackRemaining)) return tier;
		const goals = tier.goals.map((goal) => {
			const { actual } = goal;
			if (!actual?.trackRemaining) return goal;
			const assigned = explicitPriorities(tiers, actual.budgetId);
			const preview = previews?.get(actual.budgetId);
			if (typeof preview === 'object') return { ...goal, ...remainingTarget(preview, assigned) };
			const before = explicitPriorities(previous, actual.budgetId);
			if (before.size === assigned.size && [...before].every((p) => assigned.has(p))) return goal;
			return { ...goal, amount: 0, actual: { ...actual, priorities: [], fetchedAt: null } };
		});
		return { ...tier, goals };
	});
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
			const target = goal.actual.trackRemaining
				? remainingTarget(preview, explicitPriorities(tiers, goal.actual.budgetId))
				: actualTarget(preview, goal.actual.priorities);
			return { ...goal, ...target };
		});
		return { ...tier, goals };
	});
}
