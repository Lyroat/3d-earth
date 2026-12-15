import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import config from '../vite.config.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('public pages do not expose task entry buttons or task status UI', () => {
  for (const path of ['../index.html', '../Solar_System/system/index.html']) {
    const html = read(path);
    assert.doesNotMatch(html, /tb-mission|mission-entry-status|探索任务/);
  }
});

test('public runtime has no task imports, route handlers, or lesson-only APIs', () => {
  for (const path of [
    '../app.js', '../Solar_System/system/system.js',
    '../Solar_System/sem/model.js', '../Solar_System/sem/sem.js', '../Solar_System/sem/sem-ui.js',
    '../earth/earth_function/volcanoes/volcanoes.js',
    '../earth/earth_function/interior/interior.js',
    '../earth/earth_function/plates/plates.js',
  ]) {
    assert.doesNotMatch(read(path), /learning\/|learningCenter|showLearning|tb-mission|createLessonView|observeSeason/);
  }
  assert.doesNotMatch(read('../README.md'), /#explore|#task=|探索任务|learning\//);
  assert.match(read('../.gitignore'), /^\/learning\/$/m);
});

test('build guard allows public modules and assets but rejects any bundled local task', () => {
  const guard = config.plugins.find(plugin => plugin.name === 'exclude-local-learning');
  assert.ok(guard);
  const context = { error(message) { throw new Error(message); } };
  const chunk = modules => ({ type: 'chunk', modules: Object.fromEntries(modules.map(id => [id, {}])) });
  assert.doesNotThrow(() => guard.generateBundle.call(context, {}, {
    main: chunk(['/project/app.js', '/project/Solar_System/sem/sem.js']),
    css: { type: 'asset', source: '' },
  }));
  for (const id of ['/project/learning/center.js', 'C:\\project\\learning\\earthquake\\mission.js']) {
    assert.throws(() => guard.generateBundle.call(context, {}, { task: chunk([id]) }), /local-only/);
  }
});
