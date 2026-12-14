import fs from 'node:fs';
import path from 'node:path';
import { createRequire, isBuiltin } from 'node:module';
import { parseArgs } from 'node:util';

const help = `Usage: node scripts/dep-map.mjs <command> <file or term> [target] [options]

  find <term>                Match paths and filenames
  imports <file>             Show what a file imports
  dependents <file>          Show which files import it
  tests <file>               Find tests connected by import paths
  trace <from> <to>          Find a shortest static internal import path

  --limit N      Result rows (default 8, maximum 50)
  --depth N      Hop limit (default 1, 3 for tests, 6 for trace; maximum 12)
  --via FILE     Include a known waypoint in a trace
  --types        Include explicit type-only imports
  --test-files   Include tests in imports, dependents and trace
  --tooling      Include build/config scripts and tooling helpers
  --single       Use the single-file Vite aircraft image alias
  --root PATH    Source checkout (default current directory)

Queries read local files and follow file-level imports. Use rg for symbols.
Test results identify import connections.
Runtime handoffs such as Electron IPC are documented in the HTML map.`;

const codePattern = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const projectPattern = /\.(?:[cm]?[jt]s|[jt]sx|css|json|html)$/;
const skipDirectories = new Set(['node_modules', 'dist', 'dist-single', 'release', 'public', 'coverage', 'screenshots']);
const isTest = (file) => /\.(?:test|spec)\.[^.]+$|\/e2e\//.test(file);
const isTool = (file) => /\/scripts\/|\/src\/(?:testing|qa|bots)\/|\/vite\.config\./.test(file);

function discover(root) {
  const files = [];
  function visit(relative) {
    for (const entry of fs.readdirSync(path.join(root, relative), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const file = path.posix.join(relative, entry.name);
      if (entry.isDirectory() && !skipDirectories.has(entry.name)) visit(file);
      if (entry.isFile() && projectPattern.test(file)) files.push(file);
    }
  }
  visit('packages');
  return files.sort();
}

function rankFiles(files, term) {
  const normalized = term.replaceAll('\\', '/').replace(/^\.\//, '').toLowerCase();
  if (!normalized.trim()) throw Error('Provide a filename or path fragment.');
  const words = normalized.trim().split(/\s+/);
  return files.map((file) => {
    const lower = file.toLowerCase();
    const leaf = path.posix.basename(lower);
    const rank = lower === normalized ? 0 : lower.endsWith(`/${normalized}`) ? 1 : leaf.replace(codePattern, '') === normalized ? 2 : words.every((word) => lower.includes(word)) ? 3 : 4;
    return { file, rank };
  }).filter((item) => item.rank < 4).sort((a, b) => a.rank - b.rank || Number(isTest(a.file)) - Number(isTest(b.file)) || a.file.length - b.file.length || a.file.localeCompare(b.file));
}

function chooseFile(files, term, limit) {
  const matches = rankFiles(files, term);
  if (!matches.length) throw Error(`No match for ${term}. Try find with a shorter term.`);
  if (matches.length === 1 || matches[0].rank < matches[1].rank) return matches[0].file;
  const choices = matches.filter((item) => item.rank === matches[0].rank);
  const rest = choices.length > limit ? `\n… ${choices.length - limit} more. Narrow the path.` : '';
  throw Error(`Ambiguous file ${term}. Use one of these paths.\n${choices.slice(0, limit).map((item) => `  ${item.file}`).join('\n')}${rest}`);
}

function projectResolver(root, files, options) {
  const pool = new Set(files);
  const entryPoints = new Map(files.filter((file) => /^packages\/[^/]+\/package\.json$/.test(file)).flatMap((file) => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
    return manifest.main ? [[manifest.name, path.posix.join(path.posix.dirname(file), manifest.main)]] : [];
  }));
  const extensions = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.jsx', '.json', '.css'];
  const substitutions = { '.js': ['.ts', '.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };
  return (from, specifier) => {
    const spec = specifier.split(/[?#]/, 1)[0];
    if (options.single && from.startsWith('packages/app/src/aircraft/') && spec === './imageSource') return 'packages/app/src/aircraft/imageSource.single.ts';
    if (entryPoints.has(spec)) return entryPoints.get(spec);
    if (!spec.startsWith('.') && !spec.startsWith('/')) return null;
    const base = spec.startsWith('/') && from.startsWith('packages/app/') ? `packages/app${spec}` : path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
    const ext = path.posix.extname(base);
    const variants = (substitutions[ext] ?? []).map((replacement) => base.slice(0, -ext.length) + replacement);
    return [base, ...variants, ...extensions.map((value) => base + value), ...extensions.map((value) => `${base}/index${value}`)].find((file) => pool.has(file)) ?? null;
  };
}

function parseReferences(ts, file, text) {
  if (file.endsWith('.html')) {
    return [...text.matchAll(/<script\s+type=["']module["']\s+src=["']([^"']+)["']/g)].map((match) => ({
      spec: match[1], kind: 'entry', line: text.slice(0, match.index).split('\n').length,
    }));
  }
  if (!codePattern.test(file)) return [];
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const refs = [];
  const onlyTypes = (binding) => !!binding?.elements?.length && binding.elements.every((item) => item.isTypeOnly);
  const literal = (node) => node && ts.isStringLiteralLike(node) ? node.text : null;
  const lineOf = (pos) => tree.getLineAndCharacterOfPosition(pos).line + 1;
  for (const ref of [...tree.typeReferenceDirectives, ...tree.referencedFiles]) refs.push({ spec: ref.fileName, kind: 'type', line: lineOf(ref.pos) });
  function visit(node) {
    let spec = null;
    let kind;
    if (ts.isImportDeclaration(node)) {
      spec = literal(node.moduleSpecifier);
      const clause = node.importClause;
      kind = clause && (clause.isTypeOnly || (!clause.name && onlyTypes(clause.namedBindings))) ? 'type' : 'import';
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      spec = literal(node.moduleSpecifier);
      kind = node.isTypeOnly || onlyTypes(node.exportClause) ? 'type' : 're-export';
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      spec = literal(node.argument.literal);
      kind = 'type';
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      spec = literal(node.moduleReference.expression);
      kind = node.isTypeOnly ? 'type' : 'require';
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(tree);
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) kind = 'dynamic';
      else if (callee === 'require') kind = 'require';
      else if (callee === 'require.resolve') kind = 'resolve';
      else if (callee === 'import.meta.glob') kind = 'glob';
      if (kind) spec = literal(node.arguments[0]);
    }
    if (spec !== null) refs.push({ spec, kind, line: lineOf(node.getStart(tree)) });
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return refs;
}

function makeGraph(root, files, options, selected, command) {
  let ts;
  const require = createRequire(path.join(root, 'package.json'));
  try { ts = require('typescript'); }
  catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
    throw Error('TypeScript is missing in this checkout. Run the repository’s pnpm install, or use find for path lookup.');
  }
  const resolve = projectResolver(root, files, options);
  const permits = (file) => {
    if (selected.has(file)) return true;
    if (isTest(file)) return options['test-files'] || command === 'tests';
    return !isTool(file) || options.tooling;
  };
  const parsed = new Map();
  function importsOf(from) {
    if (parsed.has(from)) return parsed.get(from);
    if (!permits(from) || !(codePattern.test(from) || from.endsWith('.html'))) return [];
    const local = [];
    const text = fs.readFileSync(path.join(root, from), 'utf8');
    for (const ref of parseReferences(ts, from, text)) {
      if (ref.kind === 'type' && !options.types) continue;
      const to = ref.kind === 'glob' ? null : resolve(from, ref.spec);
      if (to && !permits(to)) continue;
      local.push({ ...ref, from, to });
    }
    parsed.set(from, local);
    return local;
  }
  let incoming;
  function dependentsOf(file) {
    if (!incoming) {
      incoming = new Map();
      for (const from of files) {
        for (const edge of importsOf(from)) {
          if (!edge.to || edge.kind === 'resolve') continue;
          if (!incoming.has(edge.to)) incoming.set(edge.to, []);
          incoming.get(edge.to).push(edge);
        }
      }
    }
    return incoming.get(file) ?? [];
  }
  return { importsOf, dependentsOf };
}

function traverse(graph, start, reverse, depth) {
  const queue = [start];
  const reached = new Map([[start, { distance: 0 }]]);
  for (let i = 0; i < queue.length; i += 1) {
    const from = queue[i];
    const current = reached.get(from);
    if (current.distance >= depth) continue;
    const edges = reverse ? graph.dependentsOf(from) : graph.importsOf(from);
    for (const edge of edges) {
      const file = reverse ? edge.from : edge.to;
      if (!file || edge.kind === 'resolve' || reached.has(file)) continue;
      reached.set(file, { parent: from, edge, distance: current.distance + 1 });
      queue.push(file);
    }
  }
  return reached;
}

function printRows(title, rows, limit) {
  console.log(`${title} · ${rows.length}${rows.length > limit ? ` (showing ${limit})` : ''}`);
  for (const item of rows.slice(0, limit)) console.log(item);
  if (rows.length > limit) console.log(`… ${rows.length - limit} more. Use --limit to expand.`);
}

function boundedNumber(value, fallback, max, name) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > max) throw Error(`${name} must be 1–${max}.`);
  return n;
}

function testPriority(file, test) {
  const moduleName = path.posix.basename(file).replace(codePattern, '');
  const testName = path.posix.basename(test).replace(/\.(?:test|spec)\.[^.]+$/, '');
  const sameDirectory = path.posix.dirname(file) === path.posix.dirname(test);
  return moduleName === testName ? 0 : sameDirectory ? 1 : 2;
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' }, root: { type: 'string' }, limit: { type: 'string' }, depth: { type: 'string' }, via: { type: 'string' },
      types: { type: 'boolean' }, 'test-files': { type: 'boolean' }, tooling: { type: 'boolean' }, single: { type: 'boolean' },
    },
  });
  if (values.help || !positionals.length) { console.log(help); return; }
  const [cmd, term, goal] = positionals;
  const validLength = cmd === 'find' || positionals.length === (cmd === 'trace' ? 3 : 2);
  if (!['find', 'imports', 'dependents', 'tests', 'trace'].includes(cmd) || !term || !validLength) throw Error('Invalid command or arguments. Use --help for syntax.');
  if (values.via !== undefined && cmd !== 'trace') throw Error('--via is available only with trace.');
  const root = path.resolve(values.root ?? '.');
  if (!fs.existsSync(path.join(root, 'packages/app/package.json'))) throw Error('Run from the Air.io repository root or provide --root.');
  const limit = boundedNumber(values.limit, 8, 50, '--limit');
  const depth = boundedNumber(values.depth, cmd === 'tests' ? 3 : cmd === 'trace' ? 6 : 1, 12, '--depth');
  const files = discover(root);
  if (cmd === 'find') { printRows('Matching files', rankFiles(files, positionals.slice(1).join(' ')).map((item) => item.file), limit); return; }
  const file = chooseFile(files, term, limit);
  const endpoint = goal ? chooseFile(files, goal, limit) : null;
  const waypoint = values.via === undefined ? null : chooseFile(files, values.via, limit);
  const stops = [file, ...(waypoint ? [waypoint] : []), ...(endpoint ? [endpoint] : [])];
  const graph = makeGraph(root, files, values, new Set(stops), cmd);

  if (cmd === 'trace') {
    const chain = [];
    for (let i = 1; i < stops.length; i += 1) {
      const reached = traverse(graph, stops[i - 1], false, depth - chain.length);
      if (!reached.has(stops[i])) { console.log(`No internal import path for ${stops[i - 1]} → ${stops[i]} within the remaining hop budget. Try --depth, --types, or --tooling.`); return; }
      const segment = [];
      for (let info = reached.get(stops[i]); info.edge; info = reached.get(info.parent)) segment.push(info.edge);
      chain.push(...segment.reverse());
    }
    printRows(`Static import path · ${stops.join(' → ')}`, chain.map((edge) => `${edge.from}:${edge.line} -> ${edge.to} [${edge.kind}]`), limit);
    return;
  }

  if (cmd === 'imports') {
    const direct = graph.importsOf(file).map((edge) => {
      const target = edge.to ?? edge.spec;
      const kind = !edge.to && isBuiltin(edge.spec) ? 'Node built-in' : edge.kind;
      return `L${edge.line} -> ${target} [${kind}]`;
    });
    if (depth > 1) {
      const reached = traverse(graph, file, false, depth);
      for (const [target, info] of reached) if (info.distance > 1) direct.push(`${target} [${info.distance} hops via ${info.edge.from}:${info.edge.line}]`);
    }
    printRows(`Imports · ${file}`, direct, limit);
    return;
  }

  const reached = traverse(graph, file, true, depth);
  const incoming = [...reached.entries()].filter(([target]) => target !== file && (cmd !== 'tests' || isTest(target)));
  if (cmd === 'tests') {
    incoming.sort(([a, fromA], [b, fromB]) => {
      const priorityA = testPriority(file, a);
      const priorityB = testPriority(file, b);
      return Number(priorityB === 0) - Number(priorityA === 0)
        || fromA.distance - fromB.distance || priorityA - priorityB || a.localeCompare(b);
    });
  }
  const label = cmd === 'tests' ? 'Import-linked tests' : 'Dependent files';
  printRows(`${label} · ${file} · up to ${depth} ${depth === 1 ? 'hop' : 'hops'}`, incoming.map(([target, info]) => `${target}:${info.edge.line}${info.distance > 1 ? ` [${info.distance} hops via ${info.edge.to}]` : ''}`), limit);
}

try { main(); }
catch (error) { console.error(error.message); process.exitCode = 1; }
