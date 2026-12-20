import semver from 'semver';

export type MajorMinor = { major: number; minor: number };

/**
 * A release version code: a product code, then a two-digit major and a
 * two-digit minor, e.g. `SXMR0106`, `SXMR0106.1` or `SXMR0106T1`.
 * semver.coerce() cannot read these, so they are parsed here.
 */
const ReleaseCode = /^[A-Za-z]+(\d{2})(\d{2})(?!\d)/;

/**
 * The major.minor of a platform or chart version. Accepts a release version
 * code or anything semver.coerce() reads (`1.6`, `v1.6.5`, `1.5.0+SXMR0105`).
 * Returns null when no version can be read.
 */
export function parseMajorMinor(value: string | undefined | null): MajorMinor | null {
	const text = value?.trim();
	if (!text) return null;

	const code = ReleaseCode.exec(text);
	if (code) return { major: Number(code[1]), minor: Number(code[2]) };

	const version = semver.coerce(text);
	return version ? { major: version.major, minor: version.minor } : null;
}
