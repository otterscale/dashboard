export function matching<T extends { label: string }>(options: T[], typed: string): T[] {
	return options.filter(({ label }) => label.includes(typed.trim()));
}
