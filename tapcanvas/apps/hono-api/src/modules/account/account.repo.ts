import { Prisma } from "@prisma/client";
import { getPrismaClient } from "../../platform/node/prisma";

export type AccountCreditRow = {
	id: string;
	team_id: string;
	entry_type: string;
	amount: number;
	task_id: string | null;
	task_kind: string | null;
	actor_user_id: string | null;
	note: string | null;
	created_at: string;
	credits_after: number;
	credits_frozen_after: number;
	credits_available_after: number;
	settles_reservation: boolean;
};

export async function getAccountProfileRow(userId: string) {
	const [user, profile] = await Promise.all([
		getPrismaClient().users.findUnique({
			where: { id: userId },
			select: {
			id: true,
			login: true,
			name: true,
			avatar_url: true,
			email: true,
			phone: true,
			guest: true,
			created_at: true,
			},
		}),
		getPrismaClient().user_profiles.findUnique({ where: { user_id: userId } }),
	]);
	return user ? { ...user, user_profiles: profile } : null;
}

export async function listOwnedPublishedWorkRows(userId: string, cursor: string | undefined, limit: number) {
	return getPrismaClient().assets.findMany({
		where: {
			owner_id: userId,
			AND: [
				{ data: { contains: '"kind":"publishRecord"' } },
				{ data: { contains: '"videoUrl":"http' } },
			],
		},
		orderBy: [{ created_at: "desc" }, { id: "desc" }],
		take: limit + 1,
		...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
		select: {
			id: true,
			name: true,
			data: true,
		},
	});
}

export async function findOwnedPublishedWorkRow(userId: string, workId: string) {
	return getPrismaClient().assets.findFirst({
		where: {
			id: workId,
			owner_id: userId,
			data: { contains: '"kind":"publishRecord"' },
		},
		select: { id: true, name: true, data: true },
	});
}

export async function updateOwnedPublishedWorkData(userId: string, workId: string, data: string) {
	const result = await getPrismaClient().assets.updateMany({
		where: { id: workId, owner_id: userId, data: { contains: '"kind":"publishRecord"' } },
		data: { data, updated_at: new Date().toISOString() },
	});
	return result.count === 1;
}

export async function deleteOwnedPublishedWorkRow(userId: string, workId: string) {
	const result = await getPrismaClient().assets.deleteMany({
		where: { id: workId, owner_id: userId, data: { contains: '"kind":"publishRecord"' } },
	});
	return result.count === 1;
}

export async function listLikedProjectRows(userId: string, cursor: string | undefined, limit: number) {
	const likes = await getPrismaClient().project_likes.findMany({
		where: { user_id: userId },
		orderBy: [{ created_at: "desc" }, { id: "desc" }],
		take: limit + 1,
		...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
	});
	const projects = await getPrismaClient().projects.findMany({
		where: { id: { in: likes.map((item) => item.project_id) } },
		select: {
			id: true,
			name: true,
			description: true,
			cover_url: true,
			is_public: true,
			published_at: true,
			like_count: true,
			view_count: true,
			updated_at: true,
			users: { select: { login: true, name: true, avatar_url: true } },
		},
	});
	const byId = new Map(projects.map((project) => [project.id, project]));
	return likes.map((like) => ({ like, project: byId.get(like.project_id) ?? null }));
}

export async function listNotificationRows(
	userId: string,
	filter: "all" | "unread" | "read",
	cursor: string | undefined,
	limit: number,
) {
	return getPrismaClient().user_notifications.findMany({
		where: {
			user_id: userId,
			revoked_at: null,
			...(filter === "unread" ? { read_at: null } : {}),
			...(filter === "read" ? { read_at: { not: null } } : {}),
		},
		orderBy: [{ created_at: "desc" }, { id: "desc" }],
		take: limit + 1,
		...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
	});
}

export type ProjectCreditRow = {
	id: string;
	team_id: string;
	entry_type: string;
	amount: number;
	task_id: string | null;
	task_kind: string | null;
	actor_user_id: string | null;
	note: string | null;
	created_at: string;
	settles_reservation: boolean;
	settlement_state: "settling" | "settled" | "released";
	task_status: string | null;
	node_id: string | null;
	workflow_execution_id: string | null;
	failure_reason: string | null;
};

export type ProjectCreditSummaryRow = {
	frozen_credits: number;
	deducted_credits: number;
	released_credits: number;
	settling_count: number;
	settled_count: number;
	failed_task_count: number;
};

export type CreditCategoryRow = {
	task_kind: string | null;
	credits: number;
	entries: number;
};

function projectCreditLedgerCte(teamId: string, projectId: string) {
	return Prisma.sql`
		task_ids AS (
			SELECT DISTINCT task_id
			FROM team_credit_ledger
			WHERE team_id = ${teamId} AND task_id IS NOT NULL
		), chat_links AS (
			SELECT DISTINCT ON (chat.request_id) chat.request_id AS task_id, chat.project_id
			FROM public_chat_turn_runs chat
			JOIN task_ids ON task_ids.task_id = chat.request_id
			WHERE chat.project_id IS NOT NULL AND chat.project_id <> ''
			ORDER BY chat.request_id, chat.created_at DESC
		), task_result_links AS (
			SELECT DISTINCT ON (result.task_id) result.task_id, result.status, result.result
			FROM task_results result
			JOIN task_ids ON task_ids.task_id = result.task_id
			ORDER BY result.task_id, result.updated_at DESC
		), task_status_links AS (
			SELECT
				status_row.task_id,
				MAX(CASE WHEN status_row.provider = 'credit_finalizer' THEN status_row.status END) AS final_status,
				(ARRAY_AGG(status_row.data ORDER BY status_row.updated_at DESC) FILTER (
					WHERE status_row.provider = 'async_image_dispatch' AND status_row.data IS NOT NULL
				))[1] AS dispatch_data,
				(ARRAY_AGG(status_row.data ORDER BY status_row.updated_at DESC) FILTER (
					WHERE status_row.provider = 'credit_finalizer' AND status_row.data IS NOT NULL
				))[1] AS final_data
			FROM task_statuses status_row
			JOIN task_ids ON task_ids.task_id = status_row.task_id
			GROUP BY status_row.task_id
		), ledger_rows AS (
			SELECT
				ledger.*,
				COALESCE(
					(SELECT NULLIF(chat_links.project_id, '') FROM chat_links WHERE chat_links.task_id = ledger.task_id),
					(SELECT NULLIF(result_links.result::jsonb -> 'raw' -> 'generationContext' ->> 'projectId', '')
						FROM task_result_links result_links WHERE result_links.task_id = ledger.task_id),
					(SELECT NULLIF(status_links.dispatch_data::jsonb -> 'job' -> 'request' -> 'extras' -> 'generationContext' ->> 'projectId', '')
						FROM task_status_links status_links WHERE status_links.task_id = ledger.task_id)
				) AS project_id
			FROM team_credit_ledger ledger
			WHERE ledger.team_id = ${teamId}
		), facts AS (
			SELECT
				project_rows.*,
				(
					project_rows.task_id IS NOT NULL AND EXISTS (
						SELECT 1 FROM team_credit_ledger sibling
						WHERE sibling.team_id = project_rows.team_id
							AND sibling.task_id = project_rows.task_id
							AND sibling.entry_type = 'deduct'
					)
				) AS has_deduct,
				(
					project_rows.task_id IS NOT NULL AND EXISTS (
						SELECT 1 FROM team_credit_ledger sibling
						WHERE sibling.team_id = project_rows.team_id
							AND sibling.task_id = project_rows.task_id
							AND sibling.entry_type = 'release'
					)
				) AS has_release,
				(
					project_rows.task_id IS NOT NULL
						AND project_rows.entry_type IN ('deduct', 'release')
						AND EXISTS (
							SELECT 1
							FROM team_credit_ledger reserve_ledger
							JOIN team_credit_allocations reserve_allocation
								ON reserve_allocation.ledger_entry_id = reserve_ledger.id
							JOIN team_credit_allocations settlement_allocation
								ON settlement_allocation.ledger_entry_id = project_rows.id
								AND settlement_allocation.batch_id = reserve_allocation.batch_id
							WHERE reserve_ledger.team_id = project_rows.team_id
								AND reserve_ledger.entry_type = 'reserve'
								AND reserve_ledger.task_id = project_rows.task_id
						)
				) AS settles_reservation,
				status_links.final_status AS finalizer_status,
				result_links.status AS result_status,
				NULLIF(COALESCE(
					status_links.dispatch_data::jsonb -> 'job' -> 'request' -> 'extras' -> 'generationContext' ->> 'nodeId',
					result_links.result::jsonb -> 'raw' -> 'generationContext' ->> 'nodeId'
				), '') AS node_id,
				NULLIF(COALESCE(
					status_links.dispatch_data::jsonb -> 'job' -> 'request' -> 'extras' -> 'generationContext' ->> 'workflowExecutionId',
					result_links.result::jsonb -> 'raw' -> 'generationContext' ->> 'workflowExecutionId'
				), '') AS workflow_execution_id,
				NULLIF(COALESCE(
					result_links.result::jsonb -> 'raw' ->> 'failureReason',
					result_links.result::jsonb -> 'raw' ->> 'error',
					status_links.final_data::jsonb ->> 'error',
					status_links.final_data::jsonb ->> 'reason'
				), '') AS failure_reason
			FROM ledger_rows project_rows
			LEFT JOIN task_status_links status_links ON status_links.task_id = project_rows.task_id
			LEFT JOIN task_result_links result_links ON result_links.task_id = project_rows.task_id
			WHERE project_rows.project_id = ${projectId}
		), states AS (
			SELECT
				facts.*,
				CASE
					WHEN facts.entry_type = 'reserve' AND facts.has_deduct THEN 'settled'
					WHEN facts.entry_type = 'reserve' AND facts.has_release THEN 'released'
					WHEN facts.entry_type = 'reserve' THEN 'settling'
					WHEN facts.entry_type = 'deduct' THEN 'settled'
					ELSE 'released'
				END AS settlement_state,
				CASE
					WHEN facts.finalizer_status = 'failed' OR facts.result_status = 'failed' THEN 'failed'
					WHEN facts.finalizer_status = 'succeeded' OR facts.result_status = 'succeeded' THEN 'succeeded'
					WHEN facts.finalizer_status = 'running' OR facts.result_status = 'running' THEN 'running'
					WHEN facts.result_status = 'queued' THEN 'queued'
					ELSE NULL
				END AS task_status
			FROM facts
		)`;
}

export async function listProjectCreditRows(
	teamId: string,
	projectId: string,
	cursor: string | undefined,
	limit: number,
) {
	const normalizedCursor = cursor?.trim() || null;
	const cursorFilter = normalizedCursor
		? Prisma.sql`
			WHERE (states.created_at, states.id) < (
				SELECT cursor_row.created_at, cursor_row.id
				FROM team_credit_ledger cursor_row
				WHERE cursor_row.team_id = ${teamId} AND cursor_row.id = ${normalizedCursor}
			)`
		: Prisma.empty;

	return getPrismaClient().$queryRaw<ProjectCreditRow[]>(Prisma.sql`
		WITH ${projectCreditLedgerCte(teamId, projectId)}
		SELECT
			states.id,
			states.team_id,
			states.entry_type,
			states.amount,
			states.task_id,
			states.task_kind,
			states.actor_user_id,
			states.note,
			states.created_at,
			states.settles_reservation,
			states.settlement_state,
			states.task_status,
			states.node_id,
			states.workflow_execution_id,
			states.failure_reason
		FROM states
		${cursorFilter}
		ORDER BY states.created_at DESC, states.id DESC
		LIMIT ${limit + 1}
	`);
}

export async function summarizeProjectCredits(teamId: string, projectId: string) {
	const rows = await getPrismaClient().$queryRaw<ProjectCreditSummaryRow[]>(Prisma.sql`
		WITH ${projectCreditLedgerCte(teamId, projectId)}
		SELECT
			COALESCE(SUM(states.amount) FILTER (WHERE states.entry_type = 'reserve' AND states.settlement_state = 'settling'), 0)::integer AS frozen_credits,
			COALESCE(SUM(states.amount) FILTER (WHERE states.entry_type = 'deduct'), 0)::integer AS deducted_credits,
			COALESCE(SUM(states.amount) FILTER (WHERE states.entry_type = 'release' AND states.settlement_state = 'released'), 0)::integer AS released_credits,
			COUNT(*) FILTER (WHERE states.entry_type = 'reserve' AND states.settlement_state = 'settling')::integer AS settling_count,
			COUNT(*) FILTER (WHERE states.entry_type = 'deduct')::integer AS settled_count,
			COUNT(DISTINCT states.task_id) FILTER (WHERE states.task_status = 'failed')::integer AS failed_task_count
		FROM states
	`);
	return rows[0] ?? {
		frozen_credits: 0,
		deducted_credits: 0,
		released_credits: 0,
		settling_count: 0,
		settled_count: 0,
		failed_task_count: 0,
	};
}

export async function listCreditDeductCategoryRows(teamId: string) {
	return getPrismaClient().$queryRaw<CreditCategoryRow[]>(Prisma.sql`
		SELECT
			task_kind,
			COALESCE(SUM(amount), 0)::integer AS credits,
			COUNT(*)::integer AS entries
		FROM team_credit_ledger
		WHERE team_id = ${teamId} AND entry_type = 'deduct'
		GROUP BY task_kind
	`);
}

export async function listCreditRows(teamId: string, cursor: string | undefined, limit: number) {
	const normalizedCursor = cursor?.trim() || null;
	const cursorFilter = normalizedCursor
		? Prisma.sql`
			WHERE (states.created_at, states.id) < (
				SELECT cursor_row.created_at, cursor_row.id
				FROM team_credit_ledger cursor_row
				WHERE cursor_row.team_id = ${teamId} AND cursor_row.id = ${normalizedCursor}
			)`
		: Prisma.empty;

	return getPrismaClient().$queryRaw<AccountCreditRow[]>(Prisma.sql`
		WITH allocation_totals AS (
			SELECT
				ledger.id AS ledger_id,
				COALESCE(SUM(allocation.expired_amount), 0)::integer AS expired_amount
			FROM team_credit_ledger ledger
			LEFT JOIN team_credit_allocations allocation
				ON allocation.ledger_entry_id = ledger.id
			WHERE ledger.team_id = ${teamId}
			GROUP BY ledger.id
		), ledger_facts AS (
			SELECT
				ledger.*,
				allocation_totals.expired_amount,
				ledger.entry_type IN ('deduct', 'release') AND EXISTS (
					SELECT 1
					FROM team_credit_ledger reserve_ledger
					JOIN team_credit_allocations reserve_allocation
						ON reserve_allocation.ledger_entry_id = reserve_ledger.id
					JOIN team_credit_allocations settlement_allocation
						ON settlement_allocation.ledger_entry_id = ledger.id
						AND settlement_allocation.batch_id = reserve_allocation.batch_id
					WHERE reserve_ledger.team_id = ledger.team_id
						AND reserve_ledger.entry_type = 'reserve'
						AND reserve_ledger.task_id = ledger.task_id
				) AS settles_reservation
			FROM team_credit_ledger ledger
			JOIN allocation_totals ON allocation_totals.ledger_id = ledger.id
			WHERE ledger.team_id = ${teamId}
		), ledger_events AS (
			SELECT
				ledger_facts.*,
				CASE
					WHEN ledger_facts.entry_type IN ('deduct', 'expire') THEN -ledger_facts.amount
					WHEN ledger_facts.entry_type = 'release' THEN -ledger_facts.expired_amount
					WHEN ledger_facts.entry_type = 'reserve' THEN 0
					ELSE ledger_facts.amount
				END AS credits_delta,
				CASE
					WHEN ledger_facts.entry_type = 'reserve' THEN ledger_facts.amount
					WHEN ledger_facts.entry_type IN ('deduct', 'release')
						AND ledger_facts.settles_reservation THEN -ledger_facts.amount
					ELSE 0
				END AS frozen_delta
			FROM ledger_facts
		), states AS (
			SELECT
				ledger_events.*,
				(
					team.credits - COALESCE(
						SUM(ledger_events.credits_delta) OVER (
							ORDER BY ledger_events.created_at DESC, ledger_events.id DESC
							ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
						),
						0
					)
				)::integer AS credits_after,
				(
					team.credits_frozen - COALESCE(
						SUM(ledger_events.frozen_delta) OVER (
							ORDER BY ledger_events.created_at DESC, ledger_events.id DESC
							ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
						),
						0
					)
				)::integer AS credits_frozen_after
			FROM ledger_events
			JOIN teams team ON team.id = ledger_events.team_id
		)
		SELECT
			states.id,
			states.team_id,
			states.entry_type,
			states.amount,
			states.task_id,
			states.task_kind,
			states.actor_user_id,
			states.note,
			states.created_at,
			states.credits_after,
			states.credits_frozen_after,
			(states.credits_after - states.credits_frozen_after)::integer AS credits_available_after,
			states.settles_reservation
		FROM states
		${cursorFilter}
		ORDER BY states.created_at DESC, states.id DESC
		LIMIT ${limit + 1}
	`);
}
