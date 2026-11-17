/** `suspended` is the operator's stop, which a maker can't lift. */
export const PROJECT_STATUSES = ["accepting", "paused", "suspended"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const MAKER_ACTIONS = ["pause", "resume"] as const;
export type MakerAction = (typeof MAKER_ACTIONS)[number];

export function projectStatus(raw: string): ProjectStatus | null {
	return PROJECT_STATUSES.find((status) => status === raw) ?? null;
}

/** The status a maker's action leads to, or nothing when the maker may not act; repeating an action changes nothing. */
export function statusAfter(
	status: ProjectStatus,
	action: MakerAction,
): ProjectStatus | null {
	if (status === "suspended") {
		return null;
	}
	return action === "pause" ? "paused" : "accepting";
}
