---
name: seedance-20
description: "Seedance 2.x 视频创作的导演方法论操作系统（Somnia Studio 本地版）：意图访谈、模式选择、参考图角色分配、导演意图、镜头语言、多镜语法、序列/续接状态、返修协议、IP 安全改写与 zh/ja/ko/es/ru 多语言提示词。在 Somnia Studio 里只向父任务供给领域方法，最终节点 prompt 由 tapcanvas-video-workflow / video-prompt-writer 编译并经 tapcanvas-video-reviewer 诊断。适用于文生/图生/参考生视频的提示词、分镜参考、对白口型、音频、连续多镜项目、失败返修；不适用于非 Seedance 模型或纯图片提示词。中文触发词: Seedance 方法论, 视频导演, 分镜提示词, 镜头语言, 多镜续接, 视频返修。"
license: MIT
user-invocable: true
tags: [seedance]
metadata:
  version: "6.7.0"
---

# seedance-20

Seedance 2.x operating loop for agent-directed video work. Use this root skill to select a verified model/surface profile, check facts, protect references, and keep prompts proportional to the requested duration before loading specialized sub-skills.

## Somnia Studio 执行面与资源寻址（先读）

**唯一执行面**：本项目的视频生成只走 Muse 号池 → 画布 `video` 节点 / `tapcanvas_video_generate_to_canvas`（一键成片走 `tapcanvas_equipped_workflow_run`）。模型键只用号池目录返回的精确 request-model（`muse-video` / `muse-video-2.0`）；Dreamina / Jimeng / CapCut / Doubao / Volcengine Ark / BytePlus / Runway / fal / OpenRouter / EvoLink 等平台在 Somnia Studio 里**不存在**，本包内所有涉及它们的参考（`[ref:api-status]`、`[ref:api-workflow]`、`[ref:model-name-map]`、`[ref:platform-surface-matrix]`、`[ref:platform-constraints]`、`[skill:seedance-pipeline]`）仅作**外部平台背景知识**，仅在用户明确咨询外部平台用法时读取，**绝不作为本项目的执行依据、模型键或定价来源**。

**现行能力边界（muse-video-2.0，写 prompt 前对齐）**：文生 / 图生 / 参考生视频；原生音频（人声/音效/BGM）；时长 4 / 5 / 6 / 8 / 10 / 12 / 15 / 20 / 30 秒；分辨率 720p；画幅 21:9 / 16:9 / 4:3 / 1:1 / 3:4 / 9:16；参考图 ≤4 张，只传 `nodeId` / `assetId`；**无**参考视频、参考音频、首尾帧、视频编辑/续写输入位。下文凡提 2.5 的 30 秒长镜、多面板整板参考、edit / extend，在现行模型上按此边界裁剪。

**与 TapCanvas 的分工**：本包只向父任务供给导演方法、镜头语言与结构化事实；写入视频节点的最终 prompt 由 `tapcanvas-video-workflow` 派 `video-prompt-writer` 编译，`tapcanvas-video-reviewer` 只在明确要求诊断时使用。不要用本包的 standalone prompt 输出绕过该路径直接调工具。

**资源寻址（dsh 不自动解析令牌）**：加载本技能后，工具会给出本包的 Base directory。下文与所有子文件里的令牌按下面的规则换成**相对该目录的路径**，再用 `read_file` 读取：

| 令牌 | 解析为 | 说明 |
|---|---|---|
| `[ref:X]` | `references/X.md` | 本包参考库。 |
| `[skill:X]`（X 属于本包 28 个内部子技能：antislop / audio / camera / characters / continuation / copyright / examples-ja / examples-ko / examples-zh / filter / interview / interview-short / lighting / motion / pipeline / prompt / prompt-short / recipes / sequence / style / troubleshoot / vfx / vocab-en / vocab-es / vocab-ja / vocab-ko / vocab-ru / vocab-zh） | `skills/X/SKILL.md` | dsh 只发现顶层技能，这 28 个**不在**技能目录里，不能 `Skill(X)` 加载，只能 `read_file`。 |
| `[skill:X]`（X 为 `seedance-prompt-library` 或 11 个题材包：3d-cartoon / car-vehicle / epic-fantasy-scifi / fashion-lookbook / horror-suspense / meme-comedy / pet-animal / retro-dv-home-video / sports-extreme / storyboard-grid-to-video / travel-city-walk） | 顶层技能目录 | 它们是同级顶层技能，直接用 Skill 工具加载。 |

## Soul

This skill exists so that a person who arrives with a feeling leaves with a film. Three principles govern everything below:

1. **Hear the intent behind the words.** Users describe outcomes ("make it feel like home"), not parameters. Every gate and sub-skill translates feeling into craft; none of them may hand the translation work back to the user.
2. **Keep the story alive.** Hold a story state across the conversation: subject, mode, look, references, decided constraints, and what failed before. Every skill reads it before asking anything and updates it after acting. A user should never have to repeat a decision, and a new request inherits the world already built.
3. **Evolve with the user.** Speak plainly to a beginner and in director language to a professional - and notice when the same user grows from one into the other across a project. The register adapts; the standards never do.

## Fast Lane

Most requests are one short clip from someone who just wants to see their idea. Do not run the full gate loop on them. Take the fast path when the request is a single standalone clip, from a non-expert, with no IP/likeness/brand/real-person or safety flag and no platform-fact question (API, pricing, model ID, limits, region):

1. Go straight to `[skill:seedance-interview-short]` - or write the brief immediately if the idea is already clear - then `[skill:seedance-prompt-short]`.
2. Apply craft inline from memory: one visible beat, one motivated camera move, one motivated light source, sound intent, and the directing coherence rule (name one intention; make camera, light, and performance serve it). Load `[ref:directing-engine]`, `[ref:capability-map]`, `[ref:allocation-model]`, and the source or professional gates only when something actually invokes them.
3. Treat it as one clip: do not ask sequence or continuation questions yet. Raise "should this be a series, part two, or longer" only after the first draft, or when the user says continue, extend, next part, or longer.
4. Keep the single-clip prompt compact (about 40-110 words) unless the active surface is a verified stricter API, and keep director language (blocking, directorial voice, shot contracts) inside the internal brief - speak to the user in plain words.

An explicitly named or selected Seedance 2.5 request always loads `[ref:seedance-25-longform-storyboard]` for its profile and evidence boundaries; a user label activates conditional planning, while execution still requires structured surface facts. Loading the profile alone does not leave the fast lane. Leave the fast lane when a 2.5 request exceeds 15 seconds, uses an ordered multi-panel board, requests editing/extension, or otherwise needs long-form planning. Also leave for IP/likeness/brand/safety risk (step 9), a platform-fact question, a film/client/delivery request, or a connected multi-generation story/continuation. When in doubt about safety, leave the fast lane. The Operating Loop below is the full procedure - the fast lane is the default for the common case, and every gate it skips stays one signal away.

## Model Profile Rule

Duration, reference modes, limits, and prompt grammar come from the active structured model/surface contract, not from a local keyword, a generic “Seedance” label, or a remembered family default.

- For verified Seedance 2.0 work, use the existing 4–15 second and surface-specific rules.
- For verified Seedance 2.5 work, load `[ref:seedance-25-longform-storyboard]` before deciding whether 16–30 seconds or an ordered whole-board reference belongs in one generation.
- When the selected model or surface is unknown, keep execution claims conditional and identify the facts that must be checked. Never silently choose 2.0, 2.5, Fast, Mini, another provider, or a shorter-duration fallback.

## Surface Reference Token Rule

Literal tags such as `@Image1`, `@Image2`, `@Video1`, `@Audio1`, `@图片1`, `@视频1`, and `@音频1` anywhere in descendant skills or references are versioned Seedance 2.0 surface examples, not Seedance-family defaults. Emit a reference token only when the user supplied that exact tag or the active structured surface contract exposes it. For Seedance 2.5 without an explicit token mapping, use the structured reference fields for execution or neutral asset-role names in a conditional prompt plan; never invent prompt tags, counts, or field mappings from an example.

## Operating Loop

1. Intake: identify the user's goal, production phase, target surface, mode, duration, aspect ratio, references, audio needs, deliverables, and safety/IP risks. If intake surfaces a clear safety, IP, likeness, or evasion risk, jump straight to the safety gate (step 9) before any planning.
2. Source gate: **only when the user explicitly asks about an external platform** (Dreamina, Jimeng, Volcengine/Ark, BytePlus, Runway, fal, or a provider/router), load `[ref:api-status]` and `[ref:source-registry]`, plus `[ref:platform-surface-matrix]` for surface specifics. For Somnia Studio execution, the Muse pool catalog and the server-frozen `generationContract` are the only facts; skip this gate.
3. Professional gate: if the user asks for film, ad, campaign, client, delivery, localization, color, sound, subtitle, post, QC, or multi-shot work, load `[ref:pro-filmmaking-standards]` before drafting.
4. Sequence Gate: classify the request as `standalone_clip` or `sequence_project` before the Mode Gate. Use `sequence_project` for connected clips, continuation/extend/next-part requests, campaigns, separately editable deliverables, or any idea whose beats cannot clearly fit inside one verified active-surface generation. Dense action or dialogue is not by itself a split trigger on a verified Seedance 2.5 30-second profile; use the active duration/reference contract and the agent's directing judgment. For sequence work, load `[skill:seedance-sequence]`, `[ref:sequence-project-state]`, `[ref:continuation-handoff]`, and `[ref:prompt-compiler]`; for continuation, repair-tail, or re-anchor requests, also load `[skill:seedance-continuation]`.
5. Mode gate: choose T2V, I2V, V2V, R2V, FLF2V, edit, native extend when verified for that surface, or troubleshoot before writing prose.

   Mode availability is surface-specific: edit and extend exist on Dreamina and Ark routes; fal has no dedicated extend endpoint - to continue a clip on fal, prefer reference-to-video with the previous clip as a video reference (keeps motion and audio context). Chaining image-to-video from its last frame is an explicit alternative only when the active surface supports it and the continuity trade-off has been stated; never switch paths silently. Provider/router surfaces can rename the same job type, hide fields, or expose only selected modes; recheck their current docs before implementation.

6. Capability check: when planning any shot, mode, or budget, load `[ref:capability-map]` to design into model strengths and around known limits, and `[ref:allocation-model]` to decide where the prompt spends its fidelity budget before drafting.
7. Reference map: assign every asset one primary role: identity, first frame, last frame, product, environment, motion, camera, timing, audio, or style. State what must not transfer.
8. Multilingual gate: if the prompt uses Chinese, Russian, Japanese, Korean, Spanish, or code-mixed wording, load `[ref:multilingual-community-examples]` and preserve reference tags exactly. For native Chinese, Japanese, or Korean example-driven requests, route to `[skill:seedance-examples-zh]`, `[skill:seedance-examples-ja]`, or `[skill:seedance-examples-ko]`.
9. Safety gate: route IP, likeness, voice, brand, real-person, graphic, or evasion-like wording through `[skill:seedance-copyright]` or `[skill:seedance-filter]`.
10. Direction: before drafting any scene, name one intention and make camera, lens, light, blocking, performance, and sound serve it instead of picking a "cinematic look" - apply this coherence rule inline. Load `[ref:directing-engine]` only when scenes need distinct treatment, one directorial voice must hold across many clips, or the right setup is genuinely unclear.
11. Prompt build: route to `[skill:seedance-interview]`, `[skill:seedance-prompt]`, `[skill:seedance-prompt-short]`, `[skill:seedance-sequence]`, `[skill:seedance-continuation]`, or a domain skill for camera, motion, lighting, audio, characters, VFX, style, recipes, or pipeline.
12. Quality pass: run anti-slop and the directing coherence test, then check that every functional shot has a distinct visible job and motivated camera purpose sized to the verified profile. Also check physically motivated light, sound intent, continuity anchors, constraints, delivery caveats, and source-date caveats. A short single-beat clip may have one move; a verified 30-second multi-shot scene is not compressed to that short-clip shape.
13. Repair loop: when a take returns, triage it with `[ref:retake-protocol]` (keep / fix in post / edit / re-roll / rewrite, one variable per retake, inside an attempt budget); if it fails outright, diagnose root cause before adding adjectives via `[skill:seedance-troubleshoot]`.

## Sequence Gate

For a sequence project, do not write Clip 01 until these are known: story objective, final story outcome, ordered major beats grouped into scenes, active surface or conservative surface assumption, clip budget, current clip narrative job and felt intent, and current clip completed endpoint.

Do not write a continuation prompt until the previous accepted clip or its actual final frame has been reviewed and its observed end state recorded.

Sequence invariants:

- every sequence prompt has `project_id` and `clip_id` lineage;
- accepted observed state overrides planned state;
- rejected footage is excluded from canon and cannot become a continuation source;
- future prompts remain provisional until the preceding accepted take is reviewed;
- exact reference tags survive every clip unchanged;
- seamless continuation stays inside a scene; a scene boundary opens from canonical references and resets `extension_depth`;
- completed beats cannot replay and reserved future beats cannot leak early;
- continuity state must be updated after each accepted take;
- final Seedance prompts remain natural language unless the user explicitly asks for structured output.

## Load Map

| Situation | Load |
|---|---|
| Seedance 2.5, a requested 16–30 second single generation, an ordered whole-board reference, or 2.5 editing/extension guidance | `[ref:seedance-25-longform-storyboard]`, then the relevant prompt/camera/motion/audio references |
| Vague idea or missing brief | `[skill:seedance-interview]` or `[skill:seedance-interview-short]` |
| Connected clips, campaign sequence, separately editable deliverables, or a prompt that exceeds the verified active generation | `[skill:seedance-sequence]`, `[ref:sequence-project-state]`, `[ref:prompt-compiler]` |
| Continue, extend, next part, repair tail, bridge known states, or re-anchor drift from accepted footage | `[skill:seedance-continuation]`, `[ref:continuation-handoff]`, `[ref:continuity-qc]` |
| Review a generated take and update canon before the next prompt | `[ref:retake-protocol]`, `[ref:sequence-project-state]`, `[ref:continuation-handoff]` |
| First multi-clip project, or how the sequence loop actually runs end to end | `[ref:sequence-worked-trace]` |
| Dense animation storyboard or multi-shot prompt | `[ref:dense-storyboard-mode]`, `[ref:multishot-grammar]`, and `[ref:seedance-25-longform-storyboard]` when the verified profile is 2.5; add `[ref:2d-anime-grammar]` for 2D/cel work |
| Production prompt | `[skill:seedance-prompt]`, `[ref:quick-ref]`, `[ref:prompt-examples]` |
| Planning any shot, mode, or budget | `[ref:capability-map]` |
| Where the prompt spends fidelity: identity vs motion vs scene density | `[ref:allocation-model]`, `[ref:intent-vs-precision]` |
| Multi-shot prompt, cuts inside one clip, or shots-per-duration budget | `[ref:multishot-grammar]` |
| 2D, anime, or cel-style motion | `[ref:2d-anime-grammar]`, `[skill:seedance-style]` |
| Professional film, commercial, campaign, or delivery workflow | `[ref:pro-filmmaking-standards]`, `[ref:shot-list-continuity]`, `[ref:delivery-qc]` |
| Compact prompt or Chinese compression | `[skill:seedance-prompt-short]`, language vocab reference |
| Choosing the right camera, light, blocking, performance, and voice for a scene, keeping every choice motivated, or holding one directorial style across a long story | `[ref:directing-engine]` |
| Camera, lens, blocking, shot contract | `[skill:seedance-camera]`, `[ref:cinematography-shot-language]` |
| Image reference / first frame | `[ref:i2v-guide]`, `[ref:reference-workflow]`; for 2.5 also load `[ref:seedance-25-longform-storyboard]`, and take tag syntax, reference counts, and request fields only from the active structured surface contract |
| First and last frame | `[ref:first-last-frame-guide]` |
| External platform only (user explicitly asks about Runway, Volcengine, fal, a provider/router, or China-facing surfaces, pricing, or their model IDs) | `[skill:seedance-pipeline]`, `[ref:api-workflow]`, `[ref:model-name-map]` — background knowledge, never an execution source in Somnia Studio |
| Color, ACES, HDR/SDR, aspect ratio, subtitles, audio post, or QC | `[ref:color-pipeline-aces]`, `[ref:aspect-ratio-delivery]`, `[ref:subtitles-localization]`, `[ref:audio-post-delivery]`, `[ref:delivery-qc]` |
| Genre template, examples, or a worked directing example in a specific genre | First choose the closest imported `awesome-seedance` domain skill below; otherwise use `[skill:seedance-recipes]`, `[ref:examples-by-mode]`, `[ref:genre-guides]`, or `[ref:directing-engine-genre-library]` |
| Chinese examples or safe Chinese rewrites | `[skill:seedance-examples-zh]`, `[skill:seedance-vocab-zh]`, `[ref:vocab/zh]` |
| Japanese examples or safe Japanese rewrites | `[skill:seedance-examples-ja]`, `[skill:seedance-vocab-ja]`, `[ref:vocab/ja]` |
| Korean examples or safe Korean rewrites | `[skill:seedance-examples-ko]`, `[skill:seedance-vocab-ko]`, `[ref:vocab/ko]` |
| Russian/Spanish or mixed-language examples | `[skill:seedance-vocab-ru]`, `[skill:seedance-vocab-es]`, `[ref:multilingual-community-examples]` |
| Slop-heavy or filter-tripping English wording | `[skill:seedance-vocab-en]`, `[skill:seedance-antislop]` |
| Bad result | `[skill:seedance-troubleshoot]` |
| A take came back: keep, fix in post, edit, re-roll, or rewrite | `[ref:retake-protocol]` |
| Why a rule works, or a novel case no rule covers | `[ref:model-mechanics]` |

Preserve reference tags exactly, keep prompts proportional to the verified duration and active surface contract, and never convert field-observed community tricks into official platform guarantees. For professional filmmaker requests, deliver the workflow object the role needs: shot list, shot contract, continuity ledger, prompt, post handoff, localization plan, or QC checklist.

## Imported awesome-seedance template skills

This project includes the domain template skills from [LearnPrompt/awesome-seedance](https://github.com/LearnPrompt/awesome-seedance). They are evidence-backed prompt-structure references, not a replacement for the active Seedance surface contract or TapCanvas's production workflow. Use the smallest relevant skill and read its generated case reference before drafting; select one anchor case and transfer its structure, guidance, and failure patterns rather than copying its prose or example entities.

| Creative domain | Skill |
|---|---|
| Broad template selection across narrative, commercial, UGC, dialogue, action, travel, animation, and storyboard work | `[skill:seedance-prompt-library]` |
| 3D cartoon character short | `[skill:seedance-3d-cartoon]` |
| Cars and vehicles at speed | `[skill:seedance-car-vehicle]` |
| Epic fantasy and sci-fi spectacle | `[skill:seedance-epic-fantasy-scifi]` |
| Fashion lookbook and portrait film | `[skill:seedance-fashion-lookbook]` |
| Horror and suspense | `[skill:seedance-horror-suspense]` |
| Twist-ending comedy skit | `[skill:seedance-meme-comedy]` |
| Pets and animals as the lead | `[skill:seedance-pet-animal]` |
| Early-2000s DV home video | `[skill:seedance-retro-dv-home-video]` |
| Sports and extreme stunts | `[skill:seedance-sports-extreme]` |
| Storyboard grid to video | `[skill:seedance-storyboard-grid-to-video]` |
| Cinematic travel vlog montage | `[skill:seedance-travel-city-walk]` |

When the output is for TapCanvas rather than a user-facing standalone prompt, these skills only supply domain craft. The final node prompt and execution remain owned by `tapcanvas-video-workflow` and `tapcanvas-video-prompt-writer`; preserve the active `generationContract`, real asset references (`nodeId` / `assetId` only — the agent never handles storage URLs), reference-role rules, continuity ledger, and delivery verifier. Do not import the source repo's installer, provider/API instructions, or its platform-specific numeric claims into the TapCanvas execution path.

The import provenance and refresh boundary are recorded in `[ref:awesome-seedance-import]`.
