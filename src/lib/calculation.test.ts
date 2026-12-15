import { describe, expect, it } from 'vitest';
import { calculateStatement } from './calculation';
import { createDefaultState } from './default-state';
import { moveTier, saveTier } from './tiers';
import type { Goal, Recipient, Tier } from './types';

function goal(recipient: Recipient, amount: number | null): Goal {
	return { label: '', recipient, amount };
}

function tier(id: string, ...goals: Goal[]): Tier {
	return { id, label: id, goals };
}

function example(income: number) {
	return {
		...createDefaultState().statements[0],
		personIds: ['a', 'b'],
		personNames: { a: 'A', b: 'B' },
		personalIncomes: [{ id: 'salary', personId: 'a', label: 'Gehalt', amount: income }],
		tiers: [
			tier('Haushalt', goal('community', 500)),
			tier('Bedarf', goal('person:a', 100), goal('person:b', 200)),
			tier('Wünsche', goal('equal', 100)),
			tier('ETFs', goal('community', null))
		]
	};
}

describe('Ziele nach Priorität', () => {
	it('summiert benannte Quellen pro Person und verbucht Sondereinnahmen direkt auf dem Gemeinschaftskonto', () => {
		const statement = example(401);
		statement.personalIncomes.push(
			{ id: 'salary-b', personId: 'b', label: 'Gehalt', amount: 150 },
			{ id: 'side-job', personId: 'a', label: 'Nebenjob', amount: 299 },
			{ id: 'interest', personId: 'b', label: 'Zinsen', amount: 1 }
		);
		statement.specialIncomes = [{ id: 'gift', label: 'Geschenk', amount: 100 }];
		const result = calculateStatement(statement);
		expect(result.incomeByPerson).toEqual({ a: 700, b: 151 });
		expect(result.specialIncomeTotal).toBe(100);
		expect(result.totalIncome).toBe(951);
		expect(result.personalTotalByPerson).toEqual({ a: 150, b: 250 });
		expect(result.communityTransferByPerson).toEqual({ a: 550, b: -99 });
		expect(result.communityTotal).toBe(551);
	});

	it('gleicht nur persönliche Beträge aus dem Haushaltseinkommen an', () => {
		const statement = example(100000);
		statement.tiers = [
			tier('Fixkosten', goal('person:a', 30000), goal('person:b', 22000)),
			tier('Taschengeld', goal('equalize', null))
		];
		statement.tiers[0].goals[0].contributions = [
			{ id: 'a', label: 'Ticket', amount: 6000 },
			{ id: 'b', label: 'Bücher', amount: 2000 }
		];
		const result = calculateStatement(statement);
		expect(result.totalIncome).toBe(100000);
		expect(result.fixedTargetTotal).toBe(44000);
		expect(result.tiers[0].goalAmounts).toEqual([22000, 22000]);
		expect(result.tiers[1].funded).toBe(56000);
		expect(result.tiers[1].equalizedShares).toEqual({ a: 28000, b: 28000 });
		expect(result.personalTotalByPerson).toEqual({ a: 50000, b: 50000 });
		expect(result.contributionsByPerson).toEqual({ a: 8000, b: 0 });
		expect(result.communityTransferByPerson).toEqual({ a: 50000, b: -50000 });
		expect(result.distributedTotal).toBe(result.totalIncome);
		expect(result.communityTotal).toBe(0);
	});

	it.each([
		['proportional', [30, 120]],
		['equal', [50, 100]]
	] as const)('teilt bei einem Engpass nur den ungedeckten Bedarf (%s)', (split, expected) => {
		const statement = example(650);
		statement.tiers[1].split = split;
		statement.tiers[1].goals[0].contributions = [{ id: 'a', label: 'Ticket', amount: 50 }];
		const result = calculateStatement(statement);
		expect(result.tiers[1].goalAmounts).toEqual(expected);
		expect(result.shortfall).toBe(200);
		expect(result.distributedTotal).toBe(650);
	});

	it('behält überschüssige Zuschüsse auch bei einem späteren Ziel auf dem persönlichen Konto', () => {
		const statement = example(200);
		statement.tiers[1].goals[0].contributions = [{ id: 'a', label: 'Ticket', amount: 150 }];
		const result = calculateStatement(statement);
		expect(result.tiers[0].funded).toBe(200);
		expect(result.tiers[1].target).toBe(200);
		expect(result.tiers[1].goalAmounts).toEqual([0, 0]);
		expect(result.contributionsByPerson).toEqual({ a: 150, b: 0 });
		expect(result.communityTransferByPerson).toEqual({ a: 200, b: 0 });
		expect(result.shortfall).toBe(600);
		expect(result.unallocated).toBe(0);
	});

	it.each([
		[0, [0, 0, 0, 0]],
		[250, [250, 0, 0, 0]],
		[500, [500, 0, 0, 0]],
		[710, [500, 210, 0, 0]],
		[900, [500, 300, 100, 0]],
		[1023, [500, 300, 100, 123]]
	] as const)('verteilt %i Cent bis zur letzten erreichbaren Stufe', (income, expected) => {
		const result = calculateStatement(example(income));
		expect(result.tiers.map((t) => t.funded)).toEqual(expected);
		expect(result.fixedTargetTotal).toBe(900);
		expect(result.shortfall).toBe(Math.max(0, 900 - income));
		expect(result.distributedTotal).toBe(income);
		expect(result.unallocated).toBe(0);
	});

	it('verteilt anteilig und berechnet Überweisungen nur aus gedeckten Beträgen', () => {
		const result = calculateStatement(example(712));
		expect(result.tiers[1].goalAmounts).toEqual([71, 141]);
		expect(result.personalTotalByPerson).toEqual({ a: 71, b: 141 });
		expect(result.communityTransferByPerson).toEqual({ a: 641, b: -141 });
		expect(result.communityTotal).toBe(500);
	});

	it.each([
		[0, [0, 0, 0, 0]],
		[12, [4, 0, 4, 4]],
		[15, [6, 0, 4, 5]],
		[30, [18, 0, 4, 8]],
		[32, [20, 0, 4, 8]]
	] as const)('verteilt %i Cent gleichmäßig bis zum jeweiligen Zielbetrag', (income, expected) => {
		const statement = example(income);
		statement.tiers = [
			{ ...tier('A', goal('person:a', 20), goal('community', 0), goal('community', 4), goal('person:b', 8)), split: 'equal' },
			tier('B', goal('community', 100))
		];
		const result = calculateStatement(statement);
		expect(result.tiers[0].goalAmounts).toEqual(expected);
		expect(result.tiers[1].funded).toBe(0);
		expect(result.distributedTotal).toBe(income);
		expect(result.personalTotalByPerson).toEqual({ a: expected[0], b: expected[3] });
	});

	it('wendet die Auswahl nur auf die jeweilige Stufe an', () => {
		const statement = example(650);
		statement.tiers[1].split = 'equal';
		expect(calculateStatement(statement).tiers[1].goalAmounts).toEqual([75, 75]);
		statement.tiers[1].split = 'proportional';
		expect(calculateStatement(statement).tiers[1].goalAmounts).toEqual([50, 100]);
	});

	it('vergibt bei gleichem Rest den letzten Cent in Reihenfolge der Ziele', () => {
		const statement = example(3);
		statement.tiers = [tier('A', goal('community', 0), goal('person:b', 2), goal('person:a', 2))];
		expect(calculateStatement(statement).tiers[0].goalAmounts).toEqual([0, 2, 1]);
	});

	it('berücksichtigt Sondereinnahmen und lässt überschüssiges Geld ohne Reststufe frei', () => {
		const statement = example(850);
		statement.tiers.pop();
		statement.specialIncomes = [{ id: 'gift', label: 'Geschenk', amount: 200 }];
		const result = calculateStatement(statement);
		expect(result.totalIncome).toBe(1050);
		expect(result.unallocated).toBe(150);
		expect(result.distributedTotal).toBe(900);
		expect(result.communityTotal).toBe(500);
		expect(result.personalTotalByPerson).toEqual({ a: 150, b: 250 });
		expect(result.communityTransferByPerson).toEqual({ a: 700, b: -250 });
	});

	it('erlaubt leere Pläne und einen persönlichen Restbetrag als einziges Ziel', () => {
		const statement = example(235);
		statement.tiers = [];
		expect(calculateStatement(statement).unallocated).toBe(235);
		statement.tiers = [tier('A', goal('person:b', null))];
		expect(calculateStatement(statement).personalTotalByPerson).toEqual({ a: 0, b: 235 });
	});

	it('leitet unteilbare Cent aus gleich aufgeteilten Beträgen ans Gemeinschaftskonto', () => {
		const result = calculateStatement(example(863));
		expect(result.personalTotalByPerson).toEqual({ a: 131, b: 231 });
		expect(result.roundingToCommunity).toBe(1);
		expect(result.communityTotal).toBe(501);
		expect(result.distributedTotal).toBe(863);
	});

	it.each([
		[650, { a: 150, b: 200, c: 300 }, 0],
		[801, { a: 250, b: 250, c: 300 }, 1],
		[1200, { a: 400, b: 400, c: 400 }, 0]
	] as const)('gleicht bei %i Cent persönliche Beträge stufenweise an', (income, totals, rounding) => {
		const result = calculateStatement({
			...example(income),
			personIds: ['a', 'b', 'c'],
			tiers: [
				tier('Bedarf', goal('person:a', 100), goal('person:b', 200), goal('person:c', 300)),
				tier('Rest', goal('equalize', null))
			]
		});
		expect(result.personalTotalByPerson).toEqual(totals);
		expect(result.tiers[1].equalizedShares).toEqual({
			a: totals.a - 100, b: totals.b - 200, c: totals.c - 300
		});
		expect(result.roundingToCommunity).toBe(rounding);
		expect(result.distributedTotal).toBe(income);
	});

	it('ändert die Verteilung mit der Priorität und hält die Reststufe am Ende', () => {
		const statement = example(300);
		const original = statement.tiers;
		statement.tiers = moveTier(original, 1, -1);
		expect(calculateStatement(statement).personalTotalByPerson).toEqual({ a: 100, b: 200 });
		expect(moveTier(original, 3, -1)).toEqual(original);
		expect(moveTier(original, 2, 1)).toEqual(original);
		const extra = tier('Zusatz', goal('community', 10));
		expect(saveTier(original, extra).slice(-2)).toEqual([extra, original[3]]);
		const rest = tier('Haushalt', goal('community', null));
		expect(saveTier(original.slice(0, 3), rest)).toEqual([original[1], original[2], rest]);
		expect(() => saveTier(original, rest)).toThrow();
	});
});
