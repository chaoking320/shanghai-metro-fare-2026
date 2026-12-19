# 上海地铁 2026 新票价查询与周期购票计算器
**Shanghai Metro 2026 New Fare & Multi-Ride Pass Calculator**

👉 **在线使用 / Live Tool**：https://metro.shanyiai.site/  
*(纯前端免费工具，无广告、免登录 · MIT 协议开源 / Free, open-source under MIT)*

---

## 这是什么？ / What is this?

依据《沪交财〔2026〕477号》及申通地铁 2026 年 12 月 1 日调价公告构建的通勤省钱计算器。帮你一键算出：**到底买 35/45/60/90 次计次票，还是直接刷码享“满 90 元打 9 折”更划算**。

A free, open-source commute cost optimizer for the **Shanghai Metro December 1, 2026 fare adjustment**. Automatically compares multi-ride passes (35/45/60/90 rides) against the monthly ¥90-spend 10% discount rule, factoring in Chinese public holidays and custom work schedules.

<img width="2366" height="1460" alt="image" src="https://github.com/user-attachments/assets/360458af-731c-45a5-85c4-a3d3d9bbe9e2" />

---

## 核心功能 / Key Features

- **全网 418 站新旧票价查询**：自动对比 2026.12.01 前后涨跌幅度，附全网热力雷达与 `¥3–¥15` 通勤圈。
- **计次票 vs 满90打9折精算**：内置 2027 法定节假日与调休日历，自动规划跨自然月 12 个月滚动最优购票时间线（如长假前刷码过渡、复工首日再开卡）。
- **全场景通勤微调**：支持双休 / 大小周 / 做六休一 / 自定义轮班、请假标记、公交/市域线换乘、早晚不同票价、早中晚 3 趟。
- **隐藏省钱彩蛋**：「提前 1 站下车省钱」检测、5 大虚拟换乘站点红利、余卡退卡止损测算、少换乘备选路线。

---

## 2026 计次票 vs 满90打9折 速查表

| 计次票档位 | 价格 | 折合单次成本 | 适用人群建议 |
| :--- | :--- | :--- | :--- |
| **35次计次票** | ¥190 | ¥5.43 / 次 | 适合单程 ¥6 及以上、月通勤次数偏少 |
| **45次计次票** | ¥210 | ¥4.67 / 次 | 适合单程 ¥5（月通勤≥44次）或 ¥6+ 标准双休 |
| **60次计次票** | ¥270 | ¥4.50 / 次 | 适合单程 ¥6+ 且周末/加班高频出行 |
| **90次计次票** | ¥390 | ¥4.33 / 次 | 适合做六休一或每日多次乘车超高频通勤 |

> 💡 **速记结论**：单程 ¥3–4 优先刷码享满 90 打 9 折；单程 ¥6 及以上高频通勤首选 45/60 次卡；计次票有效期为“激活当日及之后 30 个自然日”（覆盖 31 个运营日期），且不计入满 90 累计。

---

## 开源架构与离线静态部署（v3.0）

```text
shanghai-metro-fare-2026/
├── public/data/
│   ├── metro-data.json           # 清洗后的全网拓扑与地理数据（418 站）
│   └── fare-matrix.bin           # 官方OD票价上三角压缩矩阵（87,153 bytes，0=回退算法估算）
├── scripts/
│   ├── build_data.py             # 高德开放地铁接口抓取线网拓扑与经纬度
│   ├── calibrate_edges.py        # Dijkstra ↔ 档位区间误差投影闭环迭代校准
│   ├── crawl_official_fares.py   # 低频官方票价校对脚本（支持 --delay/--backoff/--shard/--reverse）
│   ├── pack_fare_matrix.py       # 将已核准 OD 票价打包为 87,153B fare-matrix.bin
│   └── verify_data.py            # 站点连通性、典型 OD 票价、优惠算法自动化校验
├── src/
│   ├── core/fareEngine.js        # 新旧阶梯、旧满70/新满90、计次票+混合最优解
│   ├── core/router.js            # 状态空间 Dijkstra、少换乘备选与矩阵优先查表
│   ├── core/runtimeConfig.js     # 可选后台配置拉取（仅在白名单域名启用，开源部署自动离线降级）
│   ├── core/tracker.js           # 可选访问统计与对账上报（第三方部署零外部请求）
│   └── components/               # SearchBar / TopoMap / GeoMap / ResultCard / CommuteLedger / ShareCard
├── deploy/nginx.example.conf     # 脱敏 Nginx 静态部署示例
├── docs/matrix-demo-cinnabar.html # 交互式上三角票价矩阵下标公式拆解器
├── vite.config.js                # base: './' 相对路径构建，可直接部署至任意子目录
└── LICENSE                       # MIT License
```

### 数据精度与三层兜底策略

- **票价查询采用三层优先级**：官方人工覆写 (`verified_overrides.json`) → 官方已核准上三角二进制矩阵 (`fare-matrix.bin`) → 拓扑里程阶梯估算 (`calcNewFare`)。
- **当前官方票价矩阵进度**：`public/data/fare-matrix.bin`（87,153 bytes = `418 × 417 ÷ 2`）已内置 **8,274 / 87,153** 对官方核准票价（覆盖率 **9.49%**）；未核准站对存储为 `0`，自动回退至维基实轨里程 + 30 轮闭环校准的估算引擎。后续数据补齐后仅需替换 `fare-matrix.bin` 即可无感升级。
- **安全与离线隔离**：可选的后台接口已通过 `CMS_ENABLED` 域名白名单隔离，部署到 GitHub Pages、Cloudflare Pages、Vercel 或静态 Nginx 时零外部后台请求，100% 纯前端运行。

## 本地开发与构建

```powershell
# 安装依赖并本地预览（PowerShell 请使用 npm.cmd）
npm.cmd install
npm.cmd run dev

# 打包纯静态产物（输出至 dist/）
npm.cmd run build
```

脱敏 Nginx 部署模板见 [deploy/nginx.example.conf](deploy/nginx.example.conf)。

---

## 反馈与参与共建 / Feedback & Contributing

如果这个项目帮你省下了通勤钱，或者算法与数据结构对你有启发，欢迎点一个 **Star** ⭐！如发现某两站票价或换乘规则有误，欢迎提交 [Issue](../../issues) 或 PR 一起完善官方票价矩阵。

<img width="2366" height="1460" alt="image" src="https://github.com/user-attachments/assets/69b2e126-6fe9-4614-b7bf-e7b8161b7e52" />

🔗 **立即测算**：https://metro.shanyiai.site/

## 隐私与统计说明 / Privacy

- 在官方站点域名（`CMS_ENABLED` 白名单，见 `src/core/runtimeConfig.js`）下，页面会通过可选的 `tracker.js` 收集基础访问事件（`visitorId`、`pageUrl`、查询起止站）用于热度统计与票价偏差排查。
- **在非官方域名或本地/第三方静态部署时，`CMS_ENABLED` 自动关闭，页面不会发出任何后台配置、统计或上报请求**，全部计算均在浏览器本地完成。

## 免责声明 / Disclaimer

- 本项目为**个人非官方开源工具**，与上海申通地铁集团有限公司及高德地图无任何隶属、授权或合作关系。
- 票价规则与计算结果仅供参考，实际扣费与优惠请以申通地铁官方公告及 Metro 大都会 / 交通卡实际结算为准。

## License & 数据声明

- **源代码**：采用 [MIT License](LICENSE) 开源（MIT © 2026 chaoking320 & contributors）。
- **数据说明**：`public/data/` 下的整理数据（`metro-data.json`、`fare-matrix.bin`、`verified_overrides.json`）**不包含在 MIT 授权范围内**。原始票价规则与线网拓扑权利归原权利方所有；本项目整理的数据文件仅供学习与非商业参考，如需引用或使用本项目思路/工具，请保留仓库出处链接。
