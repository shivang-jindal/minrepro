import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { main, parseArgs } from '../src/cli.js';
import { BASE, run, runNode, tempDir, write } from './helpers.js';

const CLI = join(BASE, 'src', 'cli.js');

/** Run main() in-process with both output streams captured. */
async function mainCapture(args) {
  const out = [];
  const err = [];
  const origOut = process.stdout.write;
  const origErr = process.stderr.write;
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  process.stderr.write = (chunk) => { err.push(String(chunk)); return true; };
  try {
    const code = await main(args, { stdout: (s) => { out.push(s); } });
    return { code, stdout: out.join(''), stderr: err.join('') };
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
  }
}

test('cli --help exits 0 with usage', async () => {
  // the only process-level check: proves the real binary sets exit code 0
  const res = await runNode([CLI, '--help'], { cwd: BASE });
  assert.equal(res.code, 0);
  assert.ok(res.stdout.includes('Usage:'));
  assert.ok(res.stdout.includes('minrepro run --repro'));
  assert.ok(res.stdout.includes('Exit codes:'));
});

test('cli --version exits 0', async () => {
  const res = await mainCapture(['--version']);
  assert.equal(res.code, 0);
  assert.match(res.stdout, /^minrepro \d+\.\d+\.\d+/);
});

test('cli run without required args -> exit 2 with usage hint', async () => {
  const res = await mainCapture(['run']);
  assert.equal(res.code, 2);
  assert.ok(res.stderr.includes('run requires --repro and --input'));
  assert.ok(res.stderr.includes('Run `minrepro --help` for usage.'));
});

test('cli unknown command -> exit 2', async () => {
  const res = await mainCapture(['frobnicate']);
  assert.equal(res.code, 2);
  assert.ok(res.stderr.includes('unknown command: frobnicate'));
});

test('cli flag missing its value -> exit 2', async () => {
  const res = await mainCapture(['run', '--repro']);
  assert.equal(res.code, 2);
  assert.ok(res.stderr.includes('flag --repro requires a value'));
});

test('cli rejects unknown stages, non-positive budgets and missing files', async () => {
  const scratch = tempDir('minrepro-cli-');
  try {
    const inputPath = write(scratch.dir, 'input.json', '{"a":1}');
    const scriptPath = write(scratch.dir, 'repro.js', 'process.exit(0);\n');

    const badStage = await mainCapture(['run', '--repro', scriptPath, '--input', inputPath, '--stages', 'bogus']);
    assert.equal(badStage.code, 2);
    assert.ok(badStage.stderr.includes('unknown stage: bogus'));

    const badBudget = await mainCapture(['run', '--repro', scriptPath, '--input', inputPath, '--max-probes', '0']);
    assert.equal(badBudget.code, 2);
    assert.ok(badBudget.stderr.includes('--max-probes must be a positive integer'));

    const missingInput = await mainCapture(['run', '--repro', scriptPath, '--input', join(scratch.dir, 'nope.json')]);
    assert.equal(missingInput.code, 2);
    assert.ok(missingInput.stderr.includes('input file not found'));
  } finally {
    scratch.cleanup();
  }
});

test('parseArgs parses values, flags, positionals and -n shorthands', () => {
  const { flags, positional } = parseArgs([
    'run', '--repro', 'a.js', '--input', 'b.json', '--quiet', '-n5', '--stages', 'input,code', '--keep-temp',
  ]);
  assert.deepEqual(positional, ['run']);
  assert.equal(flags.repro, 'a.js');
  assert.equal(flags.input, 'b.json');
  assert.equal(flags.quiet, true);
  assert.equal(flags.runs, '5');
  assert.equal(flags.stages, 'input,code');
  assert.equal(flags['keep-temp'], true);

  assert.equal(parseArgs(['-n', '7']).flags.runs, '7');
  assert.equal(parseArgs(['--help']).flags.help, true);
  assert.equal(parseArgs(['-h']).flags.help, true);
  assert.equal(parseArgs(['--version']).flags.version, true);
  assert.throws(() => parseArgs(['--repro']), /requires a value/);
});

test('parseArgs supports --flag=value, rejects unknown flags and values on booleans', () => {
  const eq = parseArgs(['run', '--stages=input,code', '--out=repro', '--title=My title']);
  assert.deepEqual(eq.positional, ['run']);
  assert.equal(eq.flags.stages, 'input,code');
  assert.equal(eq.flags.out, 'repro');
  assert.equal(eq.flags.title, 'My title');

  assert.throws(() => parseArgs(['--bogus']), /unknown flag --bogus/);
  assert.throws(() => parseArgs(['run', '--bogus=1']), /unknown flag --bogus/);
  assert.throws(() => parseArgs(['--quiet=1']), /flag --quiet does not take a value/);

  // `--` ends flag parsing, so a positional may start with dashes
  const sep = parseArgs(['verify', '--', '--not-a-flag']);
  assert.deepEqual(sep.positional, ['verify', '--not-a-flag']);
  assert.equal(sep.flags['not-a-flag'], undefined);
});

test('cli rejects fractional counts for --calibration / --verify', async () => {
  const scratch = tempDir('minrepro-cli-');
  try {
    const inputPath = write(scratch.dir, 'input.json', '{"a":1}');
    const scriptPath = write(scratch.dir, 'repro.js', 'process.exit(0);\n');

    const badCalibration = await mainCapture(['run', '--repro', scriptPath, '--input', inputPath, '--calibration', '2.5']);
    assert.equal(badCalibration.code, 2);
    assert.ok(badCalibration.stderr.includes('--calibration must be a positive integer'));

    const badVerify = await mainCapture(['run', '--repro', scriptPath, '--input', inputPath, '--verify=1.5']);
    assert.equal(badVerify.code, 2);
    assert.ok(badVerify.stderr.includes('--verify must be a positive integer'));
  } finally {
    scratch.cleanup();
  }
});

test('main() honors an injected stdout sink for --help', async () => {
  let captured = '';
  const code = await main(['--help'], { stdout: (s) => { captured += s; } });
  assert.equal(code, 0);
  assert.ok(captured.includes('Usage:'));
  const version = await main(['--version'], { stdout: (s) => { captured += s; } });
  assert.equal(version, 0);
});

test('main() returns 2 for a bare run with no flags', async () => {
  const res = await mainCapture(['run']);
  assert.equal(res.code, 2);
  assert.equal(await main([]), 0); // no command -> help, exit 0
});

test('cli run e2e: pipeline wiring -> exit 0, artifacts written', async () => {
  const scratch = tempDir('minrepro-cli-');
  try {
    const inputPath = write(scratch.dir, 'input.json', JSON.stringify({ junk: true, payload: 'CLI_MARK' }, null, 2));
    const scriptPath = write(scratch.dir, 'repro.js', `const d = JSON.parse(require('node:fs').readFileSync(process.argv[2], 'utf8'));
if (d.payload === 'CLI_MARK') throw new Error('CLI_MARK exploded');
`);
    const outDir = join(scratch.dir, 'repro-out');
    const res = await mainCapture([
      'run', '--repro', scriptPath, '--input', inputPath,
      '--stages', 'input', '--calibration', '1', '--verify', '1',
      '--out', outDir, '--quiet',
    ]);
    assert.equal(res.code, 0, `cli run failed: ${res.stdout}${res.stderr}`);
    assert.ok(res.stdout.includes('final verify 1/1'));
    assert.ok(res.stdout.includes('Artifacts:'));
    assert.ok(existsSync(join(outDir, 'report.md')));
    const meta = JSON.parse(readFileSync(join(outDir, 'repro.json'), 'utf8'));
    assert.equal(meta.exitCode, 0);
    assert.equal(meta.stages.input.strategy, 'json-shrink');
  } finally {
    scratch.cleanup();
  }
});

test('cli run e2e: non-reproducing script -> exit 3 with report.md', async () => {
  const scratch = tempDir('minrepro-cli-');
  try {
    const inputPath = write(scratch.dir, 'input.json', '{"a":1}');
    const scriptPath = write(scratch.dir, 'repro.js', 'process.exit(0);\n');
    const outDir = join(scratch.dir, 'repro-out');
    const res = await mainCapture([
      'run', '--repro', scriptPath, '--input', inputPath,
      '--calibration', '1', '--verify', '1', '--out', outDir, '--quiet',
    ]);
    assert.equal(res.code, 3);
    assert.ok(res.stdout.includes('Artifacts written to'));
    assert.ok(existsSync(join(outDir, 'report.md')));
  } finally {
    scratch.cleanup();
  }
});

test('cli verify on a non-artifact directory -> exit 2', async () => {
  const scratch = tempDir('minrepro-cli-');
  try {
    const res = await mainCapture(['verify', scratch.dir]);
    assert.equal(res.code, 2);
    assert.ok(res.stderr.includes('no repro.json'));

    const missing = await mainCapture(['verify', join(scratch.dir, 'does-not-exist')]);
    assert.equal(missing.code, 2);
    assert.ok(missing.stderr.includes('no repro.json'));
  } finally {
    scratch.cleanup();
  }
});

test('cli bisect requires --repo and --range', async () => {
  const res = await mainCapture(['bisect']);
  assert.equal(res.code, 2);
  assert.ok(res.stderr.includes('bisect requires --repo and --range'));
});

test('cli bisect --oracle leaves the run artifact intact and writes a sibling', async () => {
  const scratch = tempDir('minrepro-cli-bisect-');
  try {
    // tiny git repo: 3 commits (content only needs to exist; the oracle
    // script decides failure from the input, so both endpoints "reproduce")
    const repo = join(scratch.dir, 'repo');
    const git = async (...args) => {
      const res = await run('git', ['-C', repo, ...args]);
      assert.equal(res.code, 0, `git ${args.join(' ')}: ${res.stderr}`);
    };
    mkdirSync(repo, { recursive: true });
    await run('git', ['init', '-q', repo]);
    await git('config', 'user.email', 'minrepro-test@example.com');
    await git('config', 'user.name', 'minrepro test');
    await git('config', 'commit.gpgsign', 'false');
    for (let i = 0; i < 3; i++) {
      write(repo, 'file.txt', `revision ${i}\n`);
      await git('add', '-A');
      await git('commit', '-q', '-m', `rev ${i}`);
    }

    // hand-written run artifact (the shape `minrepro run` writes)
    const oracleDir = join(scratch.dir, 'repro');
    write(oracleDir, 'repro.js', `const d = require('node:fs').readFileSync(process.argv[2], 'utf8');
if (d.includes('BUG')) { console.error('SHELLMARK boom'); process.exit(1); }
`);
    write(oracleDir, 'input.min.json', '{"x":"BUG"}');
    const meta = {
      tool: 'minrepro', version: '0.1.0', exitCode: 0, title: 'orig-run',
      calibration: { total: 2, matched: 2, flaky: false, mode: 'deterministic', confidence: 1 },
      signature: { kind: 'exit-code', normalized: 'exit:1\nSHELLMARK boom', raw: 'SHELLMARK boom' },
      stages: {}, extraEnv: { NEEDED: '1' }, finalVerify: { total: 2, matched: 2 },
      bisect: null,
      files: { script: 'repro.js', input: 'input.min.json', runSh: 'run.sh', runCmd: 'run.cmd' },
    };
    write(oracleDir, 'repro.json', JSON.stringify(meta, null, 2) + '\n');
    write(oracleDir, 'report.md', '# Reproduction: orig-run\nORIGINAL REPORT MARKER\n');
    const metaBefore = readFileSync(join(oracleDir, 'repro.json'), 'utf8');
    const reportBefore = readFileSync(join(oracleDir, 'report.md'), 'utf8');

    const res = await mainCapture(['bisect', '--repo', repo, '--range', 'HEAD', '--oracle', oracleDir]);
    assert.equal(res.code, 1, `inconclusive bisect -> exit 1; stdout=${res.stdout} stderr=${res.stderr}`);
    assert.ok(res.stdout.includes('minrepro bisect:'), res.stdout);
    assert.ok(!res.stdout.includes('undefined'), `no undefined in output: ${res.stdout}`);

    // the consumed artifact is byte-identical afterwards
    assert.equal(readFileSync(join(oracleDir, 'repro.json'), 'utf8'), metaBefore);
    assert.equal(readFileSync(join(oracleDir, 'report.md'), 'utf8'), reportBefore);

    // artifacts landed in the sibling dir, self-contained and verifiable
    const outDir = `${oracleDir}-bisect`;
    assert.ok(existsSync(join(outDir, 'report.md')), 'sibling report.md written');
    assert.ok(existsSync(join(outDir, 'repro.js')), 'minimized script carried over');
    assert.ok(existsSync(join(outDir, 'input.min.json')), 'minimized input carried over');
    const outMeta = JSON.parse(readFileSync(join(outDir, 'repro.json'), 'utf8'));
    assert.equal(outMeta.bisect.status, 'inconclusive');
    assert.deepEqual(outMeta.signature, meta.signature, 'signature carried, not nulled');
    assert.deepEqual(outMeta.extraEnv, { NEEDED: '1' }, 'extraEnv carried, not dropped');
  } finally {
    scratch.cleanup();
  }
});
