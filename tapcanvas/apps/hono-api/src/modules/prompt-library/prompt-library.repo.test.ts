import { describe, expect, it } from "vitest";

import { promptLibraryOrderBy } from "./prompt-library.repo";

describe("prompt library sorting", () => {
	it("maps every public sort mode to a stable database order", () => {
		expect(promptLibraryOrderBy("likes_desc")).toEqual([{ community_like_count: "desc" }, { created_at: "desc" }, { id: "asc" }]);
		expect(promptLibraryOrderBy("name_asc")).toEqual([{ title: "asc" }, { id: "asc" }]);
		expect(promptLibraryOrderBy("time_asc")).toEqual([{ created_at: "asc" }, { id: "asc" }]);
		expect(promptLibraryOrderBy("time_desc")).toEqual([{ created_at: "desc" }, { id: "asc" }]);
	});
});
