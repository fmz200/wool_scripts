/**
 * @author fmz200
 * @function 奇瑞汽车App签到
 * @date 2026-12-09 18:52:03
 * App 3.8.x 起请求带 encryptflag=true。
 * query 和 POST body 先做 AES-256-CBC（key 固定，随机 IV 拼在密文前），
 * 再把 Base64 里的 + 换成 -，作为 encryptParam / body。
 * fmz200_chery_account 里的 access_token 改为 App 内 32 位 token（Authorization 去掉 Bearer），旧 JWT 会鉴权失败。
 */
const $ = new Env("奇瑞汽车App签到");
const isNode = $.isNode();
const notify = isNode ? require('../qinglong/sendNotify') : '';
$.nodeNotifyMsg = []; // nodeJS合并通知

const tokenList = isNode ? process.env["fmz200_chery_account"] : $.getdata('fmz200_chery_account');
const API_HOST = "https://mobile-consumer-sapp.chery.cn";
const AES_KEY_B64 = "vVfnp9ozfDQyonMKuqgZUWjtdV+7PtBqtMCwJqz2HKQ=";

async function startTasks() {
  if (!tokenList || JSON.parse(tokenList).length === 0) {
    await sendMsg("❌ 请先获取奇瑞汽车App签到token", "");
    $.done();
    return;
  }
  let jsonData = JSON.parse(tokenList);
  let index = 0;
  // 创建一个 Promise 数组来存储每个异步任务
  const tasks = jsonData.map(async (item) => {
    index += 1;
    const profile = await getUserDetails(item);
    if (!profile) return;
    await completeSignTask(item); // 签到
    const articleIdList = await getArticleList(item);
    console.log(`获取到文章ID列表：${articleIdList}`);
    if (articleIdList) {
      for (const articleId of articleIdList) {
        await shareArticleList(item, articleId);
      }
    }
  });

  // 等待所有任务完成
  await Promise.all(tasks);
  console.log(`执行账号数量：${index}`);
  if (isNode) await sendMsg($.nodeNotifyMsg.join("\n"), "");
  $.done();
}

const AES_SBOX = [99,124,119,123,242,107,111,197,48,1,103,43,254,215,171,118,202,130,201,125,250,89,71,240,173,212,162,175,156,164,114,192,183,253,147,38,54,63,247,204,52,165,229,241,113,216,49,21,4,199,35,195,24,150,5,154,7,18,128,226,235,39,178,117,9,131,44,26,27,110,90,160,82,59,214,179,41,227,47,132,83,209,0,237,32,252,177,91,106,203,190,57,74,76,88,207,208,239,170,251,67,77,51,133,69,249,2,127,80,60,159,168,81,163,64,143,146,157,56,245,188,182,218,33,16,255,243,210,205,12,19,236,95,151,68,23,196,167,126,61,100,93,25,115,96,129,79,220,34,42,144,136,70,238,184,20,222,94,11,219,224,50,58,10,73,6,36,92,194,211,172,98,145,149,228,121,231,200,55,109,141,213,78,169,108,86,244,234,101,122,174,8,186,120,37,46,28,166,180,198,232,221,116,31,75,189,139,138,112,62,181,102,72,3,246,14,97,53,87,185,134,193,29,158,225,248,152,17,105,217,142,148,155,30,135,233,206,85,40,223,140,161,137,13,191,230,66,104,65,153,45,15,176,84,187,22];
const AES_RCON = [0,1,2,4,8,16,32,64,128,27,54];

startTasks().then(r => $.done()).catch((err) => {
  console.log(err && err.stack ? err.stack : err);
  $.done();
});

function aesXt(a) { return ((a << 1) & 255) ^ (a & 128 ? 27 : 0); }
function aesMul(a, b) {
  let p = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) p ^= a;
    a = aesXt(a);
    b >>= 1;
  }
  return p;
}
function aesKeyBytes() {
  const bin = atob(AES_KEY_B64);
  const key = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) key[i] = bin.charCodeAt(i);
  return key;
}
function aesExpandKey(key) {
  const w = new Uint8Array(240);
  w.set(key);
  let bytes = 32, rcon = 1;
  while (bytes < 240) {
    let t = [w[bytes - 4], w[bytes - 3], w[bytes - 2], w[bytes - 1]];
    if (bytes % 32 === 0) {
      t = [AES_SBOX[t[1]], AES_SBOX[t[2]], AES_SBOX[t[3]], AES_SBOX[t[0]]];
      t[0] ^= AES_RCON[rcon++];
    } else if (bytes % 32 === 16) {
      t = [AES_SBOX[t[0]], AES_SBOX[t[1]], AES_SBOX[t[2]], AES_SBOX[t[3]]];
    }
    for (let i = 0; i < 4; i++) w[bytes] = w[bytes - 32] ^ t[i], bytes++;
  }
  return w;
}
function aesEncryptBlock(block, w) {
  const s = new Uint8Array(block);
  for (let i = 0; i < 16; i++) s[i] ^= w[i];
  for (let round = 1; round <= 14; round++) {
    const t = new Uint8Array(16);
    for (let i = 0; i < 16; i++) t[i] = AES_SBOX[s[i]];
    const sh = new Uint8Array(16);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) sh[c * 4 + r] = t[((c + r) % 4) * 4 + r];
    if (round < 14) {
      for (let c = 0; c < 4; c++) {
        const i = c * 4;
        const a = sh[i], b = sh[i + 1], cc = sh[i + 2], d = sh[i + 3];
        s[i] = aesMul(a, 2) ^ aesMul(b, 3) ^ cc ^ d;
        s[i + 1] = a ^ aesMul(b, 2) ^ aesMul(cc, 3) ^ d;
        s[i + 2] = a ^ b ^ aesMul(cc, 2) ^ aesMul(d, 3);
        s[i + 3] = aesMul(a, 3) ^ b ^ cc ^ aesMul(d, 2);
      }
    } else {
      s.set(sh);
    }
    const off = round * 16;
    for (let i = 0; i < 16; i++) s[i] ^= w[off + i];
  }
  return s;
}
function bytesToBase64(bytes) {
  const table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += table[(n >> 18) & 63] + table[(n >> 12) & 63];
    out += i + 1 < bytes.length ? table[(n >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? table[n & 63] : "=";
  }
  return out;
}
function randomIv() {
  const iv = new Uint8Array(16);
  try {
    const c = isNode ? require("crypto") : (typeof crypto !== "undefined" ? crypto : null);
    if (c && c.randomBytes) return new Uint8Array(c.randomBytes(16));
    if (c && c.getRandomValues) return c.getRandomValues(iv);
  } catch (e) {}
  for (let i = 0; i < 16; i++) iv[i] = Math.floor(Math.random() * 256);
  return iv;
}
// 与 H5 GC() 一致：AES-256-CBC + PKCS7，输出 Base64(IV + 密文)，+ 替换为 -
function encryptParam(plain) {
  const data = typeof TextEncoder !== "undefined" ? new TextEncoder().encode(plain) : utf8Bytes(plain);
  const pad = 16 - (data.length % 16);
  const buf = new Uint8Array(data.length + pad);
  buf.set(data);
  for (let i = data.length; i < buf.length; i++) buf[i] = pad;
  const w = aesExpandKey(aesKeyBytes());
  const iv = randomIv();
  const out = new Uint8Array(iv.length + buf.length);
  out.set(iv, 0);
  let prev = iv;
  for (let off = 0; off < buf.length; off += 16) {
    const block = new Uint8Array(16);
    for (let i = 0; i < 16; i++) block[i] = buf[off + i] ^ prev[i];
    const enc = aesEncryptBlock(block, w);
    out.set(enc, iv.length + off);
    prev = enc;
  }
  return bytesToBase64(out).replace(/\+/g, "-");
}
function utf8Bytes(str) {
  const bin = unescape(encodeURIComponent(str));
  const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return a;
}

function h5Headers(token) {
  return {
    'Content-Type': 'application/json',
    'Accept': '*/*',
    'Authorization': `Bearer ${token}`,
    'encryptflag': 'true',
    'Accept-Language': 'zh-CN,zh',
    'Origin': 'https://hybrid-sapp.chery.cn',
    'User-Agent': 'ios/1.0.0',
    'Referer': 'https://hybrid-sapp.chery.cn/'
  };
}

function appHeaders() {
  return {
    'user-agent': 'Dart/3.10 (dart:io)',
    'appversion': '3.8.7',
    'appversioncode': '26112601',
    'encryptflag': 'true',
    'accept': 'application/json, text/plain, */*',
    'accept-language': 'zh-CN,zh;q=0.9',
    'content-type': 'application/json; charset=UTF-8',
    'agent': 'ios',
    'request-channel': 'app'
  };
}

function apiUrl(path, query) {
  return `${API_HOST}${path}?encryptParam=${encodeURIComponent(encryptParam(query))}`;
}

function completeSignTask(item) {
  const url = apiUrl('/web/event/trigger', `access_token=${item.access_token}&`);
  const method = `POST`;
  const headers = h5Headers(item.access_token);
  const body = encryptParam(`{"eventCode":"SJ10002"}`);
  const myRequest = {url, method, headers, body};

  return $.http.post(myRequest).then(response => {
    const username = item.displayName;
    console.log("解析响应体：" + response.body);
    const authData = JSON.parse(response.body);
    if (authData.status === 200) {
      if (isNode) {
        $.nodeNotifyMsg.push(`[${username}]签到成功`);
      } else {
        $.msg($.name, `[${username}]签到成功`, '', {'open-url': '', 'media-url': item.avatarUrl});
      }
    } else {
      if (isNode) {
        $.nodeNotifyMsg.push(`[${username}]签到失败，失败原因：${authData.message}`);
      } else {
        $.msg($.name, `[${username}]签到失败`, `失败原因：${authData.message}`, {
          'open-url': '',
          'media-url': item.avatarUrl
        });
      }
    }
  }, reason => {
    console.log(reason.error);
  });
}

async function getUserDetails(item) {
  const url = apiUrl('/web/user/current/details', `access_token=${item.access_token}&terminal=3`);
  const myRequest = {url, method: 'GET', headers: appHeaders()};
  return $.http.get(myRequest).then(response => {
    const username = item.displayName || '账号';
    let authData;
    try {
      authData = JSON.parse(response.body);
    } catch (e) {
      console.log(`[${username}]用户信息解析失败`, response && response.body);
      return null;
    }
    if (authData.status === 200) {
      const name = authData.data && authData.data.displayName || username;
      const points = authData.data && authData.data.pointAccount && authData.data.pointAccount.payableBalance;
      item.displayName = name;
      console.log(`[${name}]鉴权通过，积分 ${points}`);
      return authData.data;
    }
    const reason = authData.message || '鉴权失败';
    if (isNode) {
      $.nodeNotifyMsg.push(`[${username}]鉴权失败，失败原因：${reason}`);
    } else {
      $.msg($.name, `[${username}]鉴权失败`, `失败原因：${reason}`, {'open-url': '', 'media-url': item.avatarUrl});
    }
    return null;
  }, reason => {
    console.log('获取用户信息发生异常', reason.error || reason);
    return null;
  });
}

async function getArticleList(item) {
  const url = apiUrl('/web/community/recommend/contents', `pageNo=1&pageSize=10&access_token=${item.access_token}&terminal=3`);
  const method = `GET`;
  const headers = appHeaders();
  const myRequest = {url, method, headers};
  return $.http.get(myRequest).then(response => {
    const username = item.displayName;
    // console.log("解析响应体：" + response.body);
    let authData = JSON.parse(response.body);
    if (authData.status === 200) {
      console.log(`[${username}]获取文章[${authData.message}]🎉`);
      return [authData.data.data[0].content.id, authData.data.data[1].content.id];
    } else {
      if (isNode) {
        $.nodeNotifyMsg.push(`[${username}]获取文章失败`);
      } else {
        $.msg($.name, `[${username}]获取文章失败`, `失败原因：${authData.message}`, {
          'open-url': '',
          'media-url': item.avatarUrl
        });
      }
    }
  }, reason => {
    console.log("获取文章发生异常", reason.error);
  });
}

async function shareArticleList(item, articleId) {
  const url = apiUrl(`/web/community/contents/${articleId}/share`, `access_token=${item.access_token}&terminal=3`);
  const method = `POST`;
  const headers = appHeaders();
  const body = encryptParam(JSON.stringify({contentId: String(articleId)}));

  const myRequest = {url, method, headers, body};
  return $.http.post(myRequest).then(response => {
    const username = item.displayName;
    console.log("解析响应体：" + response.body);
    let authData = JSON.parse(response.body);
    if (authData.status === 200) {
      console.log(`[${username}]分享文章[${authData.message}]🎉`);
    } else {
      if (isNode) {
        $.nodeNotifyMsg.push(`[${username}]分享文章失败`);
      } else {
        $.msg($.name, `[${username}]分享文章失败`, `失败原因：${authData.message}`, {
          'open-url': '',
          'media-url': item.avatarUrl
        });
      }
    }
  }, reason => {
    console.log(reason.error);
  });
}

// 计算cookie过期时间
function parseJwt(t) {
  const e = t.split(".");
  if (3 !== e.length) throw new Error("Invalid JWT token");
  const a = JSON.parse(o(e[0])), r = JSON.parse(o(e[1])), n = new Date(1e3 * r.exp), p = new Date(parseInt(r.create_date));
  return {header: a, payload: r, expDate: g(n), createDate: g(p)};

  function o(t) {
    let e = t.replace(/-/g, "+").replace(/_/g, "/"), a = e.length % 4;
    a && (e += "=".repeat(4 - a));
    const r = atob(e);
    return decodeURIComponent(escape(r))
  }

  function g(t) {
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")} ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}:${String(t.getSeconds()).padStart(2, "0")}`
  }
}

// API start
async function sendMsg(desc, opts) { $.isNode() ? await notify.sendNotify($.name, desc) : $.msg($.name, $.subTitle || "", desc, opts) }
function Env(t,e){class s{constructor(t){this.env=t}send(t,e="GET"){t="string"==typeof t?{url:t}:t;let s=this.get;"POST"===e&&(s=this.post);const i=new Promise(((e,i)=>{s.call(this,t,((t,s,o)=>{t?i(t):e(s)}))}));return t.timeout?((t,e=1e3)=>Promise.race([t,new Promise(((t,s)=>{setTimeout((()=>{s(new Error("请求超时"))}),e)}))]))(i,t.timeout):i}get(t){return this.send.call(this.env,t)}post(t){return this.send.call(this.env,t,"POST")}}return new class{constructor(t,e){this.logLevels={debug:0,info:1,warn:2,error:3},this.logLevelPrefixs={debug:"[DEBUG] ",info:"[INFO] ",warn:"[WARN] ",error:"[ERROR] "},this.logLevel="info",this.name=t,this.http=new s(this),this.data=null,this.dataFile="box.dat",this.logs=[],this.isMute=!1,this.isNeedRewrite=!1,this.logSeparator="\n",this.encoding="utf-8",this.startTime=(new Date).getTime(),Object.assign(this,e),this.log("",`🔔${this.name}, 开始!`)}getEnv(){return"undefined"!=typeof $environment&&$environment["surge-version"]?"Surge":"undefined"!=typeof $environment&&$environment["stash-version"]?"Stash":"undefined"!=typeof module&&module.exports?"Node.js":"undefined"!=typeof $task?"Quantumult X":"undefined"!=typeof $loon?"Loon":"undefined"!=typeof $rocket?"Shadowrocket":void 0}isNode(){return"Node.js"===this.getEnv()}isQuanX(){return"Quantumult X"===this.getEnv()}isSurge(){return"Surge"===this.getEnv()}isLoon(){return"Loon"===this.getEnv()}isShadowrocket(){return"Shadowrocket"===this.getEnv()}isStash(){return"Stash"===this.getEnv()}toObj(t,e=null){try{return JSON.parse(t)}catch{return e}}toStr(t,e=null,...s){try{return JSON.stringify(t,...s)}catch{return e}}getjson(t,e){let s=e;if(this.getdata(t))try{s=JSON.parse(this.getdata(t))}catch{}return s}setjson(t,e){try{return this.setdata(JSON.stringify(t),e)}catch{return!1}}getScript(t){return new Promise((e=>{this.get({url:t},((t,s,i)=>e(i)))}))}runScript(t,e){return new Promise((s=>{let i=this.getdata("@chavy_boxjs_userCfgs.httpapi");i=i?i.replace(/\n/g,"").trim():i;let o=this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout");o=o?1*o:20,o=e&&e.timeout?e.timeout:o;const[r,a]=i.split("@"),n={url:`http://${a}/v1/scripting/evaluate`,body:{script_text:t,mock_type:"cron",timeout:o},headers:{"X-Key":r,Accept:"*/*"},policy:"DIRECT",timeout:o};this.post(n,((t,e,i)=>s(i)))})).catch((t=>this.logErr(t)))}loaddata(){if(!this.isNode())return{};{this.fs=this.fs?this.fs:require("fs"),this.path=this.path?this.path:require("path");const t=this.path.resolve(this.dataFile),e=this.path.resolve(process.cwd(),this.dataFile),s=this.fs.existsSync(t),i=!s&&this.fs.existsSync(e);if(!s&&!i)return{};{const i=s?t:e;try{return JSON.parse(this.fs.readFileSync(i))}catch(t){return{}}}}}writedata(){if(this.isNode()){this.fs=this.fs?this.fs:require("fs"),this.path=this.path?this.path:require("path");const t=this.path.resolve(this.dataFile),e=this.path.resolve(process.cwd(),this.dataFile),s=this.fs.existsSync(t),i=!s&&this.fs.existsSync(e),o=JSON.stringify(this.data);s?this.fs.writeFileSync(t,o):i?this.fs.writeFileSync(e,o):this.fs.writeFileSync(t,o)}}lodash_get(t,e,s){const i=e.replace(/\[(\d+)\]/g,".$1").split(".");let o=t;for(const t of i)if(o=Object(o)[t],void 0===o)return s;return o}lodash_set(t,e,s){return Object(t)!==t||(Array.isArray(e)||(e=e.toString().match(/[^.[\]]+/g)||[]),e.slice(0,-1).reduce(((t,s,i)=>Object(t[s])===t[s]?t[s]:t[s]=Math.abs(e[i+1])>>0==+e[i+1]?[]:{}),t)[e[e.length-1]]=s),t}getdata(t){let e=this.getval(t);if(/^@/.test(t)){const[,s,i]=/^@(.*?)\.(.*?)$/.exec(t),o=s?this.getval(s):"";if(o)try{const t=JSON.parse(o);e=t?this.lodash_get(t,i,""):e}catch(t){e=""}}return e}setdata(t,e){let s=!1;if(/^@/.test(e)){const[,i,o]=/^@(.*?)\.(.*?)$/.exec(e),r=this.getval(i),a=i?"null"===r?null:r||"{}":"{}";try{const e=JSON.parse(a);this.lodash_set(e,o,t),s=this.setval(JSON.stringify(e),i)}catch(e){const r={};this.lodash_set(r,o,t),s=this.setval(JSON.stringify(r),i)}}else s=this.setval(t,e);return s}getval(t){switch(this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":return $persistentStore.read(t);case"Quantumult X":return $prefs.valueForKey(t);case"Node.js":return this.data=this.loaddata(),this.data[t];default:return this.data&&this.data[t]||null}}setval(t,e){switch(this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":return $persistentStore.write(t,e);case"Quantumult X":return $prefs.setValueForKey(t,e);case"Node.js":return this.data=this.loaddata(),this.data[e]=t,this.writedata(),!0;default:return this.data&&this.data[e]||null}}initGotEnv(t){this.got=this.got?this.got:require("got"),this.cktough=this.cktough?this.cktough:require("tough-cookie"),this.ckjar=this.ckjar?this.ckjar:new this.cktough.CookieJar,t&&(t.headers=t.headers?t.headers:{},t&&(t.headers=t.headers?t.headers:{},void 0===t.headers.cookie&&void 0===t.headers.Cookie&&void 0===t.cookieJar&&(t.cookieJar=this.ckjar)))}get(t,e=(()=>{})){switch(t.headers&&(delete t.headers["Content-Type"],delete t.headers["Content-Length"],delete t.headers["content-type"],delete t.headers["content-length"]),t.params&&(t.url+="?"+this.queryStr(t.params)),void 0===t.followRedirect||t.followRedirect||((this.isSurge()||this.isLoon())&&(t["auto-redirect"]=!1),this.isQuanX()&&(t.opts?t.opts.redirection=!1:t.opts={redirection:!1})),this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":default:this.isSurge()&&this.isNeedRewrite&&(t.headers=t.headers||{},Object.assign(t.headers,{"X-Surge-Skip-Scripting":!1})),$httpClient.get(t,((t,s,i)=>{!t&&s&&(s.body=i,s.statusCode=s.status?s.status:s.statusCode,s.status=s.statusCode),e(t,s,i)}));break;case"Quantumult X":this.isNeedRewrite&&(t.opts=t.opts||{},Object.assign(t.opts,{hints:!1})),$task.fetch(t).then((t=>{const{statusCode:s,statusCode:i,headers:o,body:r,bodyBytes:a}=t;e(null,{status:s,statusCode:i,headers:o,body:r,bodyBytes:a},r,a)}),(t=>e(t&&t.error||"UndefinedError")));break;case"Node.js":let s=require("iconv-lite");this.initGotEnv(t),this.got(t).on("redirect",((t,e)=>{try{if(t.headers["set-cookie"]){const s=t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString();s&&this.ckjar.setCookieSync(s,null),e.cookieJar=this.ckjar}}catch(t){this.logErr(t)}})).then((t=>{const{statusCode:i,statusCode:o,headers:r,rawBody:a}=t,n=s.decode(a,this.encoding);e(null,{status:i,statusCode:o,headers:r,rawBody:a,body:n},n)}),(t=>{const{message:i,response:o}=t;e(i,o,o&&s.decode(o.rawBody,this.encoding))}));break}}post(t,e=(()=>{})){const s=t.method?t.method.toLocaleLowerCase():"post";switch(t.body&&t.headers&&!t.headers["Content-Type"]&&!t.headers["content-type"]&&(t.headers["content-type"]="application/x-www-form-urlencoded"),t.headers&&(delete t.headers["Content-Length"],delete t.headers["content-length"]),void 0===t.followRedirect||t.followRedirect||((this.isSurge()||this.isLoon())&&(t["auto-redirect"]=!1),this.isQuanX()&&(t.opts?t.opts.redirection=!1:t.opts={redirection:!1})),this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":default:this.isSurge()&&this.isNeedRewrite&&(t.headers=t.headers||{},Object.assign(t.headers,{"X-Surge-Skip-Scripting":!1})),$httpClient[s](t,((t,s,i)=>{!t&&s&&(s.body=i,s.statusCode=s.status?s.status:s.statusCode,s.status=s.statusCode),e(t,s,i)}));break;case"Quantumult X":t.method=s,this.isNeedRewrite&&(t.opts=t.opts||{},Object.assign(t.opts,{hints:!1})),$task.fetch(t).then((t=>{const{statusCode:s,statusCode:i,headers:o,body:r,bodyBytes:a}=t;e(null,{status:s,statusCode:i,headers:o,body:r,bodyBytes:a},r,a)}),(t=>e(t&&t.error||"UndefinedError")));break;case"Node.js":let i=require("iconv-lite");this.initGotEnv(t);const{url:o,...r}=t;this.got[s](o,r).then((t=>{const{statusCode:s,statusCode:o,headers:r,rawBody:a}=t,n=i.decode(a,this.encoding);e(null,{status:s,statusCode:o,headers:r,rawBody:a,body:n},n)}),(t=>{const{message:s,response:o}=t;e(s,o,o&&i.decode(o.rawBody,this.encoding))}));break}}time(t,e=null){const s=e?new Date(e):new Date;let i={"M+":s.getMonth()+1,"d+":s.getDate(),"H+":s.getHours(),"m+":s.getMinutes(),"s+":s.getSeconds(),"q+":Math.floor((s.getMonth()+3)/3),S:s.getMilliseconds()};/(y+)/.test(t)&&(t=t.replace(RegExp.$1,(s.getFullYear()+"").substr(4-RegExp.$1.length)));for(let e in i)new RegExp("("+e+")").test(t)&&(t=t.replace(RegExp.$1,1==RegExp.$1.length?i[e]:("00"+i[e]).substr((""+i[e]).length)));return t}queryStr(t){let e="";for(const s in t){let i=t[s];null!=i&&""!==i&&("object"==typeof i&&(i=JSON.stringify(i)),e+=`${s}=${i}&`)}return e=e.substring(0,e.length-1),e}msg(e=t,s="",i="",o={}){const r=t=>{const{$open:e,$copy:s,$media:i,$mediaMime:o}=t;switch(typeof t){case void 0:return t;case"string":switch(this.getEnv()){case"Surge":case"Stash":default:return{url:t};case"Loon":case"Shadowrocket":return t;case"Quantumult X":return{"open-url":t};case"Node.js":return}case"object":switch(this.getEnv()){case"Surge":case"Stash":case"Shadowrocket":default:{const r={};let a=t.openUrl||t.url||t["open-url"]||e;a&&Object.assign(r,{action:"open-url",url:a});let n=t["update-pasteboard"]||t.updatePasteboard||s;if(n&&Object.assign(r,{action:"clipboard",text:n}),i){let t,e,s;if(i.startsWith("http"))t=i;else if(i.startsWith("data:")){const[t]=i.split(";"),[,o]=i.split(",");e=o,s=t.replace("data:","")}else{e=i,s=(t=>{const e={JVBERi0:"application/pdf",R0lGODdh:"image/gif",R0lGODlh:"image/gif",iVBORw0KGgo:"image/png","/9j/":"image/jpg"};for(var s in e)if(0===t.indexOf(s))return e[s];return null})(i)}Object.assign(r,{"media-url":t,"media-base64":e,"media-base64-mime":o??s})}return Object.assign(r,{"auto-dismiss":t["auto-dismiss"],sound:t.sound}),r}case"Loon":{const s={};let o=t.openUrl||t.url||t["open-url"]||e;o&&Object.assign(s,{openUrl:o});let r=t.mediaUrl||t["media-url"];return i?.startsWith("http")&&(r=i),r&&Object.assign(s,{mediaUrl:r}),console.log(JSON.stringify(s)),s}case"Quantumult X":{const o={};let r=t["open-url"]||t.url||t.openUrl||e;r&&Object.assign(o,{"open-url":r});let a=t["media-url"]||t.mediaUrl;i?.startsWith("http")&&(a=i),a&&Object.assign(o,{"media-url":a});let n=t["update-pasteboard"]||t.updatePasteboard||s;return n&&Object.assign(o,{"update-pasteboard":n}),console.log(JSON.stringify(o)),o}case"Node.js":return}default:return}};if(!this.isMute)switch(this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":default:$notification.post(e,s,i,r(o));break;case"Quantumult X":$notify(e,s,i,r(o));break;case"Node.js":break}if(!this.isMuteLog){let t=["","==============📣系统通知📣=============="];t.push(e),s&&t.push(s),i&&t.push(i),console.log(t.join("\n")),this.logs=this.logs.concat(t)}}debug(...t){this.logLevels[this.logLevel]<=this.logLevels.debug&&(t.length>0&&(this.logs=[...this.logs,...t]),console.log(`${this.logLevelPrefixs.debug}${t.map((t=>t??String(t))).join(this.logSeparator)}`))}info(...t){this.logLevels[this.logLevel]<=this.logLevels.info&&(t.length>0&&(this.logs=[...this.logs,...t]),console.log(`${this.logLevelPrefixs.info}${t.map((t=>t??String(t))).join(this.logSeparator)}`))}warn(...t){this.logLevels[this.logLevel]<=this.logLevels.warn&&(t.length>0&&(this.logs=[...this.logs,...t]),console.log(`${this.logLevelPrefixs.warn}${t.map((t=>t??String(t))).join(this.logSeparator)}`))}error(...t){this.logLevels[this.logLevel]<=this.logLevels.error&&(t.length>0&&(this.logs=[...this.logs,...t]),console.log(`${this.logLevelPrefixs.error}${t.map((t=>t??String(t))).join(this.logSeparator)}`))}log(...t){t.length>0&&(this.logs=[...this.logs,...t]),console.log(t.map((t=>t??String(t))).join(this.logSeparator))}logErr(t,e){switch(this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":case"Quantumult X":default:this.log("",`❗️${this.name}, 错误!`,e,t);break;case"Node.js":this.log("",`❗️${this.name}, 错误!`,e,void 0!==t.message?t.message:t,t.stack);break}}wait(t){return new Promise((e=>setTimeout(e,t)))}done(t={}){const e=((new Date).getTime()-this.startTime)/1e3;switch(this.log("",`🔔${this.name}, 结束! 🕛 ${e} 秒`),this.log(),this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":case"Quantumult X":default:$done(t);break;case"Node.js":process.exit(0)}}}(t,e)}
// API end