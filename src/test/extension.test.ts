import * as assert from 'node:assert/strict';
import * as path from 'node:path';

import { getPythonBinDir, mergeEnvironmentVariables, prependPath } from '../utils';

suite('Environment helpers', () => {
  test('prepends Python bin directory to PATH', () => {
    const env = { Path: ['existing-bin', 'other-bin'].join(path.delimiter) };

    const result = prependPath(env, 'python-bin');

    assert.equal(
      result.Path,
      ['python-bin', 'existing-bin', 'other-bin'].join(path.delimiter),
    );
    assert.equal(env.Path, ['existing-bin', 'other-bin'].join(path.delimiter));
  });

  test('keeps PATH unchanged when Python bin directory is already present', () => {
    const env = { PATH: ['python-bin', 'existing-bin'].join(path.delimiter) };

    const result = prependPath(env, 'python-bin');

    assert.equal(result.PATH, ['python-bin', 'existing-bin'].join(path.delimiter));
  });

  test('merges Python environment variables without dropping existing env', () => {
    const env = { Path: 'old-path', KEEP: 'keep' };

    const result = mergeEnvironmentVariables(env, {
      PATH: 'python-path',
      EMPTY: undefined,
      REMOVE: null,
    });

    assert.deepEqual(result, { Path: 'python-path', KEEP: 'keep' });
    assert.deepEqual(env, { Path: 'old-path', KEEP: 'keep' });
  });

  test('uses executable parent directory as Python bin directory', () => {
    const executable = path.join('workspace', '.venv', 'Scripts', 'python.exe');

    assert.equal(
      getPythonBinDir(executable),
      path.join('workspace', '.venv', 'Scripts'),
    );
  });

  test('uses versioned executable parent directory as Python bin directory', () => {
    const executable = path.join('workspace', '.venv', 'bin', 'python3.12');

    assert.equal(getPythonBinDir(executable), path.join('workspace', '.venv', 'bin'));
  });
  test('uses platform script directory for environment roots', () => {
    const environmentRoot = path.join('workspace', '.venv');
    const scriptDirectory = process.platform === 'win32' ? 'Scripts' : 'bin';

    assert.equal(
      getPythonBinDir(environmentRoot),
      path.join(environmentRoot, scriptDirectory),
    );
  });
});
