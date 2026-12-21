# 天际疾跑 · 怪物挑战

[在线游玩](https://zjw001210.github.io/skyline-rush/)

像素城市跑酷，支持桌面键盘和手机触屏。

- 休闲、进阶、困难、极限四档难度，默认进阶。
- 巡逻螳螂、弹跳软泥、波浪蝙蝠、冲锋甲虫、俯冲猎鹰。
- 支持二段跳、无敌冲刺和踩敌反弹。
- 各难度独立保存最佳距离。装扮与金币保存在当前浏览器。

## 构建与测试

无外部依赖。使用 Node.js 运行以下命令。

```sh
node build.mjs
node tests/engine.test.cjs
```

生成的 `index.html` 是可离线打开的单文件。GitHub Pages 从 `main` 根目录发布。
