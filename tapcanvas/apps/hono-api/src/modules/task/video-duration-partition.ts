export type VideoDurationPartitionPreference = "longest_first" | "shortest_first" | "balanced";

function normalizeDurationOptions(values: readonly number[]): number[] {
	return Array.from(
		new Set(
			values
				.map((value) => Math.trunc(Number(value)))
				.filter((value) => Number.isFinite(value) && value > 0),
		),
	).sort((left, right) => left - right);
}

function compareLexicographically(left: readonly number[], right: readonly number[]): number {
	const length = Math.min(left.length, right.length);
	for (let index = 0; index < length; index += 1) {
		const difference = (left[index] ?? 0) - (right[index] ?? 0);
		if (difference !== 0) return difference;
	}
	return left.length - right.length;
}

function preferredPlan(input: Readonly<{
	candidate: readonly number[];
	current: readonly number[] | null;
	preference: VideoDurationPartitionPreference;
}>): boolean {
	if (!input.current) return true;
	if (input.candidate.length !== input.current.length) {
		return input.preference === "longest_first"
			? input.candidate.length < input.current.length
			: input.candidate.length > input.current.length;
	}
	const comparison = compareLexicographically(input.candidate, input.current);
	return input.preference === "longest_first" ? comparison > 0 : comparison < 0;
}

/**
 * 「均匀」拆分：镜头时长尽量一致，且落在模型档位区间的中段。
 * 1) 若某个档位能整除 target，取最接近 (最小档+最大档)/2 的那个档位，全部镜头等长；
 * 2) 否则在 target/中段档位 附近的 clip 数里，找只用到两个相邻档位、极差最小的精确拆分
 *    （例如 62 秒 → 9×6 + 8），长档在前。
 * 和其它偏好一样不吸附、不取整：拼不出精确总时长就抛确定性错误。
 */
function partitionVideoDurationBalanced(input: Readonly<{
	targetDurationSeconds: number;
	durationOptions: readonly number[];
}>): number[] {
	const options = normalizeDurationOptions(input.durationOptions);
	const target = Math.trunc(Number(input.targetDurationSeconds));
	if (options.length === 0) throw new Error("video_generation_duration_options_missing");
	const min = options[0]!;
	const max = options[options.length - 1]!;
	const midpoint = (min + max) / 2;
	const equalLengthOptions = options.filter((duration) => target % duration === 0);
	if (equalLengthOptions.length > 0) {
		const chosen = equalLengthOptions.reduce((best, duration) => (
			Math.abs(duration - midpoint) < Math.abs(best - midpoint) ? duration : best
		));
		return Array.from({ length: target / chosen }, () => chosen);
	}
	const idealClipCount = Math.max(1, Math.round(target / midpoint));
	type Candidate = { plan: number[]; spread: number; distance: number; low: number };
	let best: Candidate | null = null;
	for (let distance = 0; distance <= 2; distance += 1) {
		for (const clipCount of distance === 0 ? [idealClipCount] : [idealClipCount + distance, idealClipCount - distance]) {
			if (clipCount < 1 || clipCount > target) continue;
			for (let lowIndex = 0; lowIndex < options.length; lowIndex += 1) {
				const low = options[lowIndex]!;
				for (let highIndex = lowIndex; highIndex < options.length; highIndex += 1) {
					const high = options[highIndex]!;
					const highCount = high === low
						? (target === clipCount * low ? 0 : Number.NaN)
						: (target - clipCount * low) / (high - low);
					if (!Number.isInteger(highCount) || highCount < 0 || highCount > clipCount) continue;
					const plan = [
						...Array.from({ length: highCount }, () => high),
						...Array.from({ length: clipCount - highCount }, () => low),
					];
					const candidate: Candidate = { plan, spread: high - low, distance, low };
					if (!best
						|| candidate.spread < best.spread
						|| (candidate.spread === best.spread && (candidate.distance < best.distance
							|| (candidate.distance === best.distance && candidate.low > best.low)))) {
						best = candidate;
					}
				}
			}
		}
		if (best && best.spread === 0) break;
	}
	if (!best) {
		throw new Error(`video_exact_duration_unsupported:target=${target}:allowed=${options.join(",")}`);
	}
	return best.plan;
}

/**
 * Produces an exact provider-valid duration partition.
 *
 * `longest_first` minimizes provider submissions and, among equal-size plans,
 * fills the earliest clips with the longest legal durations.
 * `shortest_first` maximizes submissions with the shortest legal durations.
 * `balanced` keeps clip lengths as even as possible around the catalog midpoint.
 * The function never rounds, clamps or invents a duration: an unsupported exact
 * total is a deterministic error.
 */
export function partitionVideoDurationExact(input: Readonly<{
	targetDurationSeconds: number;
	durationOptions: readonly number[];
	preference?: VideoDurationPartitionPreference;
}>): number[] {
	const target = Math.trunc(Number(input.targetDurationSeconds));
	if (!Number.isFinite(target) || target <= 0 || target !== input.targetDurationSeconds) {
		throw new Error(`video_target_duration_invalid:${String(input.targetDurationSeconds)}`);
	}
	const options = normalizeDurationOptions(input.durationOptions);
	if (options.length === 0) throw new Error("video_generation_duration_options_missing");
	const preference = input.preference ?? "longest_first";
	if (preference === "balanced") {
		return partitionVideoDurationBalanced({ targetDurationSeconds: target, durationOptions: options });
	}
	const preferredOrder = preference === "longest_first"
		? [...options].sort((left, right) => right - left)
		: options;
	const plans: Array<readonly number[] | null> = Array.from({ length: target + 1 }, () => null);
	plans[0] = [];
	for (let total = 1; total <= target; total += 1) {
		let best: readonly number[] | null = null;
		for (const duration of preferredOrder) {
			if (duration > total) continue;
			const previous = plans[total - duration];
			if (!previous) continue;
			const candidate = [...previous, duration].sort((left, right) => (
				preference === "longest_first" ? right - left : left - right
			));
			if (preferredPlan({ candidate, current: best, preference })) best = candidate;
		}
		plans[total] = best;
	}
	const result = plans[target];
	if (!result) {
		throw new Error(
			`video_exact_duration_unsupported:target=${target}:allowed=${options.join(",")}`,
		);
	}
	return [...result];
}
