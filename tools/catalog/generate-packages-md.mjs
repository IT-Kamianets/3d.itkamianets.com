// Writes src/assets/packages.md, served at https://3d.itkamianets.com/packages.md: every public package
// of the engine in one Markdown file, for developers and AI agents choosing packages for a new
// constructor or game. Generated from the same catalog as the website (src/data/catalog), so the
// two never disagree. Runs before every build; edit the catalog, not the output.
//
// Usage: node tools/catalog/generate-packages-md.mjs

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readJson = async (file) => JSON.parse(await readFile(path.join(rootDir, file), 'utf8'));

const packages = await readJson('src/data/catalog/packages.json');
const constructors = await readJson('src/data/catalog/constructors.json');
const applications = await readJson('src/data/catalog/applications.json');
const company = await readJson('src/data/company/company.json');

const siteUrl = (company.siteUrl || 'https://3d.itkamianets.com').replace(/\/$/, '');
const orgUrl = 'https://github.com/IT-Kamianets';
const bySlug = new Map(packages.map((item) => [item.slug, item]));

const GROUPS = [
	{
		name: 'Schemas',
		text: 'JSON formats with no engine. Not Unity packages: read them, validate against them, or use the Unity package that implements them.',
	},
	{ name: 'Core', text: 'Unity systems every 3D game needs.' },
	{
		name: 'Game kit',
		text: 'Building blocks for shipping a game: screens, saves, generated sounds, scene-builder helpers, and the shared start screens, sign-in, self-update and online sessions.',
	},
	{
		name: 'Specific',
		text: 'Editing tools, devices, platforms and services that only some games need.',
	},
	{
		name: 'Constructor',
		text: 'The parts of a constructor: its camera, its controls, and a starter project.',
	},
];

/** Every engine package a package needs, directly or not, ordered so each comes after what it needs. */
const installOrder = (slug) => {
	const order = [];
	const visit = (current) => {
		for (const dependency of bySlug.get(current)?.dependencies ?? []) {
			if (!order.includes(dependency)) {
				visit(dependency);
				order.push(dependency);
			}
		}
	};
	visit(slug);
	return order.filter((item) => bySlug.get(item)?.packageId);
};

const usedBy = (slug) =>
	packages.filter((item) => item.dependencies.includes(slug)).map((item) => item.slug);
const anchor = (slug) => `#${slug.replace(/[^a-z0-9-]/g, '')}`;
const link = (slug) => `[\`${slug}\`](${anchor(slug)})`;
const list = (items) => items.map((item) => `- ${item}`).join('\n');
const gitUrl = (slug) => {
	const tag = bySlug.get(slug)?.tag;
	return `${orgUrl}/${slug}.git${tag ? `#${tag}` : ''}`;
};

const kindOf = (item) =>
	item.packageId
		? `Unity package \`${item.packageId}\``
		: item.group === 'Schemas'
			? 'JSON Schema (2020-12)'
			: 'Unity project';

const FENCE = '```';

/** The package's main public members as a table; pipes in member names are escaped for Markdown. */
const apiTable = (item) =>
	item.api.length
		? [
				'',
				'**API:**',
				'',
				'| Member | What it does |',
				'|---|---|',
				...item.api.map(
					(entry) => `| \`${entry.name.replace(/\|/g, '\\|')}\` | ${entry.text} |`,
				),
				'',
			].join('\n')
		: '';

/** A short code sample: JSON for schemas, C# for Unity packages, plain text for the template. */
const exampleBlock = (item) => {
	if (!item.example) {
		return '';
	}

	const language = item.group === 'Schemas' ? 'json' : item.packageId ? 'csharp' : 'json';

	return ['', '**Example:**', '', `${FENCE}${language}`, item.example, FENCE, ''].join('\n');
};

const packageSection = (item) => {
	const order = installOrder(item.slug);
	// The install order above already covers the catalog's "add its engine packages first" requirement.
	const requirements = item.requirements.filter(
		(text) => !text.startsWith('Add its engine packages first'),
	);
	const users = usedBy(item.slug);
	const install = item.packageId
		? [
				'```text',
				gitUrl(item.slug),
				'```',
				'',
				order.length
					? `Unity does not resolve git dependencies of a git package, so add these first, in this order: ${order.map((slug) => `\`${slug}\``).join(' → ')}.`
					: 'No engine packages to add first.',
				...(requirements.length ? ['', 'Requirements:', '', list(requirements)] : []),
				...(item.optional.length ? ['', 'Optional:', '', list(item.optional)] : []),
			].join('\n')
		: item.install;

	return `### ${item.slug}

${item.summary}

| | |
|---|---|
| Kind | ${kindOf(item)} |
| Version | ${item.version || '-'}${item.tag ? ` (tag \`${item.tag}\`)` : ''} |
| Depends on | ${item.dependencies.length ? item.dependencies.map(link).join(', ') : 'nothing'} |
| Used by | ${users.length ? users.map(link).join(', ') : 'nothing in the engine'} |
| Repository | ${orgUrl}/${item.slug} |
| Page | ${siteUrl}/packages/${item.slug} |

**Purpose.** ${item.purpose}

**Usage.** ${item.usage}

**Includes:**

${list(item.current)}
${item.limits.length ? `
**Known limits:**

${list(item.limits)}
` : ''}${apiTable(item)}${exampleBlock(item)}
**Install:**

${install}
`;
};

const constructorSection = (item) => {
	const parts = item.parts.length ? item.parts.map(link).join(', ') : '-';

	return `### ${item.name}

${item.description}

| | |
|---|---|
| Camera | ${item.tagline} |
| Games like | ${item.examples.join(', ')} |
| Engine packages | ${item.packages.map(link).join(', ')} |
| Constructor packages | ${parts} |
| Starter repository | ${orgUrl}/${item.repo} |
| Page | ${siteUrl}/constructors/${item.slug} |
`;
};

const applicationSection = (item) => `### ${item.name}

${item.description}

| | |
|---|---|
| Constructor | ${item.constructorSlug ? `[${constructors.find((c) => c.slug === item.constructorSlug).name}](${siteUrl}/constructors/${item.constructorSlug})` : '-'} |
| Engine packages | ${item.packages.length ? item.packages.map(link).join(', ') : '-'} |
| Platforms | ${item.platforms.join(', ')} |
| Website | ${item.site || '-'} |
| Source | ${item.repo} |
| Page | ${siteUrl}/applications/${item.slug} |
`;

const markdown = `# IT Kamianets 3D Engine: packages

Every public package of the IT Kamianets 3D Engine: what it does, what it depends on, and how to install it. Use this file to choose packages for a new constructor or game.

- Website: ${siteUrl}
- Source: ${orgUrl}
- This file: ${siteUrl}/packages.md (generated from the website catalog on every build)

${packages.length} packages: ${GROUPS.map((group) => `${packages.filter((item) => item.group === group.name).length} ${group.name.toLowerCase()}`).join(', ')}. ${constructors.length} constructors, ${applications.length} applications.

## How the engine is built

\`\`\`text
schemas            3d-*-schema                JSON, no engine
Unity packages     3d-unity-*                 core systems, game kit, specific ones
constructors       3d-constructor-<style>-*   one per camera style
game packages      <game>-*                   game-owned; outside this catalog
\`\`\`

Each layer uses only the layers above it in this list. Game rules never go into engine or constructor packages.

## Using packages

**Start a game from a starter repository.** Each constructor has one (\`${orgUrl}/3d-constructor-<style>\`, listed under Constructors). Clone it under your game name; its AGENTS.md walks you or your AI agent through creating the Unity project, the engine packages to add, and what to build first.

**Add a package to an existing Unity project.** In Unity, \`Window › Package Manager › + › Add package from git URL\`, then paste the package's git URL. Add its dependencies first: each package below lists its install order. The URLs below are pinned to each package's release tag (\`#vX.Y.Z\`); a package without a tag yet has a plain URL, which follows \`master\`. Every package also declares its engine dependencies in \`package.json\`, so once the packages are on the OpenUPM registry (scope \`com.itkamianets\`, coming soon) Unity resolves the whole tree.

**Recommended Unity version: 6000.6.12f1.** The engine packages and the games built on them are tested on this editor, so using it keeps your project aligned with them. It is a suggestion, not a requirement: any Unity 6000.6 editor works, and a different version is at your own risk.

**Name your own packages** \`<game>-<part>\`, with the Unity package id \`com.itkamianets.<game>-<part>\`. A new game usually starts with the interface (\`<game>-menus\`, \`<game>-hud\`) and the gameplay (\`<game>-core\`, \`<game>-maps\`). A package that more than one game could use belongs in the engine instead.

**Change an engine package through a pull request.** Clone it into your game's \`Packages/<package>\` directory. Unity loads the embedded copy instead of its Git URL; keep the manifest unchanged and keep the embedded repository out of the game's history. Work on a branch or fork, open a pull request, then remove the working clone after merging and pin the Git URL to the merged revision. Full flow: ${siteUrl}/docs/start-a-game


## Packages at a glance

${GROUPS.map(
	(group) => `### ${group.name}

${group.text}

| Package | What it does | Depends on |
|---|---|---|
${packages
	.filter((item) => item.group === group.name)
	.map(
		(item) =>
			`| ${link(item.slug)} | ${item.summary} | ${item.dependencies.length ? item.dependencies.map((slug) => `\`${slug}\``).join(', ') : '-'} |`,
	)
	.join('\n')}`,
).join('\n\n')}

## Constructors

A constructor is a starter project for one camera style. Character View has camera and controls packages; fixed and top-down camera packages do not include complete player controls. Other styles still need implementation.

${constructors.map(constructorSection).join('\n')}
## Applications

Games and apps built with the engine. Their own packages, rules and content live in their repositories.

${applications.map(applicationSection).join('\n')}
${GROUPS.map(
	(group) => `## ${group.name}

${group.text}

${packages
	.filter((item) => item.group === group.name)
	.map(packageSection)
	.join('\n')}`,
).join('\n')}`;

await writeFile(path.join(rootDir, 'src/assets/packages.md'), markdown.replace(/\n{3,}/g, '\n\n'));
console.log(
	`packages.md: ${packages.length} packages, ${constructors.length} constructors, ${applications.length} applications`,
);
