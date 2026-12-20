
-- 创建新的横向表结构
CREATE TABLE IF NOT EXISTS rule_details (
    rule_name   TEXT    NOT NULL PRIMARY KEY,  -- 规则名作为主键
    cn_name     TEXT,                          -- 中文名称（共用）
    part        TEXT,                          -- 分类（共用）
    type        TEXT,                          -- 规则类型（split/plugin/module/rewrite/filter/config/script/other）
    desc        TEXT,                          -- 详细描述（共用）
    icon        TEXT,                          -- APP图标URL（共用）
    quanx_raw_url TEXT,                        -- QuanX原始链接
    quanx_import_url TEXT,                     -- QuanX导入链接
    loon_raw_url TEXT,                         -- Loon原始链接
    loon_import_url TEXT,                      -- Loon导入链接
    surge_raw_url TEXT,                        -- Surge原始链接
    surge_import_url TEXT,                     -- Surge导入链接
    egern_raw_url TEXT,                        -- Egern原始链接
    egern_import_url TEXT,                     -- Egern导入链接
    shadowrocket_url TEXT,                     -- Shadowrocket原始链接
    shadowrocket_import_url TEXT,              -- Shadowrocket导入链接
    stash_url TEXT,                            -- Stash原始链接
    stash_import_url TEXT,                     -- Stash一键导入链接（stash://install-override?url=）
    create_time DATETIME DEFAULT (datetime('now','localtime')), -- 创建时间（共用）
    update_time DATETIME DEFAULT (datetime('now','localtime')), -- 更新时间（共用）
    remark      TEXT                           -- 备注（新增共用字段）
);

-- 创建中文名称索引
CREATE INDEX IF NOT EXISTS idx_rule_details_cnname ON rule_details(cn_name);
