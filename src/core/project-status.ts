/** A project takes notes until its maker deletes it; `suspended` is the operator's stop, which a maker can't lift. */
export const PROJECT_STATUSES = ["accepting", "suspended"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export function projectStatus(raw: string): ProjectStatus | null {
	return PROJECT_STATUSES.find((status) => status === raw) ?? null;
}
