import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface ReleaseCliOptions {
  version: string;
  dryRun: boolean;
  help: boolean;
}

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export function isValidSemver(value: string): boolean {
  return SEMVER_RE.test(value);
}

export function normalizeVersion(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith('v') ? trimmed.slice(1) : trimmed;
}

export function parseReleaseArgs(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
): ReleaseCliOptions {
  let rawVersion: string | undefined;
  let dryRun = false;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--version' || arg === '-v') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        throw new Error('Missing value for --version (expected e.g. --version 0.2.1).');
      }
      rawVersion = next;
      i += 1;
      continue;
    }
    if (arg.startsWith('--version=')) {
      rawVersion = arg.slice('--version='.length);
      continue;
    }
    if (!arg.startsWith('-') && rawVersion === undefined) {
      rawVersion = arg;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  if (!rawVersion && !help && env.npm_config_version) {
    rawVersion = env.npm_config_version;
  }

  if (help) {
    return { version: '', dryRun, help: true };
  }

  if (!rawVersion) {
    throw new Error('Missing release version. Usage: pnpm run release --version <x.y.z>');
  }

  const version = normalizeVersion(rawVersion);
  if (!isValidSemver(version)) {
    throw new Error(`Invalid semantic version "${rawVersion}". Expected <x.y.z>.`);
  }

  return { version, dryRun, help: false };
}

export function bumpJsonVersion(rawContent: string, nextVersion: string): string {
  const newline = rawContent.includes('\r\n') ? '\r\n' : '\n';
  const parsed = JSON.parse(rawContent) as { version?: unknown };
  if (typeof parsed.version !== 'string') {
    throw new Error('JSON file does not contain a string "version" field.');
  }
  const updated = rawContent.replace(
    /^(\s*"version"\s*:\s*)"([^"]+)"/m,
    `$1"${nextVersion}"`,
  );
  if (updated === rawContent && parsed.version !== nextVersion) {
    throw new Error('Failed to locate "version" property in JSON file.');
  }
  return updated.endsWith('\n') ? updated : `${updated}${newline}`;
}

export function bumpCargoTomlVersion(rawContent: string, nextVersion: string): string {
  const startMatch = /^\[package\]\r?$/m.exec(rawContent);
  if (!startMatch) {
    throw new Error('Could not find [package] section in Cargo.toml.');
  }
  const sectionStart = startMatch.index;
  const afterHeader = sectionStart + startMatch[0].length;
  const nextSectionMatch = /\r?\n\[/.exec(rawContent.slice(afterHeader));
  const sectionEnd = nextSectionMatch ? afterHeader + nextSectionMatch.index : rawContent.length;
  const section = rawContent.slice(sectionStart, sectionEnd);
  const updatedSection = section.replace(
    /^(version\s*=\s*)"([^"]+)"/m,
    `$1"${nextVersion}"`,
  );
  if (updatedSection === section && !section.includes(`"${nextVersion}"`)) {
    throw new Error('Could not find package version in Cargo.toml.');
  }
  return rawContent.slice(0, sectionStart) + updatedSection + rawContent.slice(sectionEnd);
}

export function bumpCargoLockVersion(
  rawContent: string,
  packageName: string,
  nextVersion: string,
): string {
  const escapedName = packageName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `(\\[\\[package\\]\\]\\r?\\nname = "${escapedName}"\\r?\\nversion = )"([^"]+)"`,
  );
  const match = pattern.exec(rawContent);
  if (!match) {
    throw new Error(`Could not find package "${packageName}" in Cargo.lock.`);
  }
  return rawContent.replace(pattern, `$1"${nextVersion}"`);
}

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function gitRefExists(cwd: string, ref: string): boolean {
  try {
    execFileSync('git', ['rev-parse', '-q', '--verify', ref], {
      cwd,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function printUsage(): void {
  console.log(
    [
      'Usage: pnpm run release --version <x.y.z> [--dry-run]',
      '',
      'Creates release/v<x.y.z> from main, bumps version files, merges back to main,',
      'and creates annotated tag v<x.y.z>. Then run: git push',
    ].join('\n'),
  );
}

export function runRelease(argv: string[], cwd: string = process.cwd()): void {
  const options = parseReleaseArgs(argv, process.env);
  if (options.help) {
    printUsage();
    return;
  }

  const { version, dryRun } = options;
  const tagName = `v${version}`;
  const branchName = `release/${tagName}`;

  const packageJsonPath = resolve(cwd, 'package.json');
  const tauriConfPath = resolve(cwd, 'src-tauri/tauri.conf.json');
  const cargoTomlPath = resolve(cwd, 'src-tauri/Cargo.toml');
  const cargoLockPath = resolve(cwd, 'src-tauri/Cargo.lock');

  const currentBranch = runGit(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (currentBranch !== 'main') {
    throw new Error(`Release must start on "main" branch (current: "${currentBranch}").`);
  }

  const dirtyStatus = runGit(cwd, ['status', '--porcelain']);
  if (dirtyStatus.length > 0) {
    throw new Error('Working tree is not clean. Commit or stash changes before releasing.');
  }

  if (gitRefExists(cwd, `refs/tags/${tagName}`)) {
    throw new Error(`Tag "${tagName}" already exists locally.`);
  }

  if (gitRefExists(cwd, `refs/heads/${branchName}`)) {
    throw new Error(`Branch "${branchName}" already exists locally.`);
  }

  const packageRaw = readFileSync(packageJsonPath, 'utf8');
  const tauriRaw = readFileSync(tauriConfPath, 'utf8');
  const cargoTomlRaw = readFileSync(cargoTomlPath, 'utf8');
  const hasCargoLock = existsSync(cargoLockPath);
  const cargoLockRaw = hasCargoLock ? readFileSync(cargoLockPath, 'utf8') : null;

  const currentPkg = JSON.parse(packageRaw) as { name?: string; version: string };
  const currentTauri = JSON.parse(tauriRaw) as { version: string };
  if (currentPkg.version === version && currentTauri.version === version) {
    throw new Error(`Project is already at version ${version}.`);
  }

  const nextPackageRaw = bumpJsonVersion(packageRaw, version);
  const nextTauriRaw = bumpJsonVersion(tauriRaw, version);
  const nextCargoTomlRaw = bumpCargoTomlVersion(cargoTomlRaw, version);
  const nextCargoLockRaw =
    cargoLockRaw !== null
      ? bumpCargoLockVersion(cargoLockRaw, currentPkg.name ?? 'markmark', version)
      : null;

  if (dryRun) {
    console.log(`[dry-run] Would create branch ${branchName} from main`);
    console.log(`[dry-run] Would bump ${currentPkg.version} -> ${version} in:`);
    console.log('  - package.json');
    console.log('  - src-tauri/tauri.conf.json');
    console.log('  - src-tauri/Cargo.toml');
    if (nextCargoLockRaw !== null) {
      console.log('  - src-tauri/Cargo.lock');
    }
    console.log(`[dry-run] Would merge ${branchName} into main and create tag ${tagName}`);
    return;
  }

  const touchedFiles = [
    'package.json',
    'src-tauri/tauri.conf.json',
    'src-tauri/Cargo.toml',
    ...(nextCargoLockRaw !== null ? ['src-tauri/Cargo.lock'] : []),
  ];

  let checkedOutBranch = false;
  let mergedMain = false;
  try {
    runGit(cwd, ['checkout', '-b', branchName]);
    checkedOutBranch = true;

    writeFileSync(packageJsonPath, nextPackageRaw, 'utf8');
    writeFileSync(tauriConfPath, nextTauriRaw, 'utf8');
    writeFileSync(cargoTomlPath, nextCargoTomlRaw, 'utf8');
    if (nextCargoLockRaw !== null) {
      writeFileSync(cargoLockPath, nextCargoLockRaw, 'utf8');
    }

    runGit(cwd, ['add', ...touchedFiles]);
    runGit(cwd, ['commit', '-m', `chore: bump version to ${version}`]);

    runGit(cwd, ['checkout', 'main']);
    runGit(cwd, ['merge', '--no-ff', branchName, '-m', `chore: release ${tagName}`]);
    mergedMain = true;

    runGit(cwd, ['branch', '-d', branchName]);
    runGit(cwd, ['tag', '-a', tagName, '-m', `Release ${tagName}`]);
  } catch (err) {
    if (checkedOutBranch && !mergedMain) {
      try {
        runGit(cwd, ['checkout', '--', ...touchedFiles]);
      } catch {
        // ignore rollback cleanup failure
      }
      try {
        runGit(cwd, ['checkout', 'main']);
      } catch {
        // ignore rollback cleanup failure
      }
      try {
        runGit(cwd, ['branch', '-D', branchName]);
      } catch {
        // ignore rollback cleanup failure
      }
    }
    throw err;
  }

  let followTags = '';
  try {
    followTags = runGit(cwd, ['config', '--bool', '--get', 'push.followTags']);
  } catch {
    followTags = 'false';
  }
  if (followTags !== 'true') {
    runGit(cwd, ['config', '--local', 'push.followTags', 'true']);
  }

  const headSha = runGit(cwd, ['rev-parse', '--short', 'HEAD']);
  console.log(`Released ${tagName} on main (${headSha}) via ${branchName}.`);
  console.log('Enabled local git config push.followTags=true.');
  console.log('Next step: git push');
}

function isMainEntry(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return import.meta.url === pathToFileURL(resolve(entry)).href;
  }
}

if (isMainEntry()) {
  try {
    runRelease(process.argv.slice(2));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Release failed: ${message}`);
    process.exit(1);
  }
}
