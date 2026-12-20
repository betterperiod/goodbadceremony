# goodbadceremony
月有引力年度颁奖_月，好，坏，东西

## 跨设备云端保存

网页默认只把数据保存在当前浏览器。启用跨设备同步和密码保护：

1. 创建 Supabase 项目，在 SQL Editor 中运行 [`supabase-schema.sql`](supabase-schema.sql)。
2. 在项目设置中复制 Project URL 和 anon/publishable key，填入 `index.html` 的 `SUPABASE_URL` 与 `SUPABASE_ANON_KEY`。
3. 在 Supabase Edge Function Secrets 中设置 `APP_EDIT_PASSWORD`（使用你指定的编辑密码）和至少 32 个字符的随机 `APP_EDIT_SESSION_SECRET`。不要把这两个值提交到仓库。
4. 使用 Supabase CLI 关联项目并部署函数：`supabase link --project-ref <project-ref>`，然后运行 `supabase functions deploy protected-shared-state`。
5. 发布网站更新。访客可读取主台本；只有通过密码验证的编辑会话可以修改主台本。弹幕区和自创奖状仍然开放编辑。

主台本数据仍允许匿名读取；只有 Edge Function 可写入主台本。自创奖状单独存放，并允许匿名读写。编辑密码只保存在 Supabase Secrets，服务端会对失败尝试做 IP 限流；不要把 `service_role` 密钥放入网页代码。四位数字密码的强度较低，若需要更强保护，请配置更长的密码。
