const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const pages = ['index.html', ...fs.readdirSync(root).filter(file => /^project-.*\.html$/.test(file))];
const files = [...pages, 'script.js', 'styles.css', 'i18n.js'];

for (const file of files) {
  const contents = fs.readFileSync(path.join(root, file), 'utf8');
  assert.doesNotMatch(
    contents,
    /returning-visitor|returning-popup|returning_popup|returning-email|FAMILIAR SIGNAL DETECTED|WELCOME BACK/i,
    `Welcome popup code remains in ${file}`
  );
}
assert(!fs.existsSync(path.join(root, 'returning-visitor-copy.js')));
console.log('Welcome popup removal regression passed');
