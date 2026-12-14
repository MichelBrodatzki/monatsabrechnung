const currencyFormatter = new Intl.NumberFormat('de-DE', {
	style: 'currency',
	currency: 'EUR'
});

const numberFormatter = new Intl.NumberFormat('de-DE', {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2
});

export function formatMoney(cents: number): string {
	return currencyFormatter.format(cents / 100);
}

export function formatMoneyInput(cents: number): string {
	return numberFormatter.format(cents / 100);
}

export function parseMoney(value: string): number | null {
	const input = value.trim().replace(/\s/g, '').replace(/€$/, '');
	// Accept German thousands separators and decimal commas, as well as a
	// decimal point from keyboards that don't offer a comma.
	const normalized = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(input)
		? input.replace(/\./g, '')
		: input;
	if (!/^\d+([,.]\d{1,2})?$/.test(normalized)) return null;
	const [euros, fraction = ''] = normalized.split(/[,.]/);
	const cents = Number(euros) * 100 + Number(fraction.padEnd(2, '0'));
	return Number.isSafeInteger(cents) ? cents : null;
}
