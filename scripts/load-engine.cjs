/** Compila o motor TypeScript (engine + data + rng) em memória para os scripts de teste. */
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const cache = {};
function load(name) {
  if (cache[name]) return cache[name].exports;
  const file = path.join(__dirname, '../src/app', name + '.ts');
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  cache[name] = mod;
  const req = spec => (spec.startsWith('./') ? load(spec.slice(2)) : require(spec));
  vm.runInNewContext(out, { module: mod, exports: mod.exports, require: req, Math, Map, Set, Array, Object, JSON, Date, Error, console }, { filename: name + '.js' });
  return mod.exports;
}
module.exports = () => ({ ...load('engine'), ...load('rng') });
