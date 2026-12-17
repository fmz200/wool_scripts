/**
 * verifyMerge.js - 验证合并脚本是否遗漏规则
 *
 * 对比拆分文件与合并文件的规则内容，用归一化 multiset 精确判断是否有遗漏。
 *
 * 用法：
 *   node tools/splitRules/verifyMerge.js              # 验证全部平台
 *   node tools/splitRules/verifyMerge.js surge         # 仅验证 Surge
 *
 * 验证维度：
 *   1. APP 名称     —— split unique vs merged unique（排除无规则的空 APP）
 *   2. 规则行数     —— 归一化后 multiset 对比（排除头部/段头/注释/hostname）
 *   3. Hostname     —— split 并集 vs merged 全局列表（去重对比）
 *
 * 说明：
 *   - 「归一化」指去掉所有空白，消除 `DOMAIN, x` 与 `DOMAIN,x` 这类格式差异
 *   - multiset 对比统计每行出现次数，避免重复行掩盖真实遗漏
 *   - splitOnlyAllow 配置项可声明「故意保留在拆分文件、不参与合并」的占位规则
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const baseDir = process.env.WOOL_MERGE_BASE_DIR
  ? path.resolve(process.env.WOOL_MERGE_BASE_DIR)
  : path.resolve(__dirname, '../..');

const PLATFORMS = {
  loon: {
    name: 'Loon',
    splitDir: ['Loon', 'plugin', 'split'],
    splitExt: '.lpx',
    mergedFile: ['Loon', 'plugin', 'blockAds.plugin'],
    hasSections: true,
  },
  quanx: {
    name: 'QuantumultX',
    splitDir: ['QuantumultX', 'rewrite', 'split'],
    splitExt: '.snippet',
    mergedFile: ['QuantumultX', 'rewrite', 'rewrite.snippet'],
    hasSections: false,
    // 纯分流重写文件导入会报错，因此拆分文件故意加入模板占位符防止报错
    splitOnlyAllow: ['this-is-an-example.com'],
    splitOnlyHostnames: ['this-is-an-example.com'],
  },
  surge: {
    name: 'Surge',
    splitDir: ['Surge', 'module', 'split'],
    splitExt: '.sgmodule',
    mergedFile: ['Surge', 'module', 'blockAds.module'],
    hasSections: true,
    // Surge 对「IP 规则排在域名规则之前且缺少 no-resolve」会告警，可能触发多余 DNS 请求
    auditNoResolve: true,
  },
  shadowrocket: {
    name: 'Shadowrocket',
    splitDir: ['Shadowrocket', 'module', 'split'],
    splitExt: '.srmodule',
    mergedFile: ['Shadowrocket', 'module', 'blockAds.srmodule'],
    hasSections: true,
  },
  stash: {
    name: 'Stash',
    splitDir: ['Stash', 'override', 'split'],
    splitExt: '.stoverride',
    mergedFile: ['Stash', 'override', 'blockAds.stoverride'],
    format: 'stash-yaml',
  },
};

// ==================== 文件遍历 ====================

function getAllFiles(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  const files = [];
  const items = fs.readdirSync(dir, { withFileTypes: true });
  for (const item of items) {
    const fullPath = path.join(dir, item.name);
    if (item.isDirectory()) files.push(...getAllFiles(fullPath, ext));
    else if (item.name.endsWith(ext)) files.push(fullPath);
  }
  return files;
}

// ==================== 归一化 ====================

function normalize(line) {
  return line.replace(/\s+/g, '');
}

// ==================== 规则行提取 ====================

/**
 * 从 split 文件提取规则行（归一化）
 */
function extractSplitRules(content, hasSections) {
  const rules = [];
  let inSection = false;
  let inMITM = false;
  let pastSep = false;

  for (const line of content.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith('#!')) continue;

    if (hasSections) {
      const m = t.match(/^\[([^\]]+)\]$/);
      if (m) {
        inSection = true;
        inMITM = (m[1].trim() === 'MITM');
        continue;
      }
      if (inSection && !inMITM && !t.startsWith('#')) {
        rules.push(normalize(t));
      }
    } else {
      if (t === '#############################################') { pastSep = true; continue; }
      if (pastSep && !t.startsWith('#') && !t.toLowerCase().startsWith('hostname =')) {
        rules.push(normalize(t));
      }
    }
  }
  return rules;
}

/**
 * 从 merged 文件提取规则行（归一化）
 */
function extractMergedRules(content) {
  const rules = [];
  let inMITM = false;

  for (const line of content.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith('#!')) continue;
    if (t.toLowerCase().startsWith('hostname =')) continue;

    const secMatch = t.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      inMITM = (secMatch[1].trim() === 'MITM');
      continue;
    }
    if (inMITM) continue;
    if (t.startsWith('#')) continue;

    rules.push(normalize(t));
  }
  return rules;
}

/**
 * 判断 split 文件是否有实际规则内容
 */
function hasRuleContent(content, hasSections) {
  return extractSplitRules(content, hasSections).length > 0;
}

// ==================== Hostname 提取 ====================

function extractHostnames(content) {
  const hosts = new Set();
  for (const line of content.split('\n')) {
    const t = line.trim();
    const m = t.match(/^hostname\s*=\s*(?:%APPEND%\s*)?(.+)$/i);
    if (m) {
      for (const h of m[1].split(',')) {
        const host = h.trim();
        if (host && !host.toLowerCase().startsWith('hostname')) hosts.add(host);
      }
    }
  }
  return hosts;
}

// ==================== Multiset 对比 ====================

function toMultiset(arr) {
  const map = {};
  for (const item of arr) map[item] = (map[item] || 0) + 1;
  return map;
}

/**
 * multiset 对比，支持 allowList 豁免
 * @param {string[]} allowList - 归一化后的子串列表，匹配的行不计入差异
 */
function diffMultiset(splitArr, mergedArr, allowList = []) {
  const sm = toMultiset(splitArr);
  const mm = toMultiset(mergedArr);
  const onlySplit = [];
  const onlyMerged = [];
  let contentDiff = 0;

  const isAllowed = (line) => allowList.some((p) => line.replace(/\\/g, '').includes(p));

  const keys = new Set([...Object.keys(sm), ...Object.keys(mm)]);
  for (const k of keys) {
    const s = sm[k] || 0;
    const m = mm[k] || 0;
    if (s !== m) {
      if (s > m && isAllowed(k)) continue;
      contentDiff += Math.abs(s - m);
      if (s > m) onlySplit.push({ line: k, diff: s - m });
      else onlyMerged.push({ line: k, diff: m - s });
    }
  }
  return { contentDiff, onlySplit, onlyMerged };
}

// ==================== Stash YAML 验证 ====================

function asArray(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function stableStringify(value) {
  if (value == null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

function extractStashPayload(doc) {
  const rules = asArray(doc && doc.rules).map((x) => normalize(String(x)));
  const http = (doc && doc.http) || {};
  const rewrites = [];
  for (const key of ['url-rewrite', 'header-rewrite', 'body-rewrite']) {
    for (const item of asArray(http[key])) {
      rewrites.push(normalize(String(item)));
    }
  }
  for (const item of asArray(http.script)) {
    rewrites.push(normalize(stableStringify(item)));
  }
  for (const item of asArray(http['force-http-engine'])) {
    rewrites.push(normalize(`force-http-engine:${item}`));
  }
  const hosts = new Set(asArray(http.mitm).map((h) => String(h).trim()).filter(Boolean));
  const providers = Object.keys((doc && doc['script-providers']) || {});
  return { rules, rewrites, hosts, providers };
}

function hasStashContent(doc) {
  if (!doc || doc.error != null) return false;
  const payload = extractStashPayload(doc);
  return payload.rules.length + payload.rewrites.length + payload.hosts.size + payload.providers.length > 0;
}

async function verifyStash(config) {
  const splitDir = path.join(baseDir, ...config.splitDir);
  const mergedFile = path.join(baseDir, ...config.mergedFile);
  console.log(`\n================ ${config.name} ================`);

  const files = getAllFiles(splitDir, config.splitExt);
  console.log(`split 文件数: ${files.length}`);

  const splitRules = [];
  const splitRewrites = [];
  const splitHostnames = new Set();
  const splitProviders = [];
  const splitNames = new Set();
  const splitNameToDoc = new Map();
  let splitEmpty = 0;
  let splitError = 0;

  for (const f of files) {
    let doc;
    try {
      doc = yaml.load(fs.readFileSync(f, 'utf-8'));
    } catch (_) {
      continue;
    }
    if (!doc || typeof doc !== 'object') continue;
    if (doc.error != null) {
      splitError++;
      continue;
    }
    const name = doc.name != null ? String(doc.name).trim() : path.basename(f, config.splitExt);
    splitNames.add(name);
    splitNameToDoc.set(name, doc);
    const payload = extractStashPayload(doc);
    splitRules.push(...payload.rules);
    splitRewrites.push(...payload.rewrites);
    for (const h of payload.hosts) splitHostnames.add(h);
    splitProviders.push(...payload.providers);
    if (!hasStashContent(doc)) splitEmpty++;
  }

  const mergedDoc = yaml.load(fs.readFileSync(mergedFile, 'utf-8'));
  const mergedPayload = extractStashPayload(mergedDoc);

  // Stash 合集是扁平 YAML，不按 APP 块标注；APP 覆盖率用「有内容的 split 是否都能在合集内容里找到」代替名称列表
  console.log(`\n[APP] split unique=${splitNames.size}, error=${splitError}, 空APP=${splitEmpty}`);
  const realMissingApps = [...splitNames].filter((n) => {
    const doc = splitNameToDoc.get(n);
    if (!hasStashContent(doc)) return false;
    const payload = extractStashPayload(doc);
    // 任一规则/重写/mitm 能在合集中找到即视为覆盖；纯 script-providers 另计
    const ruleOk = payload.rules.every((r) => mergedPayload.rules.includes(r));
    const rewriteOk = payload.rewrites.every((r) => mergedPayload.rewrites.includes(r));
    const hostOk = [...payload.hosts].every((h) => mergedPayload.hosts.has(h));
    const providerOk = payload.providers.every((p) => mergedPayload.providers.includes(p));
    return !(ruleOk && rewriteOk && hostOk && providerOk);
  });
  if (realMissingApps.length > 0) {
    console.log(`  ❌ 内容未完全进入合集的 APP (${realMissingApps.length}): ${realMissingApps.slice(0, 15).join(', ')}${realMissingApps.length > 15 ? ' ...' : ''}`);
  } else {
    console.log(`  ✅ 无遗漏 APP 内容`);
  }

  // Stash 合集对完全相同的规则/重写做了去重，验证时按 unique 集合对比
  const splitAll = [...new Set(splitRules.concat(splitRewrites))];
  const mergedAll = [...new Set(mergedPayload.rules.concat(mergedPayload.rewrites))];
  const { contentDiff, onlySplit, onlyMerged } = diffMultiset(splitAll, mergedAll);
  console.log(`\n[规则] split(unique)=${splitAll.length}, merged(unique)=${mergedAll.length}, 内容差异=${contentDiff}`);
  if (contentDiff === 0) {
    console.log(`  ✅ 规则完全一致`);
  } else {
    console.log(`  ❌ 存在 ${contentDiff} 行内容差异`);
    if (onlySplit.length > 0) {
      console.log(`  仅 split 有 (${onlySplit.length} 条):`);
      for (const x of onlySplit.slice(0, 8)) console.log(`    -(${x.diff}) ${x.line.substring(0, 80)}`);
    }
    if (onlyMerged.length > 0) {
      console.log(`  仅 merged 有 (${onlyMerged.length} 条):`);
      for (const x of onlyMerged.slice(0, 8)) console.log(`    +(${x.diff}) ${x.line.substring(0, 80)}`);
    }
  }

  const missingHosts = [...splitHostnames].filter((h) => !mergedPayload.hosts.has(h));
  const extraHosts = [...mergedPayload.hosts].filter((h) => !splitHostnames.has(h));
  console.log(`\n[Hostname] split并集=${splitHostnames.size}, merged=${mergedPayload.hosts.size}`);
  if (missingHosts.length === 0 && extraHosts.length === 0) {
    console.log(`  ✅ hostname 完全一致`);
  } else {
    if (missingHosts.length > 0) {
      console.log(`  ❌ merged 缺少 hostname (${missingHosts.length}): ${missingHosts.slice(0, 10).join(', ')}${missingHosts.length > 10 ? ' ...' : ''}`);
    }
    if (extraHosts.length > 0) {
      console.log(`  ⚠️ merged 多出 hostname (${extraHosts.length}): ${extraHosts.slice(0, 10).join(', ')}${extraHosts.length > 10 ? ' ...' : ''}`);
    }
  }

  const splitProvSet = new Set(splitProviders);
  const mergedProvSet = new Set(mergedPayload.providers);
  const missingProv = [...splitProvSet].filter((p) => !mergedProvSet.has(p));
  const extraProv = [...mergedProvSet].filter((p) => !splitProvSet.has(p));
  console.log(`\n[script-providers] split并集=${splitProvSet.size}, merged=${mergedProvSet.size}`);
  if (missingProv.length === 0 && extraProv.length === 0) {
    console.log(`  ✅ script-providers 完全一致`);
  } else {
    if (missingProv.length > 0) {
      console.log(`  ❌ merged 缺少 (${missingProv.length}): ${missingProv.slice(0, 10).join(', ')}${missingProv.length > 10 ? ' ...' : ''}`);
    }
    if (extraProv.length > 0) {
      console.log(`  ⚠️ merged 多出 (${extraProv.length}): ${extraProv.slice(0, 10).join(', ')}${extraProv.length > 10 ? ' ...' : ''}`);
    }
  }
}

// ==================== 单平台验证 ====================

async function verifyPlatform(key) {
  const config = PLATFORMS[key];
  if (!config) {
    console.error(`[ERROR] 未知平台: ${key}`);
    return;
  }

  if (config.format === 'stash-yaml') {
    await verifyStash(config);
    return;
  }

  const splitDir = path.join(baseDir, ...config.splitDir);
  const mergedFile = path.join(baseDir, ...config.mergedFile);

  console.log(`\n================ ${config.name} ================`);

  // 1. 收集 split 文件
  const files = getAllFiles(splitDir, config.splitExt);
  console.log(`split 文件数: ${files.length}`);

  // 2. 提取 split 规则 + hostname
  const splitRules = [];
  const splitHostnames = new Set();
  const splitNames = new Set();
  let splitEmpty = 0;
  const splitNameToContent = new Map();

  for (const f of files) {
    const content = fs.readFileSync(f, 'utf-8');
    const nameMatch = content.match(/^#!name=(.+)$/m);
    if (!nameMatch) continue;
    const name = nameMatch[1].trim();
    splitNames.add(name);
    splitNameToContent.set(name, content);

    splitRules.push(...extractSplitRules(content, config.hasSections));
    for (const h of extractHostnames(content)) splitHostnames.add(h);

    if (!hasRuleContent(content, config.hasSections)) splitEmpty++;
  }

  // 3. 提取 merged 规则 + hostname
  const mergedContent = fs.readFileSync(mergedFile, 'utf-8');
  const mergedRules = extractMergedRules(mergedContent);
  const mergedHostnames = extractHostnames(mergedContent);

  const mergedNames = new Set();
  for (const line of mergedContent.split('\n')) {
    // 文件可能是 CRLF，先 trim 去掉行尾 \r，否则 /^# > (.+)$/ 匹配不到
    const m = line.trim().match(/^# > (.+)$/);
    if (m) mergedNames.add(m[1]);
  }

  // 4. APP 名称验证
  const missingApps = [...splitNames].filter(n => !mergedNames.has(n));
  const realMissingApps = missingApps.filter(n => {
    const content = splitNameToContent.get(n);
    return content && hasRuleContent(content, config.hasSections);
  });
  const extraApps = [...mergedNames].filter(n => !splitNames.has(n));

  console.log(`\n[APP] split unique=${splitNames.size}, merged unique=${mergedNames.size}, 空APP=${splitEmpty}`);
  if (realMissingApps.length > 0) {
    console.log(`  \u274C 真实遗漏 APP (${realMissingApps.length}): ${realMissingApps.join(', ')}`);
  } else {
    console.log(`  \u2705 无遗漏 APP`);
  }
  if (extraApps.length > 0) {
    console.log(`  \u26A0\uFE0F merged 多出的 APP (${extraApps.length}): ${extraApps.slice(0, 10).join(', ')}${extraApps.length > 10 ? ' ...' : ''}`);
  }

  // 5. 规则行验证
  const allowList = config.splitOnlyAllow || [];
  const { contentDiff, onlySplit, onlyMerged } = diffMultiset(splitRules, mergedRules, allowList);
  console.log(`\n[\u89C4\u5219] split=${splitRules.length}, merged=${mergedRules.length}, \u5185\u5BB9\u5DEE\u5F02=${contentDiff}`);
  if (contentDiff === 0) {
    console.log(`  \u2705 \u89C4\u5219\u5B8C\u5168\u4E00\u81F4`);
  } else {
    console.log(`  \u274C \u5B58\u5728 ${contentDiff} \u884C\u5185\u5BB9\u5DEE\u5F02`);
    if (onlySplit.length > 0) {
      console.log(`  \u4EC5 split \u6709 (${onlySplit.length} \u6761):`);
      for (const x of onlySplit.slice(0, 8)) {
        console.log(`    -(${x.diff}) ${x.line.substring(0, 80)}`);
      }
    }
    if (onlyMerged.length > 0) {
      console.log(`  \u4EC5 merged \u6709 (${onlyMerged.length} \u6761):`);
      for (const x of onlyMerged.slice(0, 8)) {
        console.log(`    +(${x.diff}) ${x.line.substring(0, 80)}`);
      }
    }
  }

  // 6. Hostname 验证
  const ignoreHosts = new Set(config.splitOnlyHostnames || []);
  const missingHosts = [...splitHostnames].filter(h => !mergedHostnames.has(h) && !ignoreHosts.has(h));
  const extraHosts = [...mergedHostnames].filter(h => !splitHostnames.has(h));
  console.log(`\n[Hostname] split\u5E76\u96C6=${splitHostnames.size}, merged=${mergedHostnames.size}`);
  if (missingHosts.length === 0 && extraHosts.length === 0) {
    console.log(`  \u2705 hostname \u5B8C\u5168\u4E00\u81F4`);
  } else {
    if (missingHosts.length > 0) {
      console.log(`  \u274C merged \u7F3A\u5C11 hostname (${missingHosts.length}): ${missingHosts.slice(0, 10).join(', ')}${missingHosts.length > 10 ? ' ...' : ''}`);
    }
    if (extraHosts.length > 0) {
      console.log(`  \u26A0\uFE0F merged \u591A\u51FA hostname (${extraHosts.length}): ${extraHosts.slice(0, 10).join(', ')}${extraHosts.length > 10 ? ' ...' : ''}`);
    }
  }

  // 7. IP \u89C4\u5219 no-resolve \u5BA1\u8BA1
  if (config.auditNoResolve) {
    const { total, bad } = auditNoResolve(files, mergedFile);
    console.log(`\n[IP\u89C4\u5219] IP-CIDR/IP-CIDR6 \u5171 ${total} \u6761\uFF0C\u68C0\u67E5 no-resolve`);
    if (bad.length > 0) {
      process.exitCode = 1;
      console.log(`  \u274C \u7F3A\u5C11 no-resolve (${bad.length})\uFF0CSurge \u4F1A\u544A\u8B66"\u53EF\u80FD\u89E6\u53D1\u4E0D\u5FC5\u8981\u7684DNS\u8BF7\u6C42":`);
      for (const b of bad.slice(0, 10)) {
        console.log(`    - ${path.relative(baseDir, b.file)}:${b.lineNo} ${b.line.substring(0, 80)}`);
      }
    } else {
      console.log(`  \u2705 \u5168\u90E8\u5E26 no-resolve`);
    }
  }
}

// ==================== IP 规则 no-resolve 审计 ====================

/**
 * 审计 IP-CIDR / IP-CIDR6 规则是否带 no-resolve。
 *
 * 背景：Surge 自上而下匹配规则。IP 规则若排在域名规则之前，Surge 为了拿到目标 IP
 * 可能先做一次 DNS 解析，随后又走域名规则，从而产生"不必要的 DNS 请求"并弹出告警：
 *   "该IP规则被置于了一条域名规则之前……请考虑加上 no-resolve 参数或者将这个规则移到最后"
 * 加上 no-resolve 后改为在连接阶段按目标地址匹配，不再为此发起 DNS 解析。
 *
 * 这里同时检查 split 源文件与合并产物（合并文件是生成的，源文件才是权威来源）。
 * @returns {{total: number, bad: Array<{file: string, lineNo: number, line: string}>}}
 */
function auditNoResolve(splitFiles, mergedFile) {
  const bad = [];
  let total = 0;

  const scanFile = (filePath, content) => {
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (!t || t.startsWith('#')) continue;
      if (!/IP-CIDR6?/i.test(t)) continue;

      // 兼容两类写法：
      //   顶层规则  IP-CIDR,1.2.3.4/32,REJECT,no-resolve
      //   复合规则  AND,((IP-CIDR,1.2.3.4/32,no-resolve),(DEST-PORT,6443)),REJECT
      const subRules = [];
      if (/^IP-CIDR6?\s*,/i.test(t)) {
        subRules.push(t);
      } else {
        const re = /IP-CIDR6?\s*,[^)]*/gi;
        let m;
        while ((m = re.exec(t))) subRules.push(m[0]);
      }

      for (const sub of subRules) {
        total++;
        if (!/no-resolve/i.test(sub)) {
          bad.push({ file: filePath, lineNo: i + 1, line: t });
        }
      }
    }
  };

  for (const f of splitFiles) scanFile(f, fs.readFileSync(f, 'utf-8'));
  if (fs.existsSync(mergedFile)) scanFile(mergedFile, fs.readFileSync(mergedFile, 'utf-8'));

  return { total, bad };
}

// ==================== 入口 ====================

async function main() {
  const target = process.argv[2];
  if (target) {
    await verifyPlatform(target);
  } else {
    for (const key of Object.keys(PLATFORMS)) {
      await verifyPlatform(key);
    }
  }
  console.log(`\n\u9A8C\u8BC1\u5B8C\u6210\u3002`);
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
