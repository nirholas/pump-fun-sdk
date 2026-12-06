import * as path from 'path';
import { createRequire } from 'module';

// package.json forces every glob in the tree to 14.x (the only line patched for the ignore-bypass
// advisory). glob 14 is not callable as glob(pattern, opts, cb) and has no default export, so a
// tool written for the glob 7 API breaks when its glob code path runs, not at install time. This
// loads that code the way the installed parent package does.

const ROOT = path.resolve(__dirname, '../..');
const rootRequire = createRequire(path.join(ROOT, 'package.json'));

function requireFrom(parent: string, request: string) {
  return createRequire(rootRequire.resolve(`${parent}/package.json`))(request);
}

describe('glob consumers of the jest toolchain', () => {
  it('test-exclude (used by jest --coverage through babel-plugin-istanbul) globs files', () => {
    const TestExclude = requireFrom('babel-plugin-istanbul', 'test-exclude');
    const files: string[] = new TestExclude({
      cwd: ROOT,
      include: ['src/*.ts'],
      extension: ['.ts'],
    }).globSync();
    expect(files).toContain('src/bondingCurve.ts');
  });

  it('jest-config resolves a glob through the forced glob major', () => {
    const glob = requireFrom('jest-config', 'glob');
    expect(glob.sync('src/bondingCurve.ts', { cwd: ROOT })).toEqual(['src/bondingCurve.ts']);
  });
});
