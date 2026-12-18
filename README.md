# goodbadceremony
月有引力年度颁奖_月，好，坏，东西

## 跨设备云端保存

网页默认只把数据保存在当前浏览器。要启用跨设备同步：

1. 创建 Supabase 项目，在 SQL Editor 中运行 [`supabase-schema.sql`](supabase-schema.sql)。
2. 在项目设置中复制 Project URL 和 anon/publishable key，填入 `index.html` 的 `SUPABASE_URL` 与 `SUPABASE_ANON_KEY`。
3. 发布网站更新。首次连接时，云端尚无数据会以这台设备的本地台本初始化；请先在保留正确台本的设备上打开网页。
4. 之后其他设备打开同一网页即可读取云端数据；编辑会自动同步，其他已打开的设备刷新页面后可获取最新内容。

此配置允许匿名读取和编辑共享台本：任何拿到网页地址的人都能查看或修改内容。不要在其中保存敏感信息，也不要把 Supabase `service_role` 密钥放入网页代码。
