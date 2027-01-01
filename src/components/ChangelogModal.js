/**
 * 历史更新迭代 & 正在优化路线图弹窗
 * - 数据驱动渲染，便于后续随版本迭代追加记录
 */

export const CHANGELOG_RELEASES = [
  {
    version: 'v3.1',
    date: '2027-01-01',
    tag: '2027 元旦版',
    tagTone: 'green',
    title: '祝各位 2027 年元旦快乐！新增多端云同步（可选）',
    items: [
      {
        kind: '新年祝福',
        text: '祝各位 2027 年元旦快乐，通勤省钱又省心！',
      },
      {
        kind: '多端同步',
        text: '支持微信扫码登录，在电脑与手机间自动同步当前测算参数与「常用方案」；不登录亦可永久免费使用全部计算功能。',
      },
      {
        kind: '移动端',
        text: '优化手机端顶栏布局为单排紧凑图标胶囊，彻底解决窄屏换行与重叠问题。',
      },
    ],
  },
  {
    version: 'v3.0.2',
    date: '2026-12-31',
    tag: '排班升级',
    tagTone: 'green',
    title: '新增「不调休」节假日模式 + 通勤日历开放至 2027 年 12 月',
    items: [
      {
        kind: '排班',
        text: '「通勤规律」旁新增「不调休」开关：法定假日照常放假，但周末不再补班（适合部分金融、外企、医院等单位），感谢网友建议。',
      },
      {
        kind: '日历',
        text: '通勤日历开放翻页至 2027 年 12 月。',
      },
    ],
  },
  {
    version: 'v3.0.1',
    date: '2026-12-22',
    tag: '全量核准',
    tagTone: 'green',
    title: '官方全量票价矩阵补齐（99.93% 覆盖）+ 双向纠错策略',
    items: [
      {
        kind: '全量矩阵',
        text: '双节点对向分片低频校对完成，87,153 字节上三角二进制矩阵已收录 85,843 / 85,905 对常规站官方实测票价（常规站对覆盖率 99.93%，全矩阵填充率 98.50%，零冲突）。仅 60 对异常站对（主要集中在歇浦路、云山路）与 3 个非传统站自动回退校准里程估算。',
      },
      {
        kind: '爬虫容错',
        text: '升级 scripts/crawl_official_fares.py 支持 --max-retries 上限、失败独立落盘及自动正反向查询兜底（规避官网部分站对单向 404/500 异常）。',
      },
      {
        kind: '界面同步',
        text: '查票价页顶部横幅由红色估算警示升级为蓝底「官方全量矩阵核准」提示；更新日志弹窗移除已完成的「正在优化」标签。',
      },
    ],
  },
  {
    version: 'v3.0',
    date: '2026-12-19',
    tag: '开源里程碑',
    tagTone: 'green',
    title: '正式开源（MIT）+ 官方 OD 票价矩阵引擎 & 离线安全隔离',
    items: [
      {
        kind: '官方矩阵引擎',
        text: '新增 87,153 字节上三角紧凑二进制票价矩阵（public/data/fare-matrix.bin），采用「人工核准覆写 → 官方矩阵查表 → 拓扑里程阶梯估算」三层兜底架构。当前矩阵已内置 8,274 对官方核准票价（9.49%），数据持续补齐期间仍可完整运行，后续仅需替换二进制文件即可无感升级。',
      },
      {
        kind: '离线安全隔离',
        text: '可选后台配置、统计上报与留言接口统一收口至域名白名单（CMS_ENABLED），第三方私有部署或 GitHub Pages/Vercel 托管时零外部后台请求，100% 纯前端离线可用。',
      },
      {
        kind: '开源合规与脚本',
        text: '补齐 MIT License、脱敏 Nginx 部署示例（deploy/nginx.example.conf），移出真实生产配置与私域群二维码；保留低频官方票价校对脚本 crawl_official_fares.py 与打包脚本 pack_fare_matrix.py 供复现与社区协作。',
      },
    ],
  },
  {
    version: 'v2.8',
    date: '2026-12-13',
    tag: '稳定版',
    tagTone: 'green',
    title: '实轨站间距校准 + 区间迭代反推算法 & 少换乘备选路线',
    items: [
      {
        kind: '精度飞跃',
        text: '底层站间距告别统一「直线 × 1.03」经验估算，改用维基百科实测轨道里程（覆盖 19 条线及 17/2/18 号线新延伸段），并结合官方实测 OD 票价通过「Dijkstra 求路 ↔ 档位区间误差投影修正」闭环迭代校准，难例样本准确率从 32.78% 跃升至 83.82%。',
      },
      {
        kind: '少换乘优先',
        text: '路径引擎新增状态空间 Dijkstra（按「站点 + 线路」建模，换乘独立计罚），在严格保持「按全网最短里程计价」的同时，为需要换乘的行程同步展示少换乘备选路线及绕行里程差。',
      },
    ],
  },
  {
    version: 'v2.7',
    date: '2026-12-10',
    tag: '稳定版',
    tagTone: 'green',
    title: '分享海报动态带参二维码 & PC 首屏排版对齐修复',
    items: [
      { kind: '分享升级', text: '「分享省钱账单」与「晒通勤圈」海报右下角升级为动态二维码，默认附带分享人当前的站点、通勤圈预算、票价、排班、请假等查询条件，好友扫码即可直达同款页面；分享弹窗同步支持一键切换为纯主页二维码或复制对应链接。' },
      { kind: '排版修复', kindTone: 'red', text: '修复桌面端右侧买卡时间线较长时，左侧「更多微调」与「日历」之间出现联动空白间隙的布局问题。' },
    ],
  },
  {
    version: 'v2.6',
    date: '2026-12-08',
    tag: '稳定版',
    tagTone: 'green',
    title: '「¥3–¥15 通勤圈」交互地图、全屏看图 & H5 首屏紧凑升级',
    items: [
      { kind: '通勤圈地图', text: '新增「N 元通勤圈」交互模式：默认 ¥5（≤12km）仅显圈内可达站（支持切换全网底图），¥3–¥15 步进器零重算瞬时切换，点击站点可先看票价里程再切换起点或查路线，支持调价前失守对比、地图一键全屏看图（⛶）与海报导出。' },
      { kind: '地理参考圆', text: '「真实地理地图」同步叠加地理直线参考圆，直观对比直线半径与实际地铁轨道可达范围的差异。' },
      { kind: '偏差提醒', text: '升级查票价页顶部暖橙/朱红醒目警示卡与单程官方核准状态标识，直连官方核准通道；买票省钱精算保持 100% 精确。' },
      { kind: '首屏紧凑', text: '精简单程副标题不折行，手机端「旧→新 / 余卡退卡 / 存方案」三颗胶囊压缩进同一行，减少首屏纵向占用。' },
    ],
  },
  {
    version: 'v2.5.1',
    date: '2026-12-07',
    tag: 'Bug 修复',
    tagTone: 'red',
    title: '修复公交换乘先后程折算偏差 & 上线网友致谢墙、核心 FAQ',
    items: [
      {
        kind: '🐛 Bug 修复',
        kindTone: 'red',
        thanks: '山水秀才',
        text: '此前「+公交」换乘将早晚两程均简化按「地铁→公交」计算，忽略了「公交→地铁」需先对地铁减 ¥1、再按减后实付计入满 90 累计与 9 折的官方口径，导致月刷码估算偏低约 ¥2–3（单程 ¥6 临界点可能影响刷码/次卡推荐）。现已按往返一正一反精确修复。',
      },
      {
        kind: '🙏 网友致谢',
        text: '更新日志弹窗新增「网友致谢墙」与页面底部致谢入口，永久记录每一位捉虫、票价校准与提出硬核需求的上海通勤网友。',
      },
      {
        kind: '📖 核心 FAQ',
        text: '底部常见问题扩充至 8 条高频核心问答（覆盖计次票购买激活、退票扣费、满 90 跨渠道清零与市域机场线换乘），并与 SEO 结构化数据 1:1 对齐。',
      },
    ],
  },
  {
    version: 'v2.5',
    date: '2026-12-06',
    tag: '稳定版',
    tagTone: 'green',
    title: '「余卡与退卡」诊断、常用方案存档与全链路体验升级',
    items: [
      { kind: '余卡与退卡', text: '右上角新增「🎫 余卡/退卡」独立弹窗，自动继承当前方案的票价、排班、换乘与本月已刷金额，透明对比「继续刷」与「出差/请假退卡止损」。' },
      { kind: '常用方案', text: '支持手动保存最多 4 套本地方案（含本月已刷金额，自己 / 家人 / 朋友一键切换），并保留上次测算进度互不覆盖。' },
      { kind: '多期日历', text: '移除冗余的「请假 ± 天」滑杆，日历升级支持翻看未来 4 期（124 天），点选请假/加班支持本地持久化与同步写入分享链接。' },
      { kind: '引导与视觉', text: '新增可任意拖拽的悬浮「? 怎么用」5 步图解指南；恢复暖琥珀朱红边开卡日强调框，换乘收纳进冰蓝色「更多微调」抽屉，控件排布更紧凑。' },
      { kind: '精算与同步', text: '修复「本月已刷金额」精确回放与跨月污染、修复分享链接含起止站覆盖自定义票价的竞态问题，新增地址栏实时同步与非法 URL 参数防越界校验。' },
    ],
  },
  {
    version: 'v2.4.1',
    date: '2026-12-06',
    tag: '稳定版',
    tagTone: 'green',
    title: '分享海报嵌入二维码 & H5 紧凑布局优化',
    items: [
      { kind: '分享升级', text: '分享账单海报底部嵌入站点二维码，支持手机端原生一键分享、电脑端直接复制图片，以及微信内长按转发引导。' },
      { kind: '性能与布局', text: '6 个月滚动 DP 精算迁入 Web Worker 后台零卡顿；优化手机端「开卡日」与「换乘」行高，首屏更紧凑。' },
    ],
  },
  {
    version: 'v2.4',
    date: '2026-12-05',
    tag: '稳定版',
    tagTone: 'green',
    title: '全场景每日趟数（1/2/3 趟）& 额外出行口径对齐',
    items: [
      { kind: '场景扩展', text: '「更多微调」新增「每日通勤：1 趟（单程）/ 2 趟（往返）/ 3 趟（早中晚）」切换，支持第 3 趟独立设票价，额外出行上限放宽至 30 次并配备增减按钮。' },
      { kind: '口径一致', text: '统一单期对照与 6 个月滚动精算的「额外出行」分配逻辑：均按起算日 + 30 天内休息日从前到后依次摊入，跨月自然归入对应月份计算满 90 元 9 折。' },
      { kind: '界面精简', text: '移除顶部「热门试算」快捷条，进一步提升首屏计算器聚焦度。' },
    ],
  },
  {
    version: 'v2.3',
    date: '2026-12-03',
    tag: '稳定版',
    tagTone: 'blue',
    title: '在线留言板上线 & 2026 日历/界面打磨',
    items: [
      { kind: '互动升级', text: '反馈弹窗「在线留言 / 纠错」新增直连留言板，支持匿名或留联系方式一键提交建议与实测票价纠错。' },
      { kind: '日历口径', text: '补全 2026 年全年法定节假日与调休补班数据，并加固起算日期手输越界自动对齐校验。' },
      { kind: '界面引导', text: '将「接驳 / 换乘（公交 / 市域机场线）」从折叠区前置到主面板，修复跨年截止日徽章年份显示。' },
    ],
  },
  {
    version: 'v2.2',
    date: '2026-12-02',
    tag: '稳定版',
    tagTone: 'blue',
    title: '早晚票价不同也能精算 & 更新日志上线',
    items: [
      { kind: '新功能', text: '「更多微调」新增「返程单程票价」设置：支持早晚不同票价通勤，自动判断高价程刷计次票、低价程刷码最优组合。' },
      { kind: '同步覆盖', text: '6 个月滚动方案、单期对照、全年速查与错峰开卡建议均按去程/返程分别计价。' },
      { kind: '信息透明', text: '顶栏与页脚新增「更新日志 & 优化计划」入口，展示历史迭代与正在优化的功能。' },
    ],
  },
  {
    version: 'v2.1',
    date: '2026-12-01',
    tag: '稳定版',
    tagTone: 'blue',
    archiveUrl: '/v2.1/',
    title: '6 个月滚动精算转正 & 长区间边界全面加固',
    items: [
      { kind: '核心升级', text: '6 个月滚动通勤排程正式转正为主站默认引擎，保留「经典旧版」一键切换兜底。' },
      { kind: '精算修复', text: '修复跨年短/长区间年份显示、400 天上限自动截齐提示、到期作废次数精确汇总，以及短区间额外出行足额计入。' },
      { kind: '口径统一', text: '统一「满 90 元打 9 折」按自然月实付消费累计口径；新增移动端底部吸顶摘要条与滑杆防抖。' },
      { kind: '社群互动', text: '顶栏与结论区新增「上海地铁牛马群」进群二维码弹窗及 2-Tab 反馈入口。' },
    ],
  },
  {
    version: 'v2.0 Beta',
    date: '2026-12-01',
    tag: '里程碑',
    tagTone: 'blue',
    title: '多周期动态规划、自定义排班与接驳换乘',
    items: [
      { kind: '滚动规划', text: '上线 6 个月多周期 DP 精算引擎，支持计次票用完自动续购与节假日错峰开卡建议。' },
      { kind: '排班接驳', text: '新增自定义每周通勤日/轮班（同步调休补班）、市域机场线换乘及公交换乘优惠测算，支持自定义截止日期。' },
    ],
  },
  {
    version: 'v1.1',
    date: '2026-11-30',
    tag: '体验',
    tagTone: 'slate',
    title: 'Beta 尝鲜通道与首屏聚焦精简',
    items: [
      { kind: '版本分流', text: '上线 Beta 尝鲜版互导横幅与快速反馈入口，精简顶部公告占用，提升首屏计算器聚焦度。' },
    ],
  },
  {
    version: 'v1.0',
    date: '2026-11-30',
    tag: '首发',
    tagTone: 'slate',
    archiveUrl: '/classic/',
    title: '上海地铁 2026 新票价平台首次发布',
    items: [
      { kind: '全网票价', text: '收录全网 418 座车站拓扑与地理坐标，上线 2026.12.01 新旧票价对比、涨跌热力雷达与「提前 1 站下车省钱」检测。' },
      { kind: '周期助手', text: '内置 2027 年法定节假日与调休安排，支持 35/45/60/90 次计次票与满 90 元 9 折对比、生成高清分享账单。' },
    ],
  },
];

export const ROADMAP_ITEMS = [
  {
    status: '规划中',
    statusTone: 'blue',
    area: '贴心提醒',
    title: '一键导出「开卡 / 到期提醒」到手机日历 (.ics)',
    desc: '一键生成标准日历事件写入 iOS / 安卓系统日历，并在备注附带专属还原链接，不错过最佳开卡与续卡日。',
  },
  {
    status: '规划中',
    statusTone: 'blue',
    area: '离线体验',
    title: '添加到手机桌面与离线秒开 (PWA)',
    desc: '早高峰进地铁站信号不佳时，也能直接从手机桌面秒开查站、算票价与看余卡建议。',
  },
  {
    status: '长期进行',
    statusTone: 'green',
    area: '票价校准',
    title: '边界站与特殊换乘官方实测对表',
    desc: '结合「地铁牛马群」及用户捉虫反馈，持续核对 Metro 大都会实测票价并热更新覆盖池，保持 99%+ 准确率。',
  },
];

export const CONTRIBUTORS = [
  {
    name: '月落霜91',
    date: '2026-12-08',
    version: 'v2.5.2 / v2.6',
    badge: '💡 边界优化',
    badgeTone: 'blue',
    desc: '反馈「12/01 起算 + ¥8 单程 + ¥2 公交」场景下 2 月延至 2/24 开卡的边界疑惑，推动滚动精算窗口由 6 个月升级至 12 个月（稳定收敛至节后首日 2/14 开卡）并新增完整 12 个月时间线展开。',
  },
  {
    name: '山水秀才',
    date: '2026-12-06',
    version: 'v2.5.1',
    badge: '🐛 规则捉虫',
    badgeTone: 'red',
    desc: '指出「公交换地铁」与「地铁换公交」在满 90 元累计及 9 折折算顺序上的差异（先减后折 vs 地铁打折公交减 ¥1），推动引擎修复单程 ¥6 临界点偏差。',
  },
  {
    name: '崔...',
    date: '2026-11-30',
    version: 'v2.0',
    badge: '💡 核心架构',
    badgeTone: 'blue',
    desc: '提醒不要只按固定自然月测算，计次票用完支持立刻续购下一张往往更划算——直接催生了「6 个月多周期滚动精算引擎」与提前用完自动续购策略。',
  },
  {
    name: 'cc',
    date: '2026-11-30',
    version: 'v2.0 – v2.4',
    badge: '💡 场景共创',
    badgeTone: 'blue',
    desc: '提出「每日多段连续行程（早中晚 3 趟不同票价）」与「地铁+公交换乘 1 元优惠纳入次卡联合测算」两项核心建议，直接推动了多段趟数与公交接驳测算功能上线。',
  },
  {
    name: '六月北极星',
    date: '2026-11-30',
    version: 'v1.0+',
    badge: '📍 票价校准',
    badgeTone: 'green',
    desc: '首批反馈站与站之间的实测票价边界偏差，推动建立「官方实测票价覆盖池」，助力全网 418 站持续对表纠错。',
  },
  {
    name: '「上海地铁牛马群」及留言板热心网友',
    date: '持续共创',
    version: 'v1.0 – v2.5',
    badge: '🎉 灵感共创',
    badgeTone: 'amber',
    desc: '感谢每一位提出早晚不同价、早中晚 3 趟、手头余卡退卡止损、公交/市域换乘等真实通勤场景的网友，让这个小工具越算越贴近真实出行。',
  },
];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function initChangelogModal({ onOpenFeedback } = {}) {
  const modal = document.getElementById('changelog-modal');
  if (!modal) return { open: () => {} };

  const bodyEl = modal.querySelector('#cl-modal-content');
  const tabs = modal.querySelectorAll('#cl-modal-tabs [data-cl-tab]');
  let activeTab = 'history';
  let releasesData = CHANGELOG_RELEASES;
  let roadmapData = ROADMAP_ITEMS;
  let contributorsData = CONTRIBUTORS;

  function renderHistory() {
    return `
      <div class="cl-timeline">
        ${releasesData.map((rel, idx) => `
          <article class="cl-release ${idx === 0 ? 'is-latest' : ''}">
            <div class="cl-release-head">
              <div class="cl-release-ver-wrap">
                <span class="cl-ver">${escapeHtml(rel.version)}</span>
                <span class="cl-badge tone-${escapeHtml(rel.tagTone)}">${escapeHtml(rel.tag)}</span>
                ${rel.archiveUrl ? `<a href="${escapeHtml(rel.archiveUrl)}" class="cl-archive-link">${escapeHtml(rel.archiveLabel || '体验该版本 →')}</a>` : ''}
              </div>
              <time class="cl-date">${escapeHtml(rel.date)}</time>
            </div>
            <h4 class="cl-release-title">${escapeHtml(rel.title)}</h4>
            <ul class="cl-release-list">
              ${rel.items.map((it) => `
                <li>
                  <span class="cl-item-kind${it.kindTone === 'red' ? ' is-fix' : ''}">${escapeHtml(it.kind)}</span>
                  <span class="cl-item-text">${escapeHtml(it.text)}${it.thanks ? ` <span class="cl-thanks-pill">🙏 感谢 @${escapeHtml(it.thanks)}</span>` : ''}</span>
                </li>
              `).join('')}
            </ul>
          </article>
        `).join('')}
      </div>
    `;
  }

  function renderThanks() {
    return `
      <div class="cl-roadmap">
        <div class="cl-roadmap-intro">
          本工具从 v1.0 迭代至今，离不开上海通勤人的实测对表与规则指正；已采纳的捉虫、校准与硬核需求将永久记录于此。
        </div>
        <div class="cl-thanks-list">
          ${contributorsData.map((c) => `
            <article class="cl-thanks-card">
              <div class="cl-thanks-top">
                <span class="cl-thanks-name">${escapeHtml(c.name)}</span>
                <span class="cl-badge tone-${escapeHtml(c.badgeTone || 'blue')}">${escapeHtml(c.badge)}</span>
                <span class="cl-thanks-meta">${escapeHtml(c.version || '')}${c.version && c.date ? ' · ' : ''}${escapeHtml(c.date || '')}</span>
              </div>
              <p class="cl-thanks-desc">${escapeHtml(c.desc)}</p>
            </article>
          `).join('')}
        </div>
        <div class="cl-roadmap-cta">
          <span>发现规则细节或票价偏差，欢迎留言捉虫（采纳即署名上榜）</span>
          <button type="button" class="cl-cta-btn" id="cl-jump-feedback-thanks">💬 我也要捉虫 / 提建议 →</button>
        </div>
      </div>
    `;
  }

  function renderRoadmap() {
    return `
      <div class="cl-roadmap">
        <div class="cl-roadmap-intro">
          以下优化项均来自日常使用反馈与自动化全量验收清单，欢迎进群催更或补充新需求。
        </div>
        <div class="cl-roadmap-list">
          ${roadmapData.map((item) => `
            <article class="cl-road-card">
              <div class="cl-road-top">
                <span class="cl-badge tone-${escapeHtml(item.statusTone)}">${escapeHtml(item.status)}</span>
                <span class="cl-road-area">${escapeHtml(item.area)}</span>
                ${item.previewUrl ? `<a href="${escapeHtml(item.previewUrl)}" class="cl-archive-link" style="margin-left:auto">🧪 去体验版试玩 →</a>` : ''}
              </div>
              <h4 class="cl-road-title">${escapeHtml(item.title)}</h4>
              <p class="cl-road-desc">${escapeHtml(item.desc)}</p>
            </article>
          `).join('')}
        </div>
        <div class="cl-roadmap-cta">
          <span>发现边界站票价偏差，或有更想优先上线的功能？</span>
          <button type="button" class="cl-cta-btn" id="cl-jump-feedback">💡 提建议 / 进群交流 →</button>
        </div>
      </div>
    `;
  }

  function render() {
    if (!bodyEl) return;
    if (activeTab === 'roadmap') {
      bodyEl.innerHTML = renderRoadmap();
    } else if (activeTab === 'thanks') {
      bodyEl.innerHTML = renderThanks();
    } else {
      bodyEl.innerHTML = renderHistory();
    }
    bodyEl.querySelector('#cl-jump-feedback')?.addEventListener('click', () => {
      modal.hidden = true;
      onOpenFeedback?.('group');
    });
    bodyEl.querySelector('#cl-jump-feedback-thanks')?.addEventListener('click', () => {
      modal.hidden = true;
      onOpenFeedback?.('bug');
    });
  }

  function switchTab(tab = 'history') {
    activeTab = ['history', 'roadmap', 'thanks'].includes(tab) ? tab : 'history';
    tabs.forEach((btn) => btn.classList.toggle('active', btn.dataset.clTab === activeTab));
    render();
  }

  function open(tab = 'history') {
    switchTab(tab);
    modal.hidden = false;
  }

  tabs.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.clTab));
  });

  modal.querySelector('#changelog-close')?.addEventListener('click', () => {
    modal.hidden = true;
  });

  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.hidden = true;
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.hidden) {
      modal.hidden = true;
    }
  });

  function applyRuntimeConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    let changed = false;
    if (Array.isArray(cfg.changelogReleases) && cfg.changelogReleases.length > 0) {
      const localMap = new Map(CHANGELOG_RELEASES.map((r) => [r.version, r]));
      const latestLocalDate = CHANGELOG_RELEASES[0]?.date || '';
      const extraNew = [];
      const extraOld = [];
      for (const r of cfg.changelogReleases) {
        if (!r || !r.version || r.version === 'v2.5 Beta' || localMap.has(r.version)) continue;
        if (r.date && r.date > latestLocalDate) extraNew.push(r);
        else extraOld.push(r);
      }
      releasesData = [...extraNew, ...CHANGELOG_RELEASES, ...extraOld];
      changed = true;
    }
    if (Array.isArray(cfg.roadmapItems) && cfg.roadmapItems.length > 0) {
      const localTitles = new Set(ROADMAP_ITEMS.map((it) => it.title));
      const retiredTitles = new Set([
        'DP 滚动精算迁移至 Web Worker',
        '手头余卡诊断 & 出差/请假退卡止损测算',
        '常用方案本地存档（自己 / 家人 / 朋友一键切换）',
      ]);
      const extra = cfg.roadmapItems.filter(
        (it) => it && it.title && !localTitles.has(it.title) && !retiredTitles.has(it.title)
      );
      roadmapData = [...ROADMAP_ITEMS, ...extra];
      changed = true;
    }
    if (Array.isArray(cfg.contributors) && cfg.contributors.length > 0) {
      const seen = new Set(CONTRIBUTORS.map((c) => `${c.name}|${c.date}`));
      const extraContributors = cfg.contributors.filter(
        (c) => c && c.name && c.desc && !seen.has(`${c.name}|${c.date || ''}`)
      );
      contributorsData = [...extraContributors, ...CONTRIBUTORS];
      changed = true;
    }
    if (changed && !modal.hidden) render();
  }

  return {
    open,
    applyRuntimeConfig,
    getLatestVersion: () => (releasesData.find((r) => !r.isBeta) || releasesData[0])?.version || '',
  };
}
