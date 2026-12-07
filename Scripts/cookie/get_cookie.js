/**
 * @author fmz200
 * @function 获取应用的cookie或token通用脚本
 * @date 2026-04-17 14:00:00
 */

////////////////////////////////
const $ = new API("获取Cookie或Token通用脚本");
const req_url = $request.url;
const req_headers = $request.headers;
const req_body = $request.body;
let rsp_body = "{}";
// 检查 $response 是否已定义
if (typeof $response !== 'undefined' && $response !== null) {
  // 如果 $response 已定义且不为 null，则使用 $response.body
  rsp_body = $response.body;
}

// 遍历头部对象并打印每个字段和值
console.log("遍历头部对象并打印每个字段和值开始❇️");
for (const headerField in req_headers) {
  console.log(`${headerField}: ${req_headers[headerField]}`);
}
console.log("遍历头部对象并打印每个字段和值结束🍓");

function pickCheryAccessToken(url, headers) {
  const plain = url.match(/access_token=([^&]*)/);
  if (plain && plain[1]) return decodeURIComponent(plain[1]);
  const authorization = (headers && (headers["authorization"] || headers["Authorization"])) || "";
  const bearer = authorization.replace(/^Bearer\s+/i, "");
  if (bearer && !bearer.includes(".")) return bearer;
  const enc = url.match(/[?&]encryptParam=([^&]*)/);
  if (!enc) return "";
  try {
    const query = decryptCheryParam(decodeURIComponent(enc[1]));
    const match = query.match(/access_token=([^&]*)/);
    return match ? match[1] : "";
  } catch (e) {
    console.log("奇瑞 encryptParam 解密失败", e);
    return "";
  }
}

const CHERY_AES_SBOX = [99,124,119,123,242,107,111,197,48,1,103,43,254,215,171,118,202,130,201,125,250,89,71,240,173,212,162,175,156,164,114,192,183,253,147,38,54,63,247,204,52,165,229,241,113,216,49,21,4,199,35,195,24,150,5,154,7,18,128,226,235,39,178,117,9,131,44,26,27,110,90,160,82,59,214,179,41,227,47,132,83,209,0,237,32,252,177,91,106,203,190,57,74,76,88,207,208,239,170,251,67,77,51,133,69,249,2,127,80,60,159,168,81,163,64,143,146,157,56,245,188,182,218,33,16,255,243,210,205,12,19,236,95,151,68,23,196,167,126,61,100,93,25,115,96,129,79,220,34,42,144,136,70,238,184,20,222,94,11,219,224,50,58,10,73,6,36,92,194,211,172,98,145,149,228,121,231,200,55,109,141,213,78,169,108,86,244,234,101,122,174,8,186,120,37,46,28,166,180,198,232,221,116,31,75,189,139,138,112,62,181,102,72,3,246,14,97,53,87,185,134,193,29,158,225,248,152,17,105,217,142,148,155,30,135,233,206,85,40,223,140,161,137,13,191,230,66,104,65,153,45,15,176,84,187,22];
const CHERY_AES_INV = new Uint8Array(256);
CHERY_AES_SBOX.forEach((v, i) => CHERY_AES_INV[v] = i);
const CHERY_AES_RCON = [0, 1, 2, 4, 8, 16, 32, 64, 128, 27, 54];
const CHERY_AES_KEY = "vVfnp9ozfDQyonMKuqgZUWjtdV+7PtBqtMCwJqz2HKQ=";

function cheryAesXt(a) { return ((a << 1) & 255) ^ (a & 128 ? 27 : 0); }
function cheryAesMul(a, b) {
  let p = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) p ^= a;
    a = cheryAesXt(a);
    b >>= 1;
  }
  return p;
}
function cheryAesExpand(key) {
  const w = new Uint8Array(240);
  w.set(key);
  let bytes = 32, rcon = 1;
  while (bytes < 240) {
    let t = [w[bytes - 4], w[bytes - 3], w[bytes - 2], w[bytes - 1]];
    if (bytes % 32 === 0) {
      t = [CHERY_AES_SBOX[t[1]], CHERY_AES_SBOX[t[2]], CHERY_AES_SBOX[t[3]], CHERY_AES_SBOX[t[0]]];
      t[0] ^= CHERY_AES_RCON[rcon++];
    } else if (bytes % 32 === 16) {
      t = [CHERY_AES_SBOX[t[0]], CHERY_AES_SBOX[t[1]], CHERY_AES_SBOX[t[2]], CHERY_AES_SBOX[t[3]]];
    }
    for (let i = 0; i < 4; i++) w[bytes] = w[bytes - 32] ^ t[i], bytes++;
  }
  return w;
}
function cheryAesDecBlock(block, w) {
  const s = new Uint8Array(block);
  for (let i = 0; i < 16; i++) s[i] ^= w[14 * 16 + i];
  for (let round = 13; round >= 1; round--) {
    const sh = new Uint8Array(16);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) sh[c * 4 + r] = s[((c - r + 4) % 4) * 4 + r];
    for (let i = 0; i < 16; i++) sh[i] = CHERY_AES_INV[sh[i]];
    const off = round * 16;
    for (let i = 0; i < 16; i++) sh[i] ^= w[off + i];
    for (let c = 0; c < 4; c++) {
      const i = c * 4;
      const a = sh[i], b = sh[i + 1], cc = sh[i + 2], d = sh[i + 3];
      s[i] = cheryAesMul(a, 14) ^ cheryAesMul(b, 11) ^ cheryAesMul(cc, 13) ^ cheryAesMul(d, 9);
      s[i + 1] = cheryAesMul(a, 9) ^ cheryAesMul(b, 14) ^ cheryAesMul(cc, 11) ^ cheryAesMul(d, 13);
      s[i + 2] = cheryAesMul(a, 13) ^ cheryAesMul(b, 9) ^ cheryAesMul(cc, 14) ^ cheryAesMul(d, 11);
      s[i + 3] = cheryAesMul(a, 11) ^ cheryAesMul(b, 13) ^ cheryAesMul(cc, 9) ^ cheryAesMul(d, 14);
    }
  }
  const sh = new Uint8Array(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) sh[c * 4 + r] = s[((c - r + 4) % 4) * 4 + r];
  for (let i = 0; i < 16; i++) s[i] = CHERY_AES_INV[sh[i]] ^ w[i];
  return s;
}
function cheryB64ToBytes(s) {
  s = s.replace(/-/g, "+");
  s += "=".repeat((4 - s.length % 4) % 4);
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function decryptCheryParam(enc) {
  const raw = cheryB64ToBytes(enc);
  const keyBin = atob(CHERY_AES_KEY);
  const key = new Uint8Array(keyBin.length);
  for (let i = 0; i < keyBin.length; i++) key[i] = keyBin.charCodeAt(i);
  const w = cheryAesExpand(key);
  const out = new Uint8Array(raw.length - 16);
  let prev = raw.subarray(0, 16);
  for (let off = 16; off < raw.length; off += 16) {
    const block = raw.subarray(off, off + 16);
    const dec = cheryAesDecBlock(block, w);
    for (let i = 0; i < 16; i++) out[off - 16 + i] = dec[i] ^ prev[i];
    prev = block;
  }
  let n = out.length;
  const pad = out[n - 1];
  if (pad > 0 && pad <= 16) n -= pad;
  const data = out.subarray(0, n);
  if (typeof TextDecoder !== "undefined") return new TextDecoder().decode(data);
  let text = "";
  for (let i = 0; i < data.length; i++) text += String.fromCharCode(data[i]);
  return text;
}


try {

  /**
   * 大蓝树
   * 打开签到页面获取cookie
   * @keyword fmz200_dalanshu_authorization
   */
  if (req_url.includes("/api/v1/me/checkin/status")) {
    const authorization = req_headers["authorization"] || req_headers["Authorization"];
    if (authorization) {
      let cache = $.read("#fmz200_dalanshu_authorization") || "";
      console.log("读取到缓存数据：" + cache);
      if (authorization !== cache) {
        $.write(authorization, '#fmz200_dalanshu_authorization');
        $.notify('大蓝树 签到参数获取成功', '', authorization);
        console.log('大蓝树 获取到的参数为：' + authorization);
      } else {
        console.log("获取到的内容与缓存数据一致，不做任何操作");
      }
    }
  }
  
  /**
   * 奇瑞汽车App
   * 手机APP进入"我的"页面，即可获取 token
   * 3.8.x 起 URL 只有 encryptParam，access_token 在密文里，明文正则取不到
   * @keyword fmz200_chery_account
   */
  if (req_url.includes("/web/user/current/details?")) {
    const access_token = pickCheryAccessToken(req_url, req_headers);
    console.log(`获取到access_token：${access_token}`);
    let rsp_data = JSON.parse(rsp_body);
    if (!access_token) {
      $.notify('奇瑞汽车App 获取token失败', '', '未能从 encryptParam 解出 access_token');
    } else if (rsp_data.data?.accountId) {
      let accountId = rsp_data.data.accountId;
      let avatarUrl = rsp_data.data.avatarUrl;
      let displayName = rsp_data.data.displayName;
      console.log("账号[" + accountId + "]获取到获取到数据：" + access_token);
      
      let cache = $.read("#fmz200_chery_account") || "[]";
      console.log("读取到缓存数据：" + cache);
      let json_data = JSON.parse(cache);
      updateOrAddObject(json_data, "accountId", accountId, "access_token", access_token, "displayName", displayName, "avatarUrl", avatarUrl);
      const cacheValue = JSON.stringify(json_data, null, "\t");

      $.write(cacheValue, '#fmz200_chery_account');
      $.notify('奇瑞汽车App 获取token成功✅', "", access_token);
    }
  }  
  
  /**
   * 什么值得买
   * 手机APP进入我的页面查看个人资料，即可获取cookie
   * @keyword SMZDM_COOKIE
   * @keyword fmz200_smzdm_cookie
   */
  if (req_url.includes("/user-api.smzdm.com/users/info")) {
    const cookie = req_headers['Cookie'] || req_headers['cookie'];
    // 使用正则表达式匹配smzdm_id=数字 的模式
    let regex = /smzdm_id=(\d+)/;
    // 执行正则表达式匹配
    let match = cookie.match(regex);
    // 匹配结果存储在数组的第二个元素中
    let smzdm_id = match ? match[1] : "";
    console.log(smzdm_id + "获取到获取到数据：" + cookie);

    let cache = $.read("#fmz200_smzdm_cookie") || "[]";
    console.log("读取缓存数据：" + cache);
    let json_data = JSON.parse(cache);
    updateOrAddObject(json_data, "smzdm_id", smzdm_id, "cookie", cookie);
    const cacheValue = JSON.stringify(json_data, null, "\t");

    $.write(cookie, '#SMZDM_COOKIE');
    $.write(cacheValue, '#fmz200_smzdm_cookie');
    $.notify('什么值得买 获取cookie成功✅', "", cookie);
    console.log('什么值得买 获取到的ck为：' + cookie);
  }

  /**
   * 拼多多果园
   * 小程序或APP进果园逛一圈+浇水，在请求头request-header中搜索PDDAccessToken, 多账号用@隔开：tk1@tk2
   * Cookie: pdd_vds=xxx; ETag=dKJLmoeS; PDDAccessToken=12HUHDUW; install_token=118E4FCA;
   * @keyword ddgyck
   * @keyword fmz200_pdd_token
   */
  if (req_url.includes("/proxy/api/api/server/_stm")) {
    const cookieValue = req_headers["Cookie"] || req_headers["cookie"];
    const token = cookieValue.match(/PDDAccessToken=.+?/);
    if (token) {
      $.write(token, '#ddgyck');
      $.write(token, '#fmz200_pdd_token');
      $.notify('拼多多果园 token获取成功', token, token);
      console.log('拼多多果园 获取到的ck为：' + token);
    }
  }

  /**
   * 美团获取token
   * 点击“我的”-“个人头像”-"完善资料"，在请求头request-header中搜索token
   * @keyword meituanCookie
   * @keyword fmz200_meituan_cookie
   */
  if (req_url.includes("/user/v1/info/auditting") || req_url.includes("/mapi/usercenter")) {
    console.log('美团获取token 开始');
    const token = req_headers['token'] || req_headers['Token'];
    if (!token) {
      $.done();
    }
    console.log("获取到token：" + token);
    $.write(token, '#meituanCookie');
    $.notify('美团获取token成功✅', "单账号更新成功，多账号更新中", token);
    
    console.log("开始更新多账号");
    let data = JSON.parse(rsp_body);
    if (data.user) {
      let uid = data.user.id;
      let username = data.user.username;
      console.log(`获取到uid：${uid}，username：${username}`);
      
      let cache = $.read("#fmz200_meituan_cookie") || "[]";
      console.log("读取缓存数据：" + cache);
      
      let json_data = JSON.parse(cache);
      updateOrAddObject(json_data, "meituan_id", uid, "username", username, "token", token);
      const cacheValue = JSON.stringify(json_data, null, "\t");

      $.write(cacheValue, '#fmz200_meituan_cookie');
      $.notify('美团多账号更新token成功✅', "", "");
    }
  }

  /**
   * 微博获取cookie
   * 打开APP不定时获取
   * https://api.weibo.cn/2/users/show
   * @keyword fmz200_weibo_token
   */
  if (req_url.includes("/users/show")) {
    console.log('微博获取cookie 开始');
    console.log('获取到的内容为：' + req_url);
    // 使用正则表达式匹配uid参数值
    let uidPattern = /uid=(\d+)/;
    let match = req_url.match(uidPattern);

    // 如果匹配到uid参数值，则提取出来并打印
    if (match) {
      let uid = match[1];
      console.log("获取到以下账号的数据："+ uid);
      let cache = $.read("#fmz200_weibo_token") || "[]";
      console.log("读取缓存数据：" + cache);

      let json_data = JSON.parse(cache);
      updateOrAddObject(json_data, "weibo_id", uid, "signin_url", req_url, "headers", req_headers);
      const cacheValue = JSON.stringify(json_data, null, "\t");
      
      $.write(cacheValue, '#fmz200_weibo_token');
      $.notify('微博获取cookie 成功✅', "你可以在日志中查看本次获取的数据", "");
    } else {
      console.log("No uid found in the URL.");
      $.notify('微博获取cookie 未获取到UID❗️', "你可以在日志中查看本次获取的数据", "");
    }
  }

  /**
   * 顺丰速运
   * 打开小程序或APP-我的-积分, 捉以下几种url之一,把整个url放到变量 sfsyUrl 里,多账号换行分割
   * @keyword sfsyBee
   * @keyword fmz200_sf_bee
   */
  if (req_url.includes("/mcs-mimp/share/weChat/shareGiftReceiveRedirect") || req_url.includes("/mcs-mimp/share/app/shareRedirect")) {
    console.log('顺丰速运 开始');
    $.write(req_url, '#sfsyBee');
    $.write(req_url, '#fmz200_sf_bee');
    $.notify('顺丰速运 获取成功✅', req_url, req_url);
    console.log('顺丰速运 获取到的内容为：' + req_url);
  }

  /**
   * 滴滴获取token
   *
   * @keyword ddgyToken 多账号换行或者@隔开，格式uid&token。uid不可随便填，根据uid更新数据
   * @keyword fmz200_didi_fruit 多账号换行或者@隔开，格式uid&token。uid不可随便填，根据uid更新数据
   */
  if (req_url.includes("/api/game/plant/newWatering")) {
    console.log('滴滴果园token 开始');
    let data = JSON.parse(req_body);
    let uid = data.uid;
    let newToken = data.token;
    console.log(uid + "获取到token：" + newToken);

    let cache = $.read("#fmz200_didi_fruit") || "{}";
    $.log("读取缓存数据：" + cache);
    let json_data = parseDataString(cache);
    updateToken(uid, newToken, json_data);
    let string_data = convertDataToString(json_data);

    $.write(string_data, '#ddgyToken');
    $.write(string_data, '#fmz200_didi_fruit');
    $.notify('滴滴果园token 获取成功✅', string_data, string_data);
    console.log('滴滴果园token 获取到的内容为：' + string_data);
  }

  /**
   * 滴滴打车
   *
   * @keyword fmz200_didi_ticket 多账号换行或者@隔开，格式uid&token。uid不可随便填，根据uid更新数据
   */
  if (req_url.includes("/login/v5/signInByOpenid")) {
    console.log('滴滴打车 开始');
    let data = JSON.parse(rsp_body);
    let uid = data.uid;
    let ticket = data.ticket;
    console.log(uid + "获取到ticket：" + ticket);

    let cache = $.read("#fmz200_didi_ticket") || "";
    $.log("读取缓存数据：" + cache);
    let json_data = parseDataString(cache);
    updateToken(uid, ticket, json_data);
    let string_data = convertDataToString(json_data);

    $.write(string_data, '#fmz200_didi_ticket');
    $.notify('滴滴打车 获取成功✅', string_data, string_data);
    console.log('滴滴打车 获取到的内容为：' + string_data);
  }

  /**
   * 晓晓优选 获取cookie
   *
   * @url https://xxyx-client-api.xiaoxiaoyouxuan.com/my
   * @keyword fmz200_xxyx_token 打开APP点击“我的”页面获取
   */
  if (req_url.includes("xxyx-client-api.xiaoxiaoyouxuan.com/my")) {
    console.log('晓晓优选 开始');
    const token = req_headers['xx-token'];
    let rsp_data = JSON.parse(rsp_body).data;
    if (token && rsp_data) {
      let mobile = rsp_data.mobile;
      let username = rsp_data.nick;
      let avatar = rsp_data.avatar;
      console.log(`获取到uid：${mobile}，username：${username}`);

      let cache = $.read("#fmz200_xxyx_token") || "[]";
      console.log("读取缓存数据：" + cache);

      let json_data = JSON.parse(cache);
      updateOrAddObject(json_data, "mobile", mobile, "username", username, "token", token, "avatar", avatar);
      const cacheValue = JSON.stringify(json_data, null, "\t");
      
      $.write(cacheValue, '#fmz200_xxyx_token');
      $.notify('晓晓优选token 获取成功✅', '', '');
    } else {
      $.notify('晓晓优选token 获取失败❗️', '', '');
    }
  }

  /**
   * PingMe
   */
  if (req_url.includes("/app/queryBalanceAndBonus")) {
    console.log('PingMe 开始');
    const capture = {
      url: req_url,
      paramsRaw: parseRawQuery(req_url),
      headers: normalizeHeaderNameMap(req_headers || {})
    };
    $.write(JSON.stringify(capture), '#pingme_capture_v3');
    $.notify('PingMe 获取成功✅', '现在你可以禁用此配置了', '');
    console.log('PingMe 获取到的内容为：' + req_url);
  }
} catch (e) {
  console.log('脚本运行出现错误：' + e.message);
  $.notify('获取Cookie脚本运行出现错误❗️', "", "");
}
$.done();

// 将数据字符串解析为对象
function parseDataString(dataString) {
  let data = {};
  // 使用正则表达式匹配换行符号和@符号进行拆分
  let parts = dataString.split(/[\n@]/);
  parts.forEach(part => {
    // 对每个部分再根据 "&" 符号拆分为 uid 和 token
    let [uid, token] = part.split("&");
    if (uid && token) {
      data[uid] = token;
    }
  });
  return data;
}

// 接受可变数量的参数对（id, key），并使用循环来处理这些参数对。
// 如果找到了匹配的对象，则在后续参数对中更新对应的属性值；如果未找到，则创建一个新对象并将其添加到集合中。
// 第一对数据是主键
function updateOrAddObject(collection, ...args) {
  if (args.length % 2 !== 0) {
    throw new Error('Arguments must be provided in pairs.');
  }

  for (let i = 0; i < args.length; i += 2) {
    const id = args[i];
    const key = args[i + 1];
    const index = collection.findIndex(obj => obj[id] === key);

    if (index !== -1) {
      // 如果找到了，则更新对应的属性值
      for (let j = i + 2; j < args.length; j += 2) {
        const id2 = args[j];
        const value = args[j + 1];
        collection[index][id2] = value;
      }
    } else {
      // 如果未找到，则新增一个对象并添加到集合中
      const newObj = {};
      for (let j = i; j < args.length; j += 2) {
        newObj[args[j]] = args[j + 1];
      }
      collection.push(newObj);
      break;
    }
  }
}

// 更新数据对象中指定 UID 的 Token
function updateToken(uidToUpdate, newToken, data) {
  if (data.hasOwnProperty(uidToUpdate)) {
    // 如果 UID 存在，则更新其对应的 Token
    data[uidToUpdate] = newToken;
    console.log("Token updated successfully for UID: " + uidToUpdate);
  } else {
    // 如果 UID 不存在，则新增 UID 和对应的 Token
    data[uidToUpdate] = newToken;
    console.log("New UID and Token added successfully: " + uidToUpdate);
  }
}

// 将对象转换为 uid&token 格式的字符串
function convertDataToString(data) {
  let result = "";
  for (let uid in data) {
    if (data.hasOwnProperty(uid)) {
      result += `${uid}&${data[uid]}@`;
    }
  }
  // 移除末尾的 '@' 符号
  result = result.slice(0, -1);
  return result;
}

function normalizeHeaderNameMap(headers) {
  const out = {};
  Object.keys(headers || {}).forEach(k => out[k] = headers[k]);
  return out;
}

function parseRawQuery(url) {
  const query = (url.split('?')[1] || '').split('#')[0];
  const rawMap = {};
  query.split('&').forEach(pair => {
    if (!pair) return;
    const idx = pair.indexOf('=');
    if (idx < 0) return;
    const k = pair.slice(0, idx);
    const v = pair.slice(idx + 1);
    rawMap[k] = v;
  });
  return rawMap;
}

/*********************************** API *************************************/
function ENV() { const e = "undefined" != typeof $task, t = "undefined" != typeof $loon, s = "undefined" != typeof $httpClient && !t, i = "function" == typeof require && "undefined" != typeof $jsbox; return { isQX: e, isLoon: t, isSurge: s, isNode: "function" == typeof require && !i, isJSBox: i, isRequest: "undefined" != typeof $request, isScriptable: "undefined" != typeof importModule } } function HTTP(e = { baseURL: "" }) { const { isQX: t, isLoon: s, isSurge: i, isScriptable: n, isNode: o } = ENV(), r = /https?:\/\/(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&\/\/=]*)/; const u = {}; return ["GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS", "PATCH"].forEach(l => u[l.toLowerCase()] = (u => (function (u, l) { l = "string" == typeof l ? { url: l } : l; const h = e.baseURL; h && !r.test(l.url || "") && (l.url = h ? h + l.url : l.url); const a = (l = { ...e, ...l }).timeout, c = { onRequest: () => { }, onResponse: e => e, onTimeout: () => { }, ...l.events }; let f, d; if (c.onRequest(u, l), t) f = $task.fetch({ method: u, ...l }); else if (s || i || o) f = new Promise((e, t) => { (o ? require("request") : $httpClient)[u.toLowerCase()](l, (s, i, n) => { s ? t(s) : e({ statusCode: i.status || i.statusCode, headers: i.headers, body: n }) }) }); else if (n) { const e = new Request(l.url); e.method = u, e.headers = l.headers, e.body = l.body, f = new Promise((t, s) => { e.loadString().then(s => { t({ statusCode: e.response.statusCode, headers: e.response.headers, body: s }) }).catch(e => s(e)) }) } const p = a ? new Promise((e, t) => { d = setTimeout(() => (c.onTimeout(), t(`${u} URL: ${l.url} exceeds the timeout ${a} ms`)), a) }) : null; return (p ? Promise.race([p, f]).then(e => (clearTimeout(d), e)) : f).then(e => c.onResponse(e)) })(l, u))), u } function API(e = "untitled", t = !1) { const { isQX: s, isLoon: i, isSurge: n, isNode: o, isJSBox: r, isScriptable: u } = ENV(); return new class { constructor(e, t) { this.name = e, this.debug = t, this.http = HTTP(), this.env = ENV(), this.node = (() => { if (o) { return { fs: require("fs") } } return null })(), this.initCache(); Promise.prototype.delay = function (e) { return this.then(function (t) { return ((e, t) => new Promise(function (s) { setTimeout(s.bind(null, t), e) }))(e, t) }) } } initCache() { if (s && (this.cache = JSON.parse($prefs.valueForKey(this.name) || "{}")), (i || n) && (this.cache = JSON.parse($persistentStore.read(this.name) || "{}")), o) { let e = "root.json"; this.node.fs.existsSync(e) || this.node.fs.writeFileSync(e, JSON.stringify({}), { flag: "wx" }, e => console.log(e)), this.root = {}, e = `${this.name}.json`, this.node.fs.existsSync(e) ? this.cache = JSON.parse(this.node.fs.readFileSync(`${this.name}.json`)) : (this.node.fs.writeFileSync(e, JSON.stringify({}), { flag: "wx" }, e => console.log(e)), this.cache = {}) } } persistCache() { const e = JSON.stringify(this.cache, null, 2); s && $prefs.setValueForKey(e, this.name), (i || n) && $persistentStore.write(e, this.name), o && (this.node.fs.writeFileSync(`${this.name}.json`, e, { flag: "w" }, e => console.log(e)), this.node.fs.writeFileSync("root.json", JSON.stringify(this.root, null, 2), { flag: "w" }, e => console.log(e))) } write(e, t) { if (this.log(`SET ${t}`), -1 !== t.indexOf("#")) { if (t = t.substr(1), n || i) return $persistentStore.write(e, t); if (s) return $prefs.setValueForKey(e, t); o && (this.root[t] = e) } else this.cache[t] = e; this.persistCache() } read(e) { return this.log(`READ ${e}`), -1 === e.indexOf("#") ? this.cache[e] : (e = e.substr(1), n || i ? $persistentStore.read(e) : s ? $prefs.valueForKey(e) : o ? this.root[e] : void 0) } delete(e) { if (this.log(`DELETE ${e}`), -1 !== e.indexOf("#")) { if (e = e.substr(1), n || i) return $persistentStore.write(null, e); if (s) return $prefs.removeValueForKey(e); o && delete this.root[e] } else delete this.cache[e]; this.persistCache() } notify(e, t = "", l = "", h = {}) { const a = h["open-url"], c = h["media-url"]; if (s && $notify(e, t, l, h), n && $notification.post(e, t, l + `${c ? "\n多媒体:" + c : ""}`, { url: a }), i) { let s = {}; a && (s.openUrl = a), c && (s.mediaUrl = c), "{}" === JSON.stringify(s) ? $notification.post(e, t, l) : $notification.post(e, t, l, s) } if (o || u) { const s = l + (a ? `\n点击跳转: ${a}` : "") + (c ? `\n多媒体: ${c}` : ""); if (r) { require("push").schedule({ title: e, body: (t ? t + "\n" : "") + s }) } else console.log(`${e}\n${t}\n${s}\n\n`) } } log(e) { this.debug && console.log(`[${this.name}] LOG: ${this.stringify(e)}`) } info(e) { console.log(`[${this.name}] INFO: ${this.stringify(e)}`) } error(e) { console.log(`[${this.name}] ERROR: ${this.stringify(e)}`) } wait(e) { return new Promise(t => setTimeout(t, e)) } done(e = {}) { console.log('done!'); s || i || n ? $done(e) : o && !r && "undefined" != typeof $context && ($context.headers = e.headers, $context.statusCode = e.statusCode, $context.body = e.body) } stringify(e) { if ("string" == typeof e || e instanceof String) return e; try { return JSON.stringify(e, null, 2) } catch (e) { return "[object Object]" } } }(e, t) }
/*****************************************************************************/
