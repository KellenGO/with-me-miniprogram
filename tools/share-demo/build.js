// node tools/share-demo/build.js — rebuild the offline, sendable HTML from the mini program.
const fs = require('fs');
const path = require('path');
const parse = require('../parse-wxml');
const readWxml = require('../read-wxml');
const theme = require('../../utils/theme');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const tabs = ['home', 'calendar', 'timeline', 'album', 'schedule'];
const components = [...tabs.map(key => 'tab-' + key), 'letter-card', 'cover-photo'];
const pages = ['main', 'message', 'mine', 'pair', 'album-detail', 'status-history', 'letter'];
const modules = {}, trees = {}, styles = {}, images = {};

function stylesheet(file) {
  return read(file).replace(/@import\s+"([^"]+)";/g, (_, src) =>
    stylesheet(path.posix.join(path.posix.dirname(file), src)))
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/([\d.]+)rpx/g, '$1rem')
    .replace(/(^|[\s,}])page(?=[\s,{>])/g, '$1body')
    .replace(/(^|[\s,}>])image(?=[\s,{:.>])/g, '$1img');
}

function loadModule(file) {
  if (modules[file]) return;
  const source = read(file);
  modules[file] = source;
  for (const match of source.matchAll(/require\(['"](\.[^'"]+)['"]\)/g)) {
    loadModule(path.posix.join(path.posix.dirname(file), match[1]));
  }
}

for (const name of [...components, ...pages]) {
  const base = (components.includes(name) ? 'components/' : 'pages/') + name + '/' + name;
  if (name !== 'main') loadModule(base + '.js');
  if (name !== 'main') trees[name] = parse(readWxml(path.join(root, base + '.wxml'))).children;
  styles[name] = stylesheet(base + '.wxss');
}
for (const name of ['concept-header', 'tabbar']) trees[name] = parse(read('pages/main/' + name + '.wxml')).children;
styles.app = stylesheet('app.wxss');
function embed(dir) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const file = dir + '/' + entry.name;
    if (entry.isDirectory()) embed(file);
    else if (/\.(png|jpg|webp)$/i.test(file)) {
      const mime = file.endsWith('.jpg') ? 'jpeg' : path.extname(file).slice(1);
      images['/' + file] = 'data:image/' + mime + ';base64,' + fs.readFileSync(path.join(root, file)).toString('base64');
    }
  }
}
embed('images');
embed('docs/素材库/样图/照片');
const bundle = { images, trees, modules, styles, tabs, skins: theme.SKIN_LIST,
  colors: theme.THEME_LIST.map(({ key, name }) => ({ key, name, color: theme.getTheme(key).primary })) };
const template = read('tools/share-demo/desk.html');
const html = template.replace('</head>', () => '<!--\n' + read('images/ATTRIBUTION.md') + '\n-->\n</head>')
  .replace('/* DEMO_BUNDLE */', () => 'const bundle = ' + JSON.stringify(bundle).replace(/</g, '\\u003c') + ';')
  .replace('/* DEMO_SEED */', () => read('tools/share-demo/seed.js'))
  .replace('/* PHONE_SOURCE */', () => JSON.stringify(['renderer.js', 'phone.js'].map(file => read('tools/share-demo/' + file)).join('\n')).replace(/</g, '\\u003c'));
const destination = path.join(root, 'docs/prototypes/With-ME.html');
fs.writeFileSync(destination, html);
console.log(destination, Math.round(Buffer.byteLength(html) / 1024) + ' KiB');
