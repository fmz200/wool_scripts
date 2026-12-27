/**
 * hostUtils.js - 拆分文件 MITM 主机名校验
 *
 * 合法主机名不会包含空白、'=' 或 "hostname" 字样；出现这些说明拆分文件里
 * 多段 hostname 被粘连（如 `a.comhostname = b.com`），合并后会导致 Loon 报
 * `Invalid hostname pattern`，或在 Surge/Shadowrocket/Stash 中静默丢失主机名。
 */

const INVALID_HOST = /[\s=]|hostname/i;

/**
 * 校验主机名列表，存在非法项时抛错中断合并
 * @param {string[]} hosts - 主机名列表
 * @param {string} source - 来源拆分文件（用于报错定位）
 */
function assertValidHosts(hosts, source) {
  const invalid = hosts.filter((host) => INVALID_HOST.test(String(host)));
  if (invalid.length) {
    throw new Error(`拆分文件 MITM 主机名非法: ${source} -> ${invalid.map((h) => JSON.stringify(h)).join(', ')}`);
  }
}

module.exports = { assertValidHosts };
