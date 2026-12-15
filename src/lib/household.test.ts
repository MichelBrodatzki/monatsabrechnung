import { describe, expect, it } from 'vitest';
import { calculateStatement } from './calculation';
import { createDefaultState } from './default-state';
import { newStatement, parseHouseholdState } from './household';
import { formatMoneyInput, parseMoney } from './money';
import { updateContribution } from './tiers';

function legacy(method: string) {
	const { persons, statements } = createDefaultState();
	const { tiers, personalIncomes, ...original } = statements[0];
	return {
		version: 1,
		persons,
		statements: [{
			...original,
			status: 'final',
			method,
			communityCost: 246626,
			savings: [
				{ id: 'saving-funds', label: 'Fonds', amount: 50000 },
				{ id: 'saving-cash', label: 'Tagesgeld', amount: 20000 }
			],
			personValues: {
				'person-1': { income: 330868, need: 18835 },
				'person-2': { income: 60286, need: 35431 }
			}
		}]
	};
}

describe('Haushaltsdaten', () => {
	it('ordnet Zuschüsse eindeutig zu und übernimmt sie standardmäßig nicht in den nächsten Monat', () => {
		const { persons, statements: [source] } = createDefaultState();
		const item = { id: 'ticket', label: 'Ticket', amount: 8000 };
		const original = source.tiers;
		source.tiers = updateContribution(original, item, original[1].goals[0]);
		expect(original[1].goals[0].contributions).toBeUndefined();
		expect(source.tiers[1].goals[0].contributions).toEqual([item]);
		const edited = { ...item, amount: 6000 };
		source.tiers = updateContribution(source.tiers, edited, source.tiers[1].goals[1]);
		expect(source.tiers[1].goals[0].contributions).toBeUndefined();
		const next = newStatement('2026-08', persons, source);
		expect(next.tiers).toEqual(original);
		expect(source.tiers[1].goals[1].contributions).toEqual([edited]);
		expect(updateContribution(source.tiers, edited)).toEqual(original);
	});

	it('übernimmt nur wiederkehrende Zuschüsse für verbleibende Ziele und kopiert sie unabhängig', () => {
		const state = createDefaultState();
		const [source] = state.statements;
		const [first, second] = source.tiers[1].goals;
		const grant = { id: 'rent', label: 'Miete', amount: 8000, recurring: true };
		first.contributions = [
			grant,
			{ id: 'books', label: 'Bücher', amount: 2000, recurring: false },
			{ id: 'ticket', label: 'Ticket', amount: 3000 }
		];
		second.contributions = [{ ...grant, id: 'other' }];
		source.status = 'final';
		const [restored] = parseHouseholdState(JSON.parse(JSON.stringify(state))).statements;
		const people = [state.persons[0]];
		const next = newStatement('2026-08', people, restored);
		const [goal] = next.tiers[1].goals;
		expect(next.tiers[1].goals).toHaveLength(1);
		expect(goal.contributions).toEqual([grant]);
		expect(calculateStatement(next).contributionsByPerson).toEqual({ 'person-1': 8000 });
		expect(calculateStatement(next).totalIncome).toBe(600000);
		goal.contributions![0].amount = 5000;
		const later = newStatement('2026-09', people, next);
		expect(later.tiers[1].goals[0].contributions).toEqual([{ ...grant, amount: 5000 }]);
		expect(restored).toEqual(source);
		goal.contributions![0].recurring = false;
		expect(newStatement('2026-09', people, next).tiers[1].goals[0].contributions).toBeUndefined();
	});

	it('weist ungültige, doppelte und nicht persönlichen Festzielen zugeordnete Zuschüsse zurück', () => {
		const state = createDefaultState();
		const tiers = state.statements[0].tiers;
		const item = { id: 'a', label: 'Ticket', amount: 8000 };
		for (const goal of [tiers[0].goals[0], tiers[3].goals[0], tiers.at(-1)!.goals[0]]) {
			if (goal.amount === null) goal.recipient = 'person:person-1';
			goal.contributions = [item];
			expect(() => parseHouseholdState(state)).toThrow();
			delete goal.contributions;
		}
		const [a, b] = tiers[1].goals;
		for (const amount of [-1, 0, 0.1, Number.MAX_SAFE_INTEGER + 1]) {
			a.contributions = [{ ...item, amount }];
			expect(() => parseHouseholdState(state)).toThrow();
		}
		a.contributions = [{ ...item, label: ' ' }];
		expect(() => parseHouseholdState(state)).toThrow();
		a.contributions = [{ ...item }];
		Object.assign(a.contributions[0], { recurring: 'false' });
		expect(() => parseHouseholdState(state)).toThrow();
		a.contributions = [item];
		expect(parseHouseholdState(state)).toEqual(state);
		b.contributions = [item];
		expect(() => parseHouseholdState(state)).toThrow();
	});

	it('übernimmt alte Abrechnungen mit Ausgleich und unveränderten Überweisungen', () => {
		const migrated = parseHouseholdState(legacy('equal-total'));
		const statement = migrated.statements[0];
		expect(migrated.version).toBe(3);
		expect(statement.status).toBe('final');
		expect(statement.tiers[2].goals.map((goal) => goal.label)).toEqual(['Fonds', 'Tagesgeld']);
		expect(statement).not.toHaveProperty('method');
		const result = calculateStatement(statement);
		expect(result.personalTotalByPerson).toEqual({ 'person-1': 37264, 'person-2': 37264 });
		expect(result.communityTransferByPerson).toEqual({ 'person-1': 293604, 'person-2': 23022 });
		expect(result.communityTotal).toBe(316626);
		expect(parseHouseholdState(JSON.parse(JSON.stringify(migrated)))).toEqual(migrated);
	});

	it('übernimmt Einkommen aus Version 2 bei jedem Lesen mit denselben IDs und unveränderten Beträgen', () => {
		const { persons, statements } = createDefaultState();
		const { personalIncomes, ...original } = statements[0];
		const incomeByPerson = { 'person-1': 12345, 'person-2': 0 };
		const backup = {
			version: 2, persons,
			statements: [{
				...original, status: 'final', incomeByPerson,
				specialIncomes: [{ id: 'gift', label: 'Geschenk', amount: 1200 }]
			}]
		};
		const before = structuredClone(backup);
		const migrated = parseHouseholdState(backup);
		expect(backup).toEqual(before);
		expect(parseHouseholdState(backup)).toEqual(migrated);
		expect(parseHouseholdState(JSON.parse(JSON.stringify(migrated)))).toEqual(migrated);
		const [statement] = migrated.statements;
		expect(statement.status).toBe('final');
		expect(statement).not.toHaveProperty('incomeByPerson');
		expect(statement.personalIncomes).toMatchObject([
			{ personId: 'person-1', label: 'Einkommen', amount: 12345 },
			{ personId: 'person-2', label: 'Einkommen', amount: 0 }
		]);
		expect(calculateStatement(statement)).toMatchObject({ incomeByPerson, totalIncome: 13545 });
	});

	it('prüft Zuordnung, Namen, IDs und Centbeträge aller Einkommensquellen', () => {
		const state = createDefaultState();
		const [statement] = state.statements;
		const [item] = statement.personalIncomes;
		for (const change of [
			{ personId: 'missing' }, { label: ' ' }, { id: '' }, { amount: -1 }, { amount: 0.1 }
		]) {
			statement.personalIncomes = [{ ...item, ...change }];
			expect(() => parseHouseholdState(state)).toThrow();
		}
		statement.personalIncomes = [item, { ...item, personId: 'person-2' }];
		expect(() => parseHouseholdState(state)).toThrow();
		statement.personalIncomes = [{ ...item, amount: Number.MAX_SAFE_INTEGER }];
		statement.specialIncomes = [{ id: 'extra', label: 'Bonus', amount: 1 }];
		expect(() => parseHouseholdState(state)).toThrow();
		statement.personalIncomes = [];
		expect(calculateStatement(parseHouseholdState(state).statements[0]).incomeByPerson)
			.toEqual({ 'person-1': 0, 'person-2': 0 });
	});

	it('berücksichtigt einmalige Quellen nur im aktuellen Monat, auch nach einer Wiederherstellung', () => {
		const state = createDefaultState();
		const [source] = state.statements;
		source.personalIncomes.push({ id: 'bonus', personId: 'person-1', label: 'Bonus', amount: 12501 });
		const original = calculateStatement(source);
		source.personalIncomes[0].oneTime = false;
		source.personalIncomes[1].oneTime = true;
		source.personalIncomes[2].oneTime = true;
		source.status = 'final';

		const [restored] = parseHouseholdState(JSON.parse(JSON.stringify(state))).statements;
		expect(calculateStatement(restored)).toEqual(original);
		const next = newStatement('2026-08', state.persons, restored);
		expect(next.personalIncomes).toEqual([source.personalIncomes[0]]);
		expect(calculateStatement(next).incomeByPerson).toEqual({ 'person-1': 600000, 'person-2': 0 });
		expect(restored).toEqual(source);
	});

	it('weist ungültige Kennzeichnungen für einmalige Einkommensquellen zurück', () => {
		const state = createDefaultState();
		for (const oneTime of ['false', 1, null]) {
			Object.assign(state.statements[0].personalIncomes[0], { oneTime });
			expect(() => parseHouseholdState(state)).toThrow();
		}
	});

	it('übernimmt gleiches Taschengeld inklusive Rundungsrest', () => {
		const state = legacy('equal-pocket');
		state.statements[0].personValues['person-1'].income++;
		const result = calculateStatement(parseHouseholdState(state).statements[0]);
		expect(result.personalTotalByPerson).toEqual({ 'person-1': 28966, 'person-2': 45562 });
		expect(result.roundingToCommunity).toBe(1);
	});

	it('deckt ein altes Defizit durch geringere Sparbeträge', () => {
		const state = legacy('equal-total');
		state.statements[0].communityCost += 30000;
		const result = calculateStatement(parseHouseholdState(state).statements[0]);
		expect(result.shortfall).toBe(9738);
		expect(result.tiers[2].funded).toBe(60262);
		expect(result.tiers[3].funded).toBe(0);
		expect(result.distributedTotal).toBe(result.totalIncome);
	});

	it('kopiert nur aktive Ziele und wiederkehrende Einkommen unabhängig in neue Monate', () => {
		const { persons, statements: [source] } = createDefaultState();
		source.personalIncomes.push({ id: 'job', personId: 'person-1', label: 'Nebenjob', amount: 123 });
		source.specialIncomes.push({ id: 'extra', label: 'Bonus', amount: 900 });
		source.status = 'final';
		const next = newStatement('2026-08', [persons[0], { ...persons[1], id: 'new' }], source);
		expect(next.status).toBe('draft');
		expect(next.specialIncomes).toEqual([]);
		expect(next.personalIncomes).toEqual([source.personalIncomes[0], source.personalIncomes[2]]);
		expect(calculateStatement(next).incomeByPerson).toEqual({ 'person-1': 600123, new: 0 });
		next.personalIncomes[1].amount = 0;
		expect(source.personalIncomes[2].amount).toBe(123);
		expect(next.tiers[1].goals).toEqual([source.tiers[1].goals[0]]);
		expect(next.tiers.at(-1)?.goals[0].amount).toBeNull();
		const originalAmount = source.tiers[1].goals[0].amount;
		next.tiers[1].goals[0].amount = 0;
		expect(source.tiers[1].goals[0].amount).toBe(originalAmount);
	});

	it('weist unzulässige Reststufen, Beträge und Empfänger zurück', () => {
		const state = createDefaultState();
		const tiers = state.statements[0].tiers;
		const goal = tiers[0].goals[0];
		for (const amount of [-1, 0.1, null, Number.MAX_SAFE_INTEGER]) {
			goal.amount = amount;
			expect(() => parseHouseholdState(state)).toThrow();
		}
		goal.amount = 0;
		goal.recipient = 'person:missing';
		expect(() => parseHouseholdState(state)).toThrow();
		goal.recipient = 'community';
		tiers.at(-1)!.goals.push(goal);
		expect(() => parseHouseholdState(state)).toThrow();
	});

	it('weist unbekannte Verteilungsarten zurück', () => {
		const state = createDefaultState();
		Object.assign(state.statements[0].tiers[1], { split: 'unknown' });
		expect(() => parseHouseholdState(state)).toThrow();
	});
});

it('liest Centbeträge mit Komma oder Dezimalpunkt ohne Rundungsfehler', () => {
	expect(parseMoney(formatMoneyInput(123456))).toBe(123456);
	expect(parseMoney('1.234')).toBe(123400);
	expect(parseMoney('123.45')).toBe(12345);
	expect(parseMoney('0,01 €')).toBe(1);
	for (const value of ['', '1,123', '-5', '12e5', '1.23.4']) expect(parseMoney(value)).toBeNull();
});
