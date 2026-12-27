/**
 * mergeStash.js - 将 Stash/override/split 拆分覆写聚合为 blockAds.stoverride
 *
 * 功能说明：
 * 1. 递归读取 Stash/override/split 下的所有 .stoverride 文件
 * 2. 跳过转换失败（含 error 字段）的拆分文件
 * 3. 按分类（part!!、part1..part5、partA..partZ）与显示名排序后聚合：
 *    - rules
 *    - http.force-http-engine / mitm / url-rewrite / header-rewrite / body-rewrite / script
 *    - script-providers（同名 key 保留首次出现，冲突告警）
 * 4. 文件头沿用当前 blockAds.stoverride 的元数据，仅刷新 date（不存在时用内置模板）
 * 5. 输出 Stash/override/blockAds.stoverride，并同步 rule_details.stash_url / stash_import_url
 *
 * 用法：node tools/splitRules/mergeStash.js
 */

const fs = require('fs').promises;
const path = require('path');
const yaml = require('js-yaml');
const { syncDb } = require('./syncDb.js');
const { assertValidHosts } = require('./hostUtils.js');

const baseDir = process.env.WOOL_MERGE_BASE_DIR
  ? path.resolve(process.env.WOOL_MERGE_BASE_DIR)
  : path.resolve(__dirname, '../..');

const CONFIG = {
  inputDir: path.join(baseDir, 'Stash', 'override', 'split'),
  outputFile: path.join(baseDir, 'Stash', 'override', 'blockAds.stoverride'),
  dbPath: path.join(baseDir, 'db', 'inaisi.db'),
  repoRawBase: 'https://github.com/fmz200/wool_scripts/raw/main/Stash/override/split',
  splitRelPath: 'Stash/override/split',
  rawCol: 'stash_url',
  importCol: 'stash_import_url',
  categoryOrder: ['!!', '1', '2', '3', '5'].concat(
    Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))
  ),
  httpListOrder: [
    'force-http-engine',
    'mitm',
    'url-rewrite',
    'header-rewrite',
    'body-rewrite',
    'script'
  ],
  headerTemplate: {
    name: '广告拦截&净化合集',
    desc: '(支持约730款APP/小程序)针对部分APP和小程序广告进行拦截，某些APP要清除缓存或者重新安装拦截广告才会生效！规则明细可以查看本插件的注释',
    author: '奶思[https://github.com/fmz200]',
    icon: 'https://raw.githubusercontent.com/fmz200/wool_scripts/main/icons/apps/AdblockPlus.png',
    category: '奶思的模块',
    homepage: 'https://github.com/fmz200/wool_scripts',
    'raw-url': 'https://github.com/fmz200/wool_scripts/raw/main/Stash/override/blockAds.stoverride',
    'tg-channel': 'https://t.me/inaisi',
    tag: '去广告, fmz200, 奶思',
    system: 'ios',
    remark:
      '下方的所有规则都标注了对应的hostname，可能存在错误或者遗漏，欢迎反馈。对于无法/可选MITM的hostname都特别做了“如开启可自行添加主机名”提示，如果提示后面没有标注主机名则包含所有主机名，否则只包含提示语后面的主机名。'
  }
};

async function getFilesInDir(dir) {
  let files = [];
  const items = await fs.readdir(dir, { withFileTypes: true });
  for (const item of items) {
    const fullPath = path.join(dir, item.name);
    if (item.isDirectory()) {
      files = files.concat(await getFilesInDir(fullPath));
    } else if (item.name.endsWith('.stoverride')) {
      files.push(fullPath);
    }
  }
  return files;
}

function formatDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

function categoryFromRelPath(relPath) {
  const dir = path.dirname(relPath);
  return dir.replace(/^part/, '') || '!!';
}

function compareApps(a, b) {
  const byName = a.displayName.localeCompare(b.displayName, 'zh-CN');
  if (byName !== 0) return byName;
  return a.ruleName.localeCompare(b.ruleName, 'zh-CN');
}

/**
 * 读取现有合集元数据；失败则用模板
 */
async function loadHeaderMeta() {
  try {
    const existing = await fs.readFile(CONFIG.outputFile, 'utf-8');
    const doc = yaml.load(existing);
    if (doc && typeof doc === 'object' && doc.name) {
      const meta = {};
      for (const key of Object.keys(CONFIG.headerTemplate)) {
        if (doc[key] != null) meta[key] = doc[key];
        else meta[key] = CONFIG.headerTemplate[key];
      }
      meta['raw-url'] = CONFIG.headerTemplate['raw-url'];
      meta.date = formatDate();
      return meta;
    }
  } catch (_) {
    // ignore
  }
  return { ...CONFIG.headerTemplate, date: formatDate() };
}

function asArray(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function pushUnique(list, seen, item, serialize = (x) => String(x)) {
  const key = serialize(item);
  if (seen.has(key)) return false;
  seen.add(key);
  list.push(item);
  return true;
}

/** 稳定序列化，避免 script 对象键顺序导致误判重复/遗漏 */
function stableStringify(value) {
  if (value == null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

/**
 * 按 Script-Hub / 现有合集风格写出 YAML
 */
function dumpStoverride(doc) {
  const lines = [];

  const metaKeys = [
    'name',
    'desc',
    'author',
    'icon',
    'category',
    'homepage',
    'raw-url',
    'tg-channel',
    'tag',
    'system',
    'date',
    'remark'
  ];
  for (const key of metaKeys) {
    if (doc[key] == null || doc[key] === '') continue;
    lines.push(`${key}: |-`);
    for (const row of String(doc[key]).split('\n')) {
      lines.push(`  ${row}`);
    }
  }

  if (Array.isArray(doc.rules) && doc.rules.length) {
    lines.push('');
    lines.push('rules:');
    for (const rule of doc.rules) {
      lines.push(`  - ${rule}`);
    }
  }

  const http = doc.http || {};
  const httpKeys = CONFIG.httpListOrder.filter((k) => asArray(http[k]).length > 0);
  if (httpKeys.length) {
    lines.push('');
    lines.push('http:');
    lines.push('');
    for (const key of httpKeys) {
      lines.push(`  ${key}:`);
      const items = asArray(http[key]);
      if (key === 'script') {
        for (const item of items) {
          lines.push(...dumpScriptItem(item, 4));
          lines.push('');
        }
      } else if (key === 'mitm' || key === 'force-http-engine') {
        for (const item of items) {
          lines.push(`    - ${JSON.stringify(String(item))}`);
        }
        lines.push('');
      } else {
        // url-rewrite / header-rewrite / body-rewrite
        for (const item of items) {
          const text = String(item);
          if (text.includes('\n') || text.length > 80 || /[:#{}[\],&*?|>!%@`]/.test(text)) {
            lines.push('    - >-');
            for (const row of text.split('\n')) {
              lines.push(`      ${row}`);
            }
          } else {
            lines.push(`    - ${text}`);
          }
        }
        lines.push('');
      }
    }
  }

  const providers = doc['script-providers'];
  if (providers && Object.keys(providers).length) {
    lines.push('script-providers:');
    for (const [name, provider] of Object.entries(providers)) {
      lines.push(`  ${JSON.stringify(String(name))}:`);
      if (provider && typeof provider === 'object') {
        if (provider.url != null) lines.push(`    url: ${provider.url}`);
        if (provider.interval != null) lines.push(`    interval: ${provider.interval}`);
        for (const [k, v] of Object.entries(provider)) {
          if (k === 'url' || k === 'interval') continue;
          lines.push(`    ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
        }
      }
    }
    lines.push('');
  }

  // 去掉连续多余空行，末尾保留一个换行
  const cleaned = [];
  for (const line of lines) {
    if (line === '' && cleaned.length && cleaned[cleaned.length - 1] === '') continue;
    cleaned.push(line);
  }
  while (cleaned.length && cleaned[cleaned.length - 1] === '') cleaned.pop();
  return cleaned.join('\n') + '\n';
}

function dumpScriptItem(item, indent) {
  const pad = ' '.repeat(indent);
  const out = [`${pad}- match: ${item.match}`];
  const order = ['name', 'type', 'require-body', 'timeout', 'max-size', 'binary-mode', 'argument'];
  const seen = new Set(['match']);
  for (const key of order) {
    if (item[key] == null) continue;
    seen.add(key);
    out.push(...dumpScriptField(key, item[key], indent + 2));
  }
  for (const [key, value] of Object.entries(item)) {
    if (seen.has(key) || value == null) continue;
    out.push(...dumpScriptField(key, value, indent + 2));
  }
  return out;
}

function dumpScriptField(key, value, indent) {
  const pad = ' '.repeat(indent);
  if (typeof value === 'boolean' || typeof value === 'number') {
    return [`${pad}${key}: ${value}`];
  }
  const text = String(value);
  if (key === 'argument' || text.includes('\n')) {
    const rows = [`${pad}${key}: |-`];
    for (const row of text.split('\n')) rows.push(`${pad}  ${row}`);
    return rows;
  }
  if (key === 'name' || /[:#{}[\],&*?|>!%@`]/.test(text) || text.includes(' ')) {
    return [`${pad}${key}: ${JSON.stringify(text)}`];
  }
  return [`${pad}${key}: ${text}`];
}

async function main() {
  console.log('[INFO] 开始聚合 Stash/override/split -> Stash/override/blockAds.stoverride');

  const files = await getFilesInDir(CONFIG.inputDir);
  if (files.length === 0) {
    console.log('[WARN] 输入文件夹中没有找到任何文件。');
    return;
  }
  console.log(`[INFO] 共找到 ${files.length} 个拆分文件`);

  const apps = [];
  let skippedError = 0;
  let skippedInvalid = 0;

  for (const filePath of files) {
    const content = await fs.readFile(filePath, 'utf-8');
    const relativePath = path.relative(CONFIG.inputDir, filePath);
    let doc;
    try {
      doc = yaml.load(content);
    } catch (err) {
      skippedInvalid++;
      console.warn(`[WARN] YAML 解析失败，跳过: ${relativePath} (${err.message})`);
      continue;
    }
    if (!doc || typeof doc !== 'object') {
      skippedInvalid++;
      continue;
    }
    if (doc.error != null) {
      skippedError++;
      continue;
    }

    assertValidHosts(asArray(doc.http && doc.http.mitm), relativePath);
    const ruleName = path.basename(filePath, '.stoverride');
    const displayName = doc.name != null ? String(doc.name).trim() : ruleName;
    apps.push({
      ruleName,
      displayName,
      category: categoryFromRelPath(relativePath),
      doc
    });
  }

  // 分类顺序：固定优先，其余追加
  const usedCategories = new Set(apps.map((a) => a.category));
  const orderedCategories = CONFIG.categoryOrder.filter((c) => usedCategories.has(c));
  const extraCategories = [...usedCategories].filter((c) => !CONFIG.categoryOrder.includes(c)).sort();
  orderedCategories.push(...extraCategories);

  const byCategory = new Map();
  for (const app of apps) {
    if (!byCategory.has(app.category)) byCategory.set(app.category, []);
    byCategory.get(app.category).push(app);
  }
  for (const list of byCategory.values()) list.sort(compareApps);

  const rules = [];
  const rulesSeen = new Set();
  const http = {
    'force-http-engine': [],
    mitm: [],
    'url-rewrite': [],
    'header-rewrite': [],
    'body-rewrite': [],
    script: []
  };
  const httpSeen = {
    'force-http-engine': new Set(),
    mitm: new Set(),
    'url-rewrite': new Set(),
    'header-rewrite': new Set(),
    'body-rewrite': new Set(),
    script: new Set()
  };
  const providers = {};
  const providerConflicts = [];

  for (const category of orderedCategories) {
    const list = byCategory.get(category) || [];
    for (const app of list) {
      for (const rule of asArray(app.doc.rules)) {
        pushUnique(rules, rulesSeen, rule, (x) => String(x).replace(/\s+/g, ''));
      }

      const appHttp = app.doc.http || {};
      for (const key of CONFIG.httpListOrder) {
        for (const item of asArray(appHttp[key])) {
          const serialize =
            key === 'script'
              ? (x) => stableStringify(x)
              : (x) => String(x).replace(/\s+/g, '');
          pushUnique(http[key], httpSeen[key], item, serialize);
        }
      }

      const appProviders = app.doc['script-providers'] || {};
      for (const [name, provider] of Object.entries(appProviders)) {
        if (providers[name]) {
          const prev = JSON.stringify(providers[name]);
          const next = JSON.stringify(provider);
          if (prev !== next) providerConflicts.push(name);
          continue;
        }
        providers[name] = provider;
      }
    }
  }

  if (providerConflicts.length) {
    console.warn(
      `[WARN] script-providers 同名冲突 ${providerConflicts.length} 个（保留首次）: ${providerConflicts.slice(0, 10).join(', ')}${providerConflicts.length > 10 ? ' ...' : ''}`
    );
  }

  const header = await loadHeaderMeta();
  const outputDoc = {
    ...header,
    rules,
    http: Object.fromEntries(
      CONFIG.httpListOrder.filter((k) => http[k].length).map((k) => [k, http[k]])
    ),
    'script-providers': providers
  };

  const text = dumpStoverride(outputDoc);
  await fs.mkdir(path.dirname(CONFIG.outputFile), { recursive: true });
  await fs.writeFile(CONFIG.outputFile, text, 'utf-8');

  console.log(`[INFO] 有效拆分 ${apps.length}，跳过 error=${skippedError} invalid=${skippedInvalid}`);
  console.log(`[INFO] rules=${rules.length}`);
  for (const key of CONFIG.httpListOrder) {
    console.log(`  http.${key}=${http[key].length}`);
  }
  console.log(`[INFO] script-providers=${Object.keys(providers).length}`);
  console.log(`[INFO] 输出文件: ${CONFIG.outputFile}（${text.split('\n').length} 行）`);
  console.log('[SUCCESS] 聚合完成！');

  await syncDb({
    inputDir: CONFIG.inputDir,
    outputExt: '.stoverride',
    dbPath: CONFIG.dbPath,
    rawCol: CONFIG.rawCol,
    importCol: CONFIG.importCol,
    repoRawBase: CONFIG.repoRawBase,
    splitRelPath: CONFIG.splitRelPath,
    // Stash 磁盘目录是 part!!，不要写成 part#
    buildRawUrl: ({ repoRawBase, relPath, ruleName, outputExt }) =>
      `${repoRawBase}/${path.dirname(relPath)}/${ruleName}${outputExt}`,
    buildImportUrl: (rawUrl) => `stash://install-override?url=${encodeURIComponent(rawUrl)}`,
    extractName: (content) => {
      try {
        const doc = yaml.load(content);
        if (doc && doc.name != null) return String(doc.name).trim();
      } catch (_) {
        // fall through
      }
      return '';
    }
  });
}

main().catch((err) => {
  console.error('[FATAL] 脚本执行出错:', err);
  process.exit(1);
});
