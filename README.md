# Auto_Play · v0.5.7

**当前版本仅适用于 Google Chrome 浏览器和雨课堂平台（*.yuketang.cn）。** 开发与测试环境为 Windows。可选 AI 本地服务依赖 Windows PowerShell 和当前 Windows 用户的凭据加密功能。

支持默认静音、自动开始、同课视频连播、倍速管理、画中画和题目识别悬浮窗。站点改版、课程权限或浏览器策略可能影响播放。切屏继续播放仅针对已验证的 ycityjs.yuketang.cn 部分课程页面。请遵守课程规则，仅在允许辅助的练习和复习中使用 AI。

## 安装扩展

1. 在 GitHub 选择 Code → Download ZIP，解压到固定、可写的文件夹。
2. 用 Google Chrome 打开 chrome://extensions，打开开发者模式，点击“加载已解压的扩展程序”，选择包含 manifest.json 的 **extension** 文件夹。
3. 在学校的雨课堂网页用自己的账号登录，刷新已打开的课程页。无需把雨课堂密码交给插件。
4. 打开 Auto_Play，按需调整总开关、题目识别悬浮窗和期望倍速。播放详情展示实际倍速。若浏览器限制自动播放，请手动点击播放。视频和本地题目识别无需启动 AI 服务。

## 可选 AI 服务

1. 安装 [Node.js 24](https://nodejs.org/)，无需安装 npm 依赖。在 chrome://extensions 找到 Auto_Play，复制该卡片的 32 位扩展 ID。
2. 双击 Start-AI.cmd。首次启动按提示粘贴扩展 ID 并回车。只在这里输入扩展 ID，不要输入密码或 API Key。出现 127.0.0.1:18763 后保持窗口开启。重启电脑后如需 AI，再次运行脚本即可。
3. 打开插件的“AI 助手”，任选一种服务。
   - ChatGPT 用户点击“使用 ChatGPT 登录”，在授权页使用自己的账号。可用性取决于账号权限、授权结果和模型支持，请求可能消耗计划额度。
   - DeepSeek Flash 用户填写自己的 [API Key](https://platform.deepseek.com/api_keys)，点击保存密钥。由 DeepSeek 单独计费。若设置了 DEEPSEEK_API_KEY 环境变量，服务优先使用该值。
4. 打开允许使用辅助工具的练习，核对识别结果后手动点击“获取参考答案”。题目和相关图片会发给所选服务。插件不会自动填写或提交。
5. 移动目录或重新安装后如扩展 ID 改变，先按 Ctrl+C 关闭旧服务，再在项目根目录打开终端执行 `node backend/server.js --bind`，输入新 ID。端口被占用时请先关闭旧服务。

## 隐私和维护

- 每位使用者单独配置账号。请勿与他人共用同一 Windows 用户下的后端。绑定的扩展 ID 仅用于限制本地浏览器来源。服务仅监听本机回环地址，请勿将其暴露到网络。
- backend/private/ 在使用 AI 时自动生成，包含本机绑定信息和 Windows 当前用户加密的凭据。切勿上传、打包或分享此目录。若需切换账号，请在插件中退出或清除密钥，再配置自己的账号。清除本地密钥不会撤销平台密钥。
- 更新时保留本地 private 目录，在扩展管理页重新加载插件，刷新课程页。后端有更新时重新启动服务。
- extension/ 为 Manifest V3 扩展，backend/ 为可选本地服务，tests/ 为回归测试。开发者在根目录运行 `node --test tests/*.test.cjs`，浏览器合成测试可用 Chrome 打开 tests/stage4.html。离线测试不代表特定学校或个人账号可用。

## 源码校验

下载后，在未修改的项目根目录运行 `node verify.cjs`。建议从独立渠道核对公钥 SHA-256 指纹，或运行 `node verify.cjs 指纹`。校验使用 Ed25519 签名和 SHA-256 文件清单，统一换行符，忽略 .git 和 backend/private 本机数据。新增、缺失或修改发布文件均会导致校验失败。校验在本地完成。

