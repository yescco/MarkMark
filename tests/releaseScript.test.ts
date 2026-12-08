import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  bumpCargoLockVersion,
  bumpCargoTomlVersion,
  bumpJsonVersion,
  parseReleaseArgs,
  runRelease,
} from '../scripts/release';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

describe('scripts/release', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('parses --version, --version=, positional, --dry-run, and npm_config_version', () => {
    expect(parseReleaseArgs(['--version', '0.2.1'], {})).toEqual({
      version: '0.2.1',
      dryRun: false,
      help: false,
    });
    expect(parseReleaseArgs(['--version=v0.3.0-beta.1', '--dry-run'], {})).toEqual({
      version: '0.3.0-beta.1',
      dryRun: true,
      help: false,
    });
    expect(parseReleaseArgs(['0.2.2'], {})).toEqual({
      version: '0.2.2',
      dryRun: false,
      help: false,
    });
    expect(parseReleaseArgs([], { npm_config_version: '0.2.3' })).toEqual({
      version: '0.2.3',
      dryRun: false,
      help: false,
    });
    expect(() => parseReleaseArgs(['--version', 'bad-ver'], {})).toThrow(/Invalid semantic version/);
    expect(() => parseReleaseArgs([], {})).toThrow(/Missing release version/);
  });

  it('bumps JSON, Cargo.toml, and Cargo.lock versions without altering dependencies', () => {
    const pkg = '{\n  "name": "markmark",\n  "version": "0.2.0"\n}\n';
    expect(bumpJsonVersion(pkg, '0.2.1')).toBe('{\n  "name": "markmark",\n  "version": "0.2.1"\n}\n');

    const cargoToml = [
      '[package]',
      'name = "markmark"',
      'version = "0.2.0"',
      '',
      '[dependencies]',
      'serde = { version = "1.0", features = ["derive"] }',
      '',
    ].join('\n');
    const updatedToml = bumpCargoTomlVersion(cargoToml, '0.2.1');
    expect(updatedToml).toContain('version = "0.2.1"');
    expect(updatedToml).toContain('serde = { version = "1.0"');

    const cargoLock = [
      '[[package]]',
      'name = "anyhow"',
      'version = "1.0.95"',
      '',
      '[[package]]',
      'name = "markmark"',
      'version = "0.2.0"',
      'dependencies = []',
      '',
    ].join('\n');
    const updatedLock = bumpCargoLockVersion(cargoLock, 'markmark', '0.2.1');
    expect(updatedLock).toContain('name = "anyhow"\nversion = "1.0.95"');
    expect(updatedLock).toContain('name = "markmark"\nversion = "0.2.1"');
  });

  it('creates release branch, bumps versions, merges back to main, and tags release', () => {
    const repoDir = mkdtempSync(join(tmpdir(), 'markmark-release-'));
    tempDirs.push(repoDir);

    git(repoDir, ['init', '-b', 'main']);
    git(repoDir, ['config', 'user.name', 'MarkMark Test']);
    git(repoDir, ['config', 'user.email', 'test@example.com']);

    mkdirSync(join(repoDir, 'src-tauri'), { recursive: true });
    writeFileSync(
      join(repoDir, 'package.json'),
      '{\n  "name": "markmark",\n  "version": "0.2.0"\n}\n',
      'utf8',
    );
    writeFileSync(
      join(repoDir, 'src-tauri', 'tauri.conf.json'),
      '{\n  "productName": "MarkMark",\n  "version": "0.2.0"\n}\n',
      'utf8',
    );
    writeFileSync(
      join(repoDir, 'src-tauri', 'Cargo.toml'),
      '[package]\nname = "markmark"\nversion = "0.2.0"\n',
      'utf8',
    );
    writeFileSync(
      join(repoDir, 'src-tauri', 'Cargo.lock'),
      '[[package]]\nname = "markmark"\nversion = "0.2.0"\n',
      'utf8',
    );

    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'chore: initial commit']);

    runRelease(['--version', '0.2.1'], repoDir);

    expect(git(repoDir, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
    expect(git(repoDir, ['status', '--porcelain'])).toBe('');
    expect(git(repoDir, ['branch', '--list', 'release/v0.2.1'])).toBe('');
    expect(git(repoDir, ['tag', '--list', 'v0.2.1'])).toBe('v0.2.1');
    expect(git(repoDir, ['rev-list', '-n', '1', 'v0.2.1'])).toBe(
      git(repoDir, ['rev-parse', 'HEAD']),
    );
    expect(git(repoDir, ['log', '-n', '1', '--pretty=%s'])).toBe('chore: release v0.2.1');
    expect(git(repoDir, ['log', '-n', '1', '--pretty=%P']).split(' ')).toHaveLength(2);
    expect(git(repoDir, ['config', '--bool', '--get', 'push.followTags'])).toBe('true');

    expect(JSON.parse(readFileSync(join(repoDir, 'package.json'), 'utf8')).version).toBe('0.2.1');
    expect(
      JSON.parse(readFileSync(join(repoDir, 'src-tauri', 'tauri.conf.json'), 'utf8')).version,
    ).toBe('0.2.1');
    expect(readFileSync(join(repoDir, 'src-tauri', 'Cargo.toml'), 'utf8')).toContain(
      'version = "0.2.1"',
    );
    expect(readFileSync(join(repoDir, 'src-tauri', 'Cargo.lock'), 'utf8')).toContain(
      'version = "0.2.1"',
    );

    expect(() => runRelease(['--version', '0.2.1'], repoDir)).toThrow(/already exists/);
  }, 20_000);
});
