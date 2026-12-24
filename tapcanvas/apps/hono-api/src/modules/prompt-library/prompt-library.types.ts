export const PROMPT_LIBRARY_AUTHOR_LABEL = "搜集自网络";

export type PromptLibrarySort = "likes_desc" | "name_asc" | "time_asc" | "time_desc";

export type PromptMediaKind = "image" | "video";

export type PromptLibraryModel = {
	slug: string;
	name: string;
};

export type PromptLibraryMedia = {
	id: string;
	kind: PromptMediaKind;
	url: string;
	thumbnailUrl: string | null;
	width: number | null;
	height: number | null;
	order: number;
};

export type PromptLibraryCard = {
	id: string;
	title: string;
	description: string | null;
	promptText: string;
	mediaType: PromptMediaKind;
	authorLabel: string;
	publishedAt: string | null;
	models: PromptLibraryModel[];
	media: PromptLibraryMedia[];
	likes: number;
	comments: number;
};

export type PromptLibraryFacets = {
	media: Array<{ kind: PromptMediaKind; count: number }>;
	models: Array<{ slug: string; name: string; count: number }>;
	allMediaCount: number;
	allModelCount: number;
};

export type PromptLibraryDetail = PromptLibraryCard & {
	promptTextOriginal: string | null;
	categories: string[];
	sourceUrl: string;
	originalSourceUrl: string | null;
	originalLanguage: string | null;
	metrics: {
		likes: number;
		views: number;
		shares: number;
		comments: number;
		bookmarks: number;
		quotes: number;
	};
	viewerLiked: boolean;
	communityComments: PromptLibraryComment[];
};

export type PromptLibraryComment = {
	id: string;
	content: string;
	authorName: string;
	createdAt: string;
	canDelete: boolean;
};

