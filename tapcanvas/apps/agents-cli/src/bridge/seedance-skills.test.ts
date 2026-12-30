import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 契约：seedance-* 技能包必须能被 dsh 真实发现并加载，且其资源寻址、模型键、路径在 Somnia Studio 下自洽。
// 用 harness 自带的 FileSystemSkillProvider（与 tapcanvas.patch.yml 里 skill-filesystem 同一份代码）做真实发现，
// 不 mock 解析器，避免 frontmatter 回归只在运行时才暴露。

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const skillsRoot = path.join(appRoot, 'skills');
const SEEDANCE = readdirSync(skillsRoot).filter((name) => name.startsWith('seedance-')).sort();
// seedance-20 自带的内部子技能目录（dsh 非递归发现，这些只能通过 read_file 访问）
const SEEDANCE_20_INNER = new Set([
  'antislop', 'audio', 'camera', 'characters', 'continuation', 'copyright', 'examples-ja', 'examples-ko', 'examples-zh',
  'filter', 'interview', 'interview-short', 'lighting', 'motion', 'pipeline', 'prompt', 'prompt-short', 'recipes',
  'sequence', 'style', 'troubleshoot', 'vfx', 'vocab-en', 'vocab-es', 'vocab-ja', 'vocab-ko', 'vocab-ru', 'vocab-zh',
]);

type Candidate = { name: string; path?: string };
type Provider = {
  list(options: { cwd: string }): Promise<unknown>;
  get(candidate: Candidate, options: Record<string, never>): Promise<{ name: string; description: string; content: string; invocation: { modelInvocable: boolean; userInvocable: boolean } }>;
  dispose(): Promise<void>;
};

// dsh-skill-filesystem 是 @deepseek-ai/dsh 的传递依赖，经 dsh 包位置解析而不新增依赖声明。
async function loadRealProvider(): Promise<{ provider: Provider; warnings: string[] }> {
  const require = createRequire(import.meta.url);
  const fromDsh = createRequire(require.resolve('@deepseek-ai/dsh/package.json'));
  const module = await import(pathToFileURL(fromDsh.resolve('@deepseek-ai/dsh-skill-filesystem')).href) as { FileSystemSkillProvider: new (ctx: unknown, control: unknown, config?: Record<string, unknown>) => Provider };
  const warnings: string[] = [];
  const ctx = { logger: { warn: (message: string) => warnings.push(String(message)), info() {}, debug() {}, error() {} }, get: () => undefined, on() {} };
  const control = { invalidate() {}, signal: new AbortController().signal };
  const provider = new module.FileSystemSkillProvider(ctx, control, { includeDefaultRoots: false, bundledSkillDir: skillsRoot, watch: false });
  return { provider, warnings };
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out); else out.push(full);
  }
  return out;
}

function textFiles(dir: string): Array<{ file: string; text: string }> {
  return walk(dir).filter((f) => /\.(md|json|py|ya?ml|mjs|txt)$/u.test(f)).map((f) => ({ file: f, text: readFileSync(f, 'utf8') }));
}

test('16 seedance-* 技能包全部被 dsh 真实发现、frontmatter 合法、可加载且无告警', async () => {
  assert.equal(SEEDANCE.length, 16, 'seedance-* 目录数量应为 16');
  const { provider, warnings } = await loadRealProvider();
  try {
    const listed = await provider.list({ cwd: appRoot }) as Candidate[] | { candidates: Candidate[] };
    const candidates = Array.isArray(listed) ? listed : listed.candidates;
    const byName = new Map(candidates.map((c) => [c.name, c]));
    for (const name of SEEDANCE) {
      const candidate = byName.get(name);
      assert.ok(candidate, `${name} 未被 dsh 发现`);
      const definition = await provider.get(candidate, {});
      assert.equal(definition.name, name);
      assert.ok(definition.description.trim().length > 0, `${name} description 为空`);
      assert.ok(definition.content.trim().length > 0, `${name} 正文为空`);
    }
    assert.deepEqual(warnings.filter((w) => /seedance/u.test(w)), [], 'seedance-* 不应产生 skill-filesystem 告警');
  } finally {
    await provider.dispose();
  }
});

test('seedance-20 的 28 个嵌套子技能不被发现（dsh 非递归），根技能令牌图例覆盖全部内部子技能', async () => {
  const { provider } = await loadRealProvider();
  try {
    const listed = await provider.list({ cwd: appRoot }) as Candidate[] | { candidates: Candidate[] };
    const candidates = Array.isArray(listed) ? listed : listed.candidates;
    const nested = candidates.filter((c) => c.path?.includes(`${path.sep}seedance-20${path.sep}skills${path.sep}`));
    assert.equal(nested.length, 0);
  } finally {
    await provider.dispose();
  }
  const innerDirs = readdirSync(path.join(skillsRoot, 'seedance-20', 'skills')).sort();
  assert.deepEqual(innerDirs, [...SEEDANCE_20_INNER].map((n) => `seedance-${n}`).sort());
  const root = readFileSync(path.join(skillsRoot, 'seedance-20', 'SKILL.md'), 'utf8');
  for (const n of SEEDANCE_20_INNER) assert.ok(root.includes(n), `根 SKILL.md 令牌图例缺少内部子技能 ${n}`);
});

test('每个 seedance 技能正文里的 [ref:] / [skill:] 令牌都能落到真实文件或顶层技能', () => {
  const tokenRe = /\[(ref|skill):([a-z0-9_./-]+)\]/gu;
  for (const name of SEEDANCE) {
    const root = path.join(skillsRoot, name);
    const body = readFileSync(path.join(root, 'SKILL.md'), 'utf8');
    for (const match of body.matchAll(tokenRe)) {
      const [, kind, inner] = match;
      if (kind === 'ref') {
        assert.ok(existsSync(path.join(root, 'references', `${inner}.md`)), `${name}: [ref:${inner}] 指向不存在的 references/${inner}.md`);
      } else if (name === 'seedance-20' && SEEDANCE_20_INNER.has(inner.replace(/^seedance-/u, ''))) {
        assert.ok(existsSync(path.join(root, 'skills', inner, 'SKILL.md')), `${name}: [skill:${inner}] 指向不存在的 skills/${inner}/SKILL.md`);
      } else {
        assert.ok(existsSync(path.join(skillsRoot, inner, 'SKILL.md')), `${name}: [skill:${inner}] 既不是内部子技能也不是顶层技能`);
      }
    }
  }
});

test('seedance-20 全部文件中的 [ref:] / [skill:] 令牌（含子技能与归档）都可解析', () => {
  const root = path.join(skillsRoot, 'seedance-20');
  const tokenRe = /\[(ref|skill):([a-z0-9_./-]+)\]/gu;
  for (const { file, text } of textFiles(root)) {
    for (const match of text.matchAll(tokenRe)) {
      const [, kind, inner] = match;
      const target = kind === 'ref' ? path.join(root, 'references', `${inner}.md`)
        : SEEDANCE_20_INNER.has(inner.replace(/^seedance-/u, '')) ? path.join(root, 'skills', inner, 'SKILL.md')
          : path.join(skillsRoot, inner, 'SKILL.md');
      assert.ok(existsSync(target), `${path.relative(root, file)}: 令牌 [${kind}:${inner}] 无法解析`);
    }
  }
});

test('seedance-20 子技能不再用裸 references/ 相对路径（从 skills/<name>/ 出发会解析错位）', () => {
  const inner = path.join(skillsRoot, 'seedance-20', 'skills');
  for (const { file, text } of textFiles(inner)) {
    assert.ok(!/`references\//u.test(text), `${path.relative(inner, file)} 仍有裸 references/ 路径，应改为 [ref:] 令牌`);
  }
});

test('seedance-* 不含上游本机绝对路径、失效域名与悬空技能引用', () => {
  const forbidden: Array<[RegExp, string]> = [
    [/~\/\.codex\//u, 'Codex 安装路径'],
    [/\/Users\/[^\s'"`)]+|\/home\/[^\s'"`)]+/u, '上游本机绝对路径'],
    [/file\.beqlee\.icu/u, '失效域名'],
    [/\bsd2-pe\b/u, '已不存在的技能 sd2-pe'],
  ];
  for (const name of SEEDANCE) {
    for (const { file, text } of textFiles(path.join(skillsRoot, name))) {
      for (const [re, label] of forbidden) assert.ok(!re.test(text), `${path.relative(skillsRoot, file)} 含${label}`);
    }
  }
});

test('seedance-2-video-gen 与 model-name-map 不再把上游厂商模型键当作现行执行键', () => {
  const files = textFiles(path.join(skillsRoot, 'seedance-2-video-gen'));
  for (const { file, text } of files) {
    const rel = path.relative(skillsRoot, file);
    // EvoLink 请求体形态与已不存在的参考视频/音频入参，任何形式都不允许残留
    assert.ok(!/"model"\s*:|referenceVideos|referenceAudio/u.test(text), `${rel} 残留 EvoLink 载荷或参考视频/音频参数`);
    // 上游厂商模型键只允许出现在明确禁止它的句子里
    const mentioning = text.split('\n').filter((line) => /doubao-seedance|seedance-2\.0-(text|image|reference)-to-video/u.test(line));
    for (const line of mentioning) assert.ok(/不要输出|禁止|不得|号池里不存在/u.test(line), `${rel} 把上游模型键当作可执行键: ${line.trim()}`);
  }
  const gen = files.map((f) => f.text).join('\n');
  for (const required of ['muse-video-2.0', 'tapcanvas_video_generate_to_canvas', '720p', '0–4']) assert.ok(gen.includes(required), `seedance-2-video-gen 缺少现行口径 ${required}`);

  const map = readFileSync(path.join(skillsRoot, 'seedance-20', 'references', 'model-name-map.md'), 'utf8');
  assert.ok(!/Current TapCanvas public key/u.test(map), 'model-name-map 仍把 doubao 键声明为现行 TapCanvas 键');
  assert.ok(/muse-video-2\.0/u.test(map));
  const root = readFileSync(path.join(skillsRoot, 'seedance-20', 'SKILL.md'), 'utf8');
  assert.ok(!/across Dreamina, Jimeng, CapCut, Doubao/u.test(root), 'seedance-20 描述仍以外部平台清单为触发面');
  assert.ok(root.includes('muse-video-2.0') && root.includes('`[ref:X]`'), 'seedance-20 根技能应声明 Somnia 执行面与令牌图例');
});

test('seedance-2-video-gen 对模型可见（不是孤儿技能），其余 15 个同样可被模型调用', async () => {
  const { provider } = await loadRealProvider();
  try {
    const listed = await provider.list({ cwd: appRoot }) as Candidate[] | { candidates: Candidate[] };
    const candidates = Array.isArray(listed) ? listed : listed.candidates;
    for (const name of SEEDANCE) {
      const definition = await provider.get(candidates.find((c) => c.name === name)!, {});
      assert.equal(definition.invocation.modelInvocable, true, `${name} 应可被模型调用`);
    }
  } finally {
    await provider.dispose();
  }
});

test('seedance-emotion-director 与 seedance-prompt-library 的跨技能引用指向真实文件', () => {
  const emotion = readFileSync(path.join(skillsRoot, 'seedance-emotion-director', 'SKILL.md'), 'utf8');
  assert.ok(!/reference-xhs-director-theory/u.test(emotion), 'emotion-director 仍引用已删除的 xhs 文件');
  assert.ok(!/reviewer` 的 V4/u.test(emotion), 'emotion-director 仍指向 reviewer 已不存在的 V4');
  assert.ok(existsSync(path.join(skillsRoot, 'tapcanvas-storyboard-expert', 'references', '镜头语言规则.md')));

  const library = readFileSync(path.join(skillsRoot, 'seedance-prompt-library', 'SKILL.md'), 'utf8');
  assert.ok(!/generate-skill-reference\.mjs/u.test(library), 'prompt-library 仍引用不存在的生成器脚本');
  assert.ok(existsSync(path.join(skillsRoot, 'seedance-20', 'references', 'awesome-seedance-import.md')));
});
