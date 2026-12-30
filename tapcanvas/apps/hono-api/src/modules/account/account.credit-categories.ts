export type CreditCategoryKey = "chat" | "image" | "video" | "compose" | "other";

export const CREDIT_CATEGORIES: ReadonlyArray<{ key: CreditCategoryKey; label: string }> = [
	{ key: "chat", label: "对话" },
	{ key: "image", label: "生图" },
	{ key: "video", label: "生视频" },
	{ key: "compose", label: "合成" },
	{ key: "other", label: "其他" },
];

const CHAT_KINDS = new Set([
	"chat",
	"agents_chat",
	"prompt_refine",
	"image_to_prompt",
	"video_understanding",
	"story",
	"chapter_storyboard",
]);

const IMAGE_KINDS = new Set([
	"text_to_image",
	"image_edit",
	"image_remove_bg",
	"home_reference_image",
	"image_to_3d",
]);

const VIDEO_KINDS = new Set([
	"text_to_video",
	"image_to_video",
	"video_enhance",
	"video_edit",
	"extract_last_frame",
	"extract_video_frame",
]);

const COMPOSE_KINDS = new Set([
	"compose",
	"video_compose",
	"composevideo",
	"compose_video",
	"video_concat",
	"concat",
	"film_compose",
]);

/** 将账本 task_kind 归入账户中心展示的消费分类；仅用于只读聚合。 */
export function categorizeCreditTaskKind(kind: string | null | undefined): CreditCategoryKey {
	const normalized = (kind ?? "").trim().toLowerCase();
	if (!normalized) return "other";
	if (COMPOSE_KINDS.has(normalized)) return "compose";
	if (CHAT_KINDS.has(normalized)) return "chat";
	if (IMAGE_KINDS.has(normalized)) return "image";
	if (VIDEO_KINDS.has(normalized)) return "video";
	if (/compose|concat|film|merge|splice/.test(normalized)) return "compose";
	if (/video|sora|veo|seedance/.test(normalized)) return "video";
	if (/image|img|photo|draw|paint|pic/.test(normalized)) return "image";
	if (/chat|prompt|llm/.test(normalized)) return "chat";
	return "other";
}
