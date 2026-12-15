import { contributionTotal, incomeTarget, isRemainder } from './tiers';
import type { CalculationResult, Statement, TierAllocation } from './types';

export function calculateStatement(statement: Statement): CalculationResult {
	const { personIds, personalIncomes } = statement;
	const incomeByPerson = Object.fromEntries(personIds.map((id) => [id, 0]));
	for (const { personId, amount } of personalIncomes) incomeByPerson[personId] += amount;
	const specialIncomeTotal = sum(statement.specialIncomes.map((item) => item.amount));
	const totalIncome = sum(personIds.map((id) => incomeByPerson[id])) + specialIncomeTotal;
	const personalTotalByPerson = Object.fromEntries(personIds.map((id) => [id, 0]));
	const contributionsByPerson = Object.fromEntries(personIds.map((id) => [id, 0]));
	let available = totalIncome;
	let fixedTargetTotal = 0;
	let communityTotal = 0;
	let roundingToCommunity = 0;

	const tiers = statement.tiers.map((tier): TierAllocation => {
		const amounts = tier.goals.map((goal) => incomeTarget(goal) ?? available);
		const target = isRemainder(tier) ? null : sum(amounts);
		const funded = Math.min(available, target ?? available);
		let goalAmounts = amounts;
		if (target !== null && funded < target) {
			goalAmounts = tier.split === 'equal'
				? equalShares(amounts, funded)
				: proportionalShares(amounts, target, funded);
		}
		fixedTargetTotal += target ?? 0;
		available -= funded;

		let equalizedShares: Record<string, number> | undefined;
		tier.goals.forEach((goal, index) => {
			const { recipient } = goal;
			const amount = goalAmounts[index];
			if (recipient === 'community') {
				communityTotal += amount;
			} else if (recipient === 'equal' || recipient === 'equalize') {
				const { shares, rounding } = splitBetweenPeople(personalTotalByPerson, amount, recipient === 'equalize');
				for (const id of personIds) personalTotalByPerson[id] += shares[id];
				if (recipient === 'equalize') equalizedShares = shares;
				roundingToCommunity += rounding;
				communityTotal += rounding;
			} else {
				const id = recipient.slice('person:'.length);
				personalTotalByPerson[id] += amount;
				contributionsByPerson[id] += contributionTotal(goal);
			}
		});
		return { target, funded, goalAmounts, equalizedShares };
	});

	return {
		totalIncome,
		incomeByPerson,
		specialIncomeTotal,
		tiers,
		fixedTargetTotal,
		shortfall: Math.max(0, fixedTargetTotal - totalIncome),
		unallocated: available,
		distributedTotal: communityTotal + sum(Object.values(personalTotalByPerson)),
		personalTotalByPerson,
		contributionsByPerson,
		communityTransferByPerson: Object.fromEntries(
			personIds.map((id) => [id, incomeByPerson[id] - personalTotalByPerson[id]])
		),
		communityTotal,
		roundingToCommunity
	};
}

// Fill small goals first, then split between the remaining goals in input order.
// Only called for a shortfall, so at least one goal stays below its target.
function equalShares(amounts: number[], funded: number): number[] {
	let count = amounts.length;
	for (const target of [...amounts].sort((a, b) => a - b)) {
		if (target > Math.floor(funded / count)) break;
		funded -= target;
		count--;
	}
	const share = Math.floor(funded / count);
	let extraCents = funded % count;
	return amounts.map((target) => {
		if (target <= share) return target;
		if (!extraCents) return share;
		extraCents--;
		return share + 1;
	});
}

// Largest remainder method. Integer products keep fractional cents exact even for
// large targets. A tie goes to the first goal in the tier.
function proportionalShares(amounts: number[], target: number, funded: number): number[] {
	if (!funded) return amounts.map(() => 0);
	const denominator = BigInt(target);
	const products = amounts.map((amount) => BigInt(amount) * BigInt(funded));
	const shares = products.map((product) => Number(product / denominator));
	const order = products
		.map((product, index) => ({ index, fraction: Number(product % denominator) }))
		.sort((a, b) => b.fraction - a.fraction);
	const extraCents = funded - sum(shares);
	for (let i = 0; i < extraCents; i++) shares[order[i].index]++;
	return shares;
}

// For the optional equalization of the last tier, bring the lowest personal
// totals up to the next level before splitting the rest. As before, indivisible
// cents in an equal split stay in the shared account.
function splitBetweenPeople(
	totals: Record<string, number>,
	amount: number,
	equalize: boolean
) {
	const ids = Object.keys(totals);
	let count = ids.length;
	if (equalize) {
		ids.sort((a, b) => totals[a] - totals[b]);
		count = 1;
		while (count < ids.length) {
			const cost = (totals[ids[count]] - totals[ids[count - 1]]) * count;
			if (cost > amount) break;
			amount -= cost;
			count++;
		}
	}
	const share = Math.floor(amount / count);
	const level = totals[ids[count - 1]];
	const shares = Object.fromEntries(ids.map((id, index) => [
		id, index >= count ? 0 : share + (equalize ? level - totals[id] : 0)
	]));
	return { shares, rounding: amount % count };
}

function sum(values: number[]): number {
	return values.reduce((total, value) => total + value, 0);
}
