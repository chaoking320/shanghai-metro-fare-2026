import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MetroRouter } from '../src/core/router.js';
import { calcDiscountedTotal, PASS_PACKS } from '../src/core/fareEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');
const guidesDir = path.join(publicDir, 'guides');

const SITE_URL = 'https://metro.shanyiai.site';
const TODAY = new Date().toISOString().slice(0, 10);

const metroData = JSON.parse(
  fs.readFileSync(path.join(publicDir, 'data', 'metro-data.json'), 'utf8')
);
const router = new MetroRouter(metroData);
const stationByName = new Map(metroData.stations.map((s) => [s.n, s]));

function computeRouteSummary(originName, destName) {
  const o = stationByName.get(originName);
  const d = stationByName.get(destName);
  if (!o || !d || o.id === d.id) return null;
  const djk = router.computeAllFrom(o.id);
  const route = router.reconstructRoute(o.id, d.id, djk);
  if (!route) return null;

  // 以常规 22 个工作日往返 44 趟对比「直接刷码满90打9折」vs「45次计次票」
  const fares44 = Array(44).fill(route.newFare);
  const paygMonthly = calcDiscountedTotal(fares44, 90);
  const pass45 = PASS_PACKS.find((p) => p.rides === 45) || { price: 210, rides: 45 };
  const recommend =
    route.newFare <= 4
      ? '直接刷码(满90打9折)'
      : paygMonthly <= pass45.price
      ? '刷码/临界对比'
      : `45次计次票(省¥${(paygMonthly - pass45.price).toFixed(1)})`;

  return {
    origin: originName,
    dest: destName,
    km: route.km.toFixed(1),
    oldFare: route.oldFare,
    newFare: route.newFare,
    diff: route.diff,
    paygMonthly: paygMonthly.toFixed(1),
    pass45Price: pass45.price,
    recommend,
    linePath: route.segments.map((s) => s.lineName).join(' → '),
  };
}

const CORE_GUIDES = [
  {
    slug: 'jicipiao-vs-90',
    category: 'rules',
    categoryLabel: '购票精算',
    readTime: '3 分钟读完',
    audience: '所有上海地铁通勤族',
    seoTitle: '2026上海地铁计次票vs满90元打9折哪个划算',
    title: '2026上海地铁计次票 vs 满90元打9折哪个划算？盈亏临界点对照表',
    shortTitle: '计次票 vs 满90打9折',
    description:
      '2026年12月1日上海地铁新票价施行后，35次/190元、45次/210元、60次/270元、90次/390元计次票与自然月满90元打9折怎么选？按3-10元单程票价给出精确盈亏对比。',
    keywords: '上海地铁计次票划算吗,满90打9折,45次计次票,35次计次票,60次计次票,90次计次票,上海地铁新票价',
    badge: '必看精算',
    summary: '单程 ¥3–4 优先刷码享满 90 打 9 折；单程 ¥5 看是否全勤；单程 ¥6 及以上高频通勤买计次票明显更省。',
    quickLinks: [
      { label: '试算 ¥5 临界通勤', href: '../?fare=5' },
      { label: '试算 ¥7 长距通勤', href: '../?fare=7' },
    ],
    bodyHtml: `
      <h2>一、2026 年 12 月 1 日起执行的两种核心优惠</h2>
      <p>依据沪交财〔2026〕477 号批复与申通地铁公告，上海地铁取消了原有的“满 70 元打 9 折”，调整为以下两套并行规则：</p>
      <ul>
        <li><strong>自然月累计满 90 元享 9 折</strong>：按自然月（1 日至月底）累计消费，当月消费满 90 元后的后续乘次享 9 折优惠，次月 1 日清零重算。</li>
        <li><strong>4 档电子/实体计次票（31 天不限乘距）</strong>：
          <ul>
            <li><strong>35 次 / 190 元</strong>：折合约 <strong>5.43 元/次</strong></li>
            <li><strong>45 次 / 210 元</strong>：折合约 <strong>4.67 元/次</strong></li>
            <li><strong>60 次 / 270 元</strong>：折合 <strong>4.50 元/次</strong></li>
            <li><strong>90 次 / 390 元</strong>：折合约 <strong>4.33 元/次</strong></li>
          </ul>
        </li>
      </ul>

      <h2>二、按单程票价快速对照（以每月 22 个工作日、往返 44 次为例）</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>单程基准票价</th><th>直接刷码（含满90打9折）</th><th>最省计次票方案</th><th>结论建议</th><th>一键试算</th></tr>
          </thead>
          <tbody>
            <tr><td>¥3</td><td>约 ¥127.8</td><td>不适用（次卡均价≥¥4.33）</td><td><span class="tag-good">直接刷码</span> 稳省</td><td><a class="inline-action" href="../?fare=3">试算 ¥3 →</a></td></tr>
            <tr><td>¥4</td><td>约 ¥168.0</td><td>不适用（次卡均价≥¥4.33）</td><td><span class="tag-good">直接刷码</span> 稳省</td><td><a class="inline-action" href="../?fare=4">试算 ¥4 →</a></td></tr>
            <tr><td>¥5</td><td>约 ¥207.0</td><td>45 次卡 ¥210（剩余 1 次可周末用）</td><td><span class="tag-warn">临界区</span> 44次以上且周末常坐选 45 次，否则刷码</td><td><a class="inline-action" href="../?fare=5">试算 ¥5 →</a></td></tr>
            <tr><td>¥6</td><td>约 ¥246.6</td><td>45 次卡 ¥210</td><td><span class="tag-good">45 次计次票</span> 省约 ¥36+</td><td><a class="inline-action" href="../?fare=6">试算 ¥6 →</a></td></tr>
            <tr><td>¥7</td><td>约 ¥286.2</td><td>45 次卡 ¥210</td><td><span class="tag-good">45 次计次票</span> 省约 ¥76+</td><td><a class="inline-action" href="../?fare=7">试算 ¥7 →</a></td></tr>
            <tr><td>¥8–10+</td><td>¥325.8 – ¥405.0+</td><td>45 次 / 60 次计次票</td><td><span class="tag-good">闭眼买计次票</span> 距离越远省越多</td><td><a class="inline-action" href="../?fare=8">试算 ¥8 →</a></td></tr>
          </tbody>
        </table>
      </div>

      <h2>三、什么时候千万别无脑买 45 次卡？</h2>
      <p>遇到<strong>春节、五一、国庆等长假月份</strong>，当月工作日可能只有 15–19 天（30–38 次通勤）。如果强行激活 45 次卡，容易在 31 天有效期内用不完导致折算单价升高。</p>
      <p>建议出发前直接用首页的<strong>「节假日滚动买卡时间线」</strong>测算，系统会自动结合 2027 法定节假日与调休安排，告诉你节前先刷码还是复工再开卡。</p>
    `,
  },
  {
    slug: 'tuika-guize',
    category: 'pitfall',
    categoryLabel: '避坑规则',
    readTime: '2 分钟读完',
    audience: '买错卡 / 临时出差人群',
    seoTitle: '上海地铁计次票怎么退卡？扣费规则与余卡止损',
    title: '上海地铁计次票怎么退卡？扣费规则与余卡止损指南（2026新版）',
    shortTitle: '计次票退卡与止损',
    description:
      '买错上海地铁计次票、临时出差或休假用不完怎么办？详解2026年计次票退卡次数限制、未激活自动退款、已使用按原价扣除差额规则，附在线余卡止损测算入口。',
    keywords: '上海地铁计次票退卡,计次票怎么退,上海地铁次卡退票扣费,余卡止损',
    badge: '避坑必读',
    summary: '同一用户每自然年最多退 3 次；已使用部分退卡按“已乘原价总额”扣除，先算再退避免倒贴。',
    quickLinks: [
      { label: '去首页「余卡/退卡」测算', href: '../' },
    ],
    bodyHtml: `
      <h2>一、计次票退卡的 4 种状态与规则</h2>
      <ul>
        <li><strong>年度上限</strong>：同一用户每自然年最多可退票 <strong>3 次</strong>。</li>
        <li><strong>未激活（购票 7 个自然日内）</strong>：逾期未手动激活将自动原路全额退款。</li>
        <li><strong>已激活但 0 次使用</strong>：在 31 天有效期内可申请全额退款（通常 10 个自然日内到账）。</li>
        <li><strong>已激活且已使用部分次数</strong>：在有效期内可手动退卡，但系统会<strong>按已乘车次的标准单程票价</strong>扣除费用后退还剩余差额；若已乘车次的标准原价总额 ≥ 卡面购买价，则可退金额为 <strong>¥0</strong>。</li>
        <li><strong>超过 31 天有效期</strong>：过期作废，不可退票。</li>
      </ul>

      <h2>二、退卡还是硬撑着用完？一句话判断</h2>
      <p>由于已用次数按<strong>标准单程票价（无任何折扣）</strong>扣费，很多单程 ¥7–9 的长距离通勤族，哪怕只用了一半（如 25 次），已乘原价也可能已经超过 ¥210，此时退卡只能退 ¥0。</p>
      <p><strong>正确做法</strong>：先使用首页工具顶部的<strong>「🎫 余卡/退卡」</strong>功能，输入你的卡型、已用次数与剩余天数，一键对比“退卡返现金额”与“留着周末/短途用完”的真实止损差额。</p>
    `,
  },
  {
    slug: 'xuni-huancheng',
    category: 'rules',
    categoryLabel: '省钱技巧',
    readTime: '2 分钟读完',
    audience: '涉及出站换乘的乘客',
    seoTitle: '上海地铁5大虚拟换乘站点与2026新票价红利',
    title: '上海地铁 5 大虚拟换乘站点与 2026 新票价红利攻略',
    shortTitle: '5大虚拟换乘红利',
    description:
      '上海地铁哪些站支持出站虚拟换乘连续计费？盘点上海火车站、南京西路、虹桥2号航站楼等虚拟换乘规则，以及新票价阶梯下如何避免多扣起步价。',
    keywords: '上海地铁虚拟换乘,出站换乘连续计费,上海地铁换乘省钱,沪交财2026 477号',
    badge: '省钱技巧',
    summary: '30 分钟内使用同一支付介质出站换乘可享连续计费，避免重复支付 3 元起步价；单程票除外。',
    quickLinks: [
      { label: '查南京西路换乘路线', href: '../?o=南京西路&d=陆家嘴' },
    ],
    bodyHtml: `
      <h2>一、什么是虚拟换乘（出站连续计费）？</h2>
      <p>在上海地铁部分暂未实现站内通道连通的换乘枢纽，乘客持<strong>同一张交通卡、同一乘车码或同一计次票介质</strong>出站后，在 <strong>30 分钟内</strong>从另一条线路进站，系统会自动合并里程<strong>连续计费</strong>，不会重新收取 3 元起步价。</p>
      <p><strong>注意</strong>：购买实体单程票出站换乘<strong>不享受</strong>连续计费，会按两段分别扣费。</p>

      <h2>二、2026 新票价下虚拟换乘的省钱意义</h2>
      <p>2026 年 12 月 1 日新票价调整了中短途递增阶梯（0–4km 3 元，后续 4/4/4/7/7/10/10km +1 元）。一旦因为用单程票或超时（超过 30 分钟）导致分段计费，不仅多花 1 个 3 元起步价，还会重新从“每 4km +1 元”的陡峭区间算起。</p>
      <p>在首页输入你的起点与终点站后，路线卡片会自动标出路径中是否包含<strong>虚拟换乘节点</strong>，并提示对应省钱规则。</p>
    `,
  },
  {
    slug: 'tiqian-yizhan',
    category: 'rules',
    categoryLabel: '黑科技检测',
    readTime: '2 分钟读完',
    audience: '站距较近的市区通勤族',
    seoTitle: '上海地铁提前1站下车省钱检测：哪些站能省1-2元',
    title: '上海地铁“提前 1 站下车”省钱检测：哪些跨阶梯站点能省 1–2 元？',
    shortTitle: '提前1站下车省钱',
    description:
      '2026上海地铁按里程分段计费调整后，不少通勤路线正好踩在跳价临界点上。利用在线路由引擎自动检测提前1站下车步行，是否能把单程7元降到6元或5元降到4元。',
    keywords: '上海地铁提前一站下车,上海地铁票价临界点,上海地铁省钱技巧,跨阶梯站点',
    badge: '黑科技检测',
    summary: '当路线里程刚过跳价阈值（如 8km/12km/16km/23km）几百米时，提前 1 站出站往往立省 ¥1。',
    quickLinks: [
      { label: '立刻测算我的路线', href: '../' },
    ],
    bodyHtml: `
      <h2>一、为什么“提前 1 站下车”在新票价下更有效？</h2>
      <p>上海地铁按“轨道交通最短路径里程”计费，2026 年新阶梯为：0–4km 3 元，4–8km 4 元，8–12km 5 元，12–16km 6 元，16–23km 7 元，23–30km 8 元，30–40km 9 元，40–50km 10 元，50km 以上每 15km +1 元。</p>
      <p>如果你的下车站正好超过某个分界线（比如 <strong>12.2 km</strong>），票价就会从 5 元跳到 6 元；而前一站可能只有 <strong>11.1 km</strong>（只需 5 元）。如果两站地面距离很近（例如市区核心段站距仅 600–900 米），提前 1 站下车顺便步行几分钟，每月 44 趟就能省下 <strong>¥44</strong>，还顺便把基准票价压到适合刷码打折的区间。</p>

      <h2>二、如何一键测算自己的路线？</h2>
      <p>无需自己对照里程表，直接回到首页输入你的<strong>起点站与终点站</strong>，计算引擎会自动扫描终点前 1 站（及周边换乘站）的里程与票价，如果存在“提前 1 站立省 ¥1+”的机会，结果卡片会自动高亮提示。</p>
    `,
  },
  {
    slug: 'holiday-2027',
    category: 'pitfall',
    categoryLabel: '周期规划',
    readTime: '3 分钟读完',
    audience: '全年连续购卡通勤族',
    seoTitle: '2027上海地铁节假日与调休买卡日历',
    title: '2027 年上海地铁节假日与调休买卡日历：哪几个月最容易买亏计次票？',
    shortTitle: '2027 节假日买卡日历',
    description:
      '结合2027年元旦、春节、清明、劳动节、端午、中秋、国庆法定放假与周末调休安排，精算每个月实际通勤天数，告诉你哪几个月适合买计次票、哪几个月直接刷码更省。',
    keywords: '2027上海地铁买卡日历,调休地铁计次票,春节买计次票划算吗,国庆地铁买卡',
    badge: '周期规划',
    summary: '遇到长假月份，切忌在月底或节前几天盲目激活 45/60 次卡，否则次数极易作废。',
    quickLinks: [
      { label: '查看未来12个月滚动方案', href: '../?fare=7' },
    ],
    bodyHtml: `
      <h2>一、为什么节假日会彻底改变“买什么票”的答案？</h2>
      <p>计次票的有效期是<strong>“激活当日 + 之后 30 个自然日”（共 31 天）</strong>，而且不能暂停。如果一个周期内撞上 7–8 天长假（如春节、国庆）或 3–5 天小长假（五一、清明、端午），你的实际通勤次数会从常规的 44 次骤降到 30–36 次左右。</p>

      <h2>二、避坑三原则</h2>
      <ol>
        <li><strong>节前空窗期先刷码</strong>：如果手头旧卡正好在长假前 3–5 天到期，千万不要立刻开新卡，先用乘车码单次刷到节后复工第一天再激活，能白白多覆盖好几个工作日。</li>
        <li><strong>长假月份降档购买</strong>：平时买 45 次或 60 次的通勤族，在跨春节/国庆的 31 天周期里，往往降档买 <strong>35 次卡</strong> 或纯刷码更划算。</li>
        <li><strong>善用调休补班日</strong>：周末调休上班虽然辛苦，但刚好能帮你消耗掉次卡的剩余次数，首页内置的 2027 日历已全部纳入调休计算。</li>
      </ol>
    `,
  },
  {
    slug: 'shiti-ka-pay',
    category: 'pitfall',
    categoryLabel: '新手入门',
    readTime: '2 分钟读完',
    audience: '首次购买计次票用户',
    seoTitle: '上海地铁计次票在哪买？大都会/随申行/银联',
    title: '上海地铁计次票在哪买？Metro大都会、随申行、银联卡与Apple Pay全攻略',
    shortTitle: '计次票购买与激活指南',
    description:
      '车站线下窗口不卖计次票！详解Metro大都会、上海交通卡App、随申行购买流程，以及实体62银联卡和Apple Pay银联信用卡的绑定与7天激活规则。',
    keywords: '上海地铁计次票在哪买,Metro大都会计次票,随申行计次票,Apple Pay地铁计次票,银联卡计次票',
    badge: '新手入门',
    summary: '线下窗口不售卖；购票后务必在 7 个自然日内手动激活；手机 Pay 仅支持 62 开头银联信用卡。',
    quickLinks: [
      { label: '去首页算自己适合买哪档', href: '../' },
    ],
    bodyHtml: `
      <h2>一、官方购买渠道汇总</h2>
      <ul>
        <li><strong>电子二维码渠道</strong>：在 <strong>Metro 大都会</strong>、<strong>上海交通卡</strong> 或 <strong>随申行</strong> App 内购买电子计次票，刷码进出站。</li>
        <li><strong>实体 62 开头银联卡 / 手机 Pay</strong>：在 Metro 大都会或云闪付绑定 62 开头银联卡（注意：Apple Pay 等手机 Pay <strong>仅支持银联信用卡</strong>，进站时冻结预授权、出站解冻扣次）。</li>
        <li><strong>线下车站窗口</strong>：不售卖计次票，请勿白跑一趟。</li>
      </ul>

      <h2>二、激活与续购关键时间点</h2>
      <ul>
        <li><strong>7 天激活期</strong>：购票后必须在 <strong>7 个自然日内手动激活</strong>，逾期未激活会自动退款。</li>
        <li><strong>31 天有效期</strong>：有效期为「激活当日 + 之后 30 个自然日」运营时段，共覆盖 31 个运营日期。</li>
        <li><strong>无缝接续</strong>：如果 31 天还没到但次数提前用完了，可以<strong>立即再买一张</strong>激活接续使用，无需干等。</li>
      </ul>
    `,
  },
];

const HUB_CONFIGS = [
  {
    slug: 'hub-lujiazui',
    dest: '陆家嘴',
    linesNote: '2号线 / 14号线',
    origins: ['世纪公园', '莘庄', '九亭', '共富新村', '周浦', '嘉定北', '松江大学城', '顾村公园'],
    tip: '陆家嘴核心区 2 号线、14 号线交叉覆盖，浦东近郊（如世纪公园/唐镇）多为 ¥3–4 区间，优先刷码满90打9折；浦西跨江或远郊（莘庄/嘉定/松江）单程普遍 ¥5–8，45次或60次计次票优势明显。',
  },
  {
    slug: 'hub-zhangjiang',
    dest: '张江高科',
    linesNote: '2号线',
    origins: ['龙阳路', '唐镇', '川沙', '人民广场', '莘庄', '周浦', '顾村公园', '南翔'],
    tip: '张江高科通勤族中，住唐镇/龙阳路/周浦的短途乘客多在 ¥3–4；若从浦西或北上海跨区通勤，新票价下多落在 ¥6–8，买 45 次计次票每月可省 ¥40–110。',
  },
  {
    slug: 'hub-caohejing',
    dest: '漕河泾开发区',
    linesNote: '9号线',
    origins: ['七宝', '九亭', '泗泾', '松江大学城', '徐家汇', '世纪大道', '莘庄', '嘉定新城'],
    tip: '9 号线沿线（九亭、泗泾、松江大学城）是漕河泾通勤主力：九亭往返多为临界区 ¥4–5，泗泾及松江方向普遍 ¥5–7，建议先点下方链接看自己是否踩中“提前1站”或计次票最优解。',
  },
  {
    slug: 'hub-hongqiao',
    dest: '虹桥火车站',
    linesNote: '2号线 / 10号线 / 17号线 / 市域机场线',
    origins: ['徐泾东', '静安寺', '人民广场', '莘庄', '九亭', '青浦新城', '朱家角', '陆家嘴'],
    tip: '17 号线（青浦方向）及跨区去虹桥商务区/交通枢纽的通勤单程普遍 ¥5–8，高频上班族建议直接对比 45 次/60 次计次票，且注意虹桥 2 号航站楼的虚拟换乘规则。',
  },
  {
    slug: 'hub-renminguangchang',
    dest: '人民广场',
    linesNote: '1号线 / 2号线 / 8号线',
    origins: ['共富新村', '莘庄', '中山公园', '陆家嘴', '三林', '沈杜公路', '宝山路', '嘉定北'],
    tip: '1/2/8 号线三大干线在人民广场交汇，市区 6km 内（如中山公园/陆家嘴）保持 ¥3–4 起步段，直接刷码更省；南北延长线（共富新村/沈杜公路/莘庄）多落在 ¥5–6 区间。',
  },
  {
    slug: 'hub-xujiahui',
    dest: '徐家汇',
    linesNote: '1号线 / 9号线 / 11号线',
    origins: ['莘庄', '九亭', '南翔', '三林', '人民广场', '五角场', '嘉定新城', '七宝'],
    tip: '1/9/11 号线汇聚徐家汇，南翔、嘉定新城、松江九亭方向跨度较大，2026 新阶梯下不少路段处于 ¥5–7，建议用主计算器输入确切站点查看 12 个月滚动买卡方案。',
  },
  {
    slug: 'hub-jingansi',
    dest: '静安寺',
    linesNote: '2号线 / 7号线 / 14号线',
    origins: ['中山公园', '顾村公园', '大场镇', '龙阳路', '莘庄', '九亭', '真如', '陆家嘴'],
    tip: '7 号线北段（顾村公园/大场镇）与 14 号线西段通勤静安寺非常高频，多数在 ¥4–6 之间，正好处于“刷码打折 vs 45次计次票”的决策黄金区。',
  },
  {
    slug: 'hub-wujiaochang',
    dest: '五角场',
    linesNote: '10号线',
    origins: ['新江湾城', '人民广场', '虹桥路', '共富新村', '世纪大道', '莘庄', '七宝', '周浦'],
    tip: '10 号线贯穿五角场，杨浦区内短途（新江湾城等）仅 ¥3–4；跨黄浦江或跨区通勤（如浦东周浦、闵行七宝/莘庄）单程多在 ¥5–7，配合次卡可大幅摊薄单次成本。',
  },
];

function buildHubGuide(cfg) {
  const rows = cfg.origins
    .map((origin) => computeRouteSummary(origin, cfg.dest))
    .filter(Boolean);

  if (rows.length === 0) {
    console.warn(`Warning: no valid routes computed for hub ${cfg.dest}`);
  }

  const tableRowsHtml = rows
    .map((r) => {
      const diffText =
        r.diff > 0
          ? `<span class="tag-warn">+¥${r.diff}</span>`
          : r.diff < 0
          ? `<span class="tag-good">-¥${Math.abs(r.diff)}</span>`
          : '持平';
      const recClass = r.recommend.includes('计次票') ? 'tag-good' : 'tag-neutral';
      return `<tr>
        <td><strong>${r.origin}</strong> → ${r.dest}</td>
        <td>${r.km} km</td>
        <td>¥${r.oldFare} → <strong>¥${r.newFare}</strong> ${diffText}</td>
        <td>¥${r.paygMonthly}</td>
        <td><span class="${recClass}">${r.recommend}</span></td>
        <td><a class="inline-action" href="../?o=${encodeURIComponent(r.origin)}&d=${encodeURIComponent(r.dest)}">精细测算 →</a></td>
      </tr>`;
    })
    .join('\n');

  return {
    slug: cfg.slug,
    category: 'hub',
    categoryLabel: '热门商圈通勤',
    readTime: '2 分钟速查',
    audience: `${cfg.dest}方向上班族`,
    seoTitle: `2026去${cfg.dest}地铁新票价查询·通勤买计次票划算吗`,
    title: `2026 去${cfg.dest}上班地铁新票价查询与通勤省钱方案（${cfg.linesNote}）`,
    shortTitle: `${cfg.dest}通勤新票价`,
    description: `汇总2026年12月1日调价后上海各区前往${cfg.dest}（${cfg.linesNote}）的地铁新票价、里程变化、满90打9折与45次计次票每月费用对比。`,
    keywords: `${cfg.dest}地铁新票价,${cfg.dest}地铁计次票划算吗,去${cfg.dest}地铁多少钱,上海地铁2026票价`,
    badge: '热门商圈',
    summary: `覆盖 ${cfg.linesNote}，实测 ${rows.length} 个热门居住区到${cfg.dest}的新旧票价变化与最优买卡建议。`,
    quickLinks: [
      { label: `算我的家到${cfg.dest}`, href: `../?d=${encodeURIComponent(cfg.dest)}` },
      { label: '看计次票盈亏表', href: './jicipiao-vs-90.html' },
    ],
    bodyHtml: `
      <h2>一、${cfg.dest}通勤购票策略一句话总结</h2>
      <p>${cfg.tip}</p>

      <h2>二、热门居住区 → ${cfg.dest} 新旧票价与月度省钱实测表</h2>
      <p>以下数据基于全网 418 站拓扑实时最短路径测算（月度费用按 22 个工作日、往返 44 趟计算）：</p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>起终点路线</th>
              <th>计费里程</th>
              <th>单程票价变化</th>
              <th>刷码月费(满90打9折)</th>
              <th>推荐购票方案</th>
              <th>在线测算</th>
            </tr>
          </thead>
          <tbody>
            ${tableRowsHtml}
          </tbody>
        </table>
      </div>

      <h2>三、怎么查你自己的小区出发最省方案？</h2>
      <p>点击上方任意一行的「精细测算 →」，或直接点下方按钮把终点锁定为 <strong>${cfg.dest}</strong>，在首页输入你的出发站，系统还会帮你自动检查是否有<strong>提前 1 站下车省钱</strong>和<strong>2027 节假日避坑</strong>提醒。</p>
    `,
  };
}

const HUB_GUIDES = HUB_CONFIGS.map(buildHubGuide);
const ALL_GUIDES = [...CORE_GUIDES, ...HUB_GUIDES];

const SHARED_CSS = `
    :root {
      --bg: #f3f6fb;
      --card: #ffffff;
      --text: #142033;
      --muted: #5a697f;
      --line: #e2e8f2;
      --brand: #1d6feb;
      --brand-dark: #1454bd;
      --brand-soft: #ecf3ff;
      --good: #0f7b56;
      --good-bg: #e7f7f0;
      --warn: #b45309;
      --warn-bg: #fef3c7;
      --neutral-bg: #f1f5f9;
      --neutral: #475569;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.72;
    }
    .topbar {
      background: rgba(255,255,255,.92);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--line);
      position: sticky;
      top: 0;
      z-index: 20;
    }
    .topbar-inner {
      max-width: 1080px;
      margin: 0 auto;
      padding: 12px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 8px;
      text-decoration: none;
      color: var(--text);
      font-weight: 700;
      font-size: 15px;
    }
    .nav-actions { display: flex; gap: 10px; align-items: center; }
    .btn-outline {
      text-decoration: none;
      color: var(--muted);
      font-size: 13px;
      font-weight: 500;
      padding: 6px 13px;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: #fff;
      transition: all .15s;
    }
    .btn-outline:hover { border-color: var(--brand); color: var(--brand); }
    .btn-cta {
      text-decoration: none;
      background: linear-gradient(135deg, #1d6feb 0%, #2563eb 100%);
      color: #fff;
      font-size: 13px;
      font-weight: 600;
      padding: 7px 15px;
      border-radius: 999px;
      box-shadow: 0 4px 12px rgba(29, 111, 235, .22);
      transition: transform .15s, box-shadow .15s;
    }
    .btn-cta:hover { transform: translateY(-1px); box-shadow: 0 6px 16px rgba(29, 111, 235, .28); }
    .wrap {
      max-width: 1080px;
      margin: 24px auto 52px;
      padding: 0 20px;
    }
    .tag-good {
      display: inline-block;
      background: var(--good-bg);
      color: var(--good);
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 12px;
      white-space: nowrap;
    }
    .tag-warn {
      display: inline-block;
      background: var(--warn-bg);
      color: var(--warn);
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 12px;
      white-space: nowrap;
    }
    .tag-neutral {
      display: inline-block;
      background: var(--neutral-bg);
      color: var(--neutral);
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 12px;
      white-space: nowrap;
    }
    .foot {
      margin-top: 38px;
      padding-top: 18px;
      border-top: 1px solid var(--line);
      text-align: center;
      font-size: 13px;
      color: var(--muted);
    }
    .foot a { color: var(--muted); text-decoration: none; }
    .foot a:hover { color: var(--brand); }
`;

function renderGuideHtml(guide) {
  const canonicalUrl = `${SITE_URL}/guides/${guide.slug}.html`;
  const otherGuides = ALL_GUIDES.filter((g) => g.slug !== guide.slug)
    .slice(0, 6)
    .map(
      (g) => `
        <a class="related-card" href="./${g.slug}.html">
          <span class="related-badge">${g.badge}</span>
          <strong>${g.shortTitle}</strong>
          <span>${g.summary}</span>
        </a>`
    )
    .join('\n');

  const quickLinkHtml = (guide.quickLinks || [])
    .map((q) => `<a class="btn-outline" href="${q.href}">${q.label}</a>`)
    .join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" type="image/svg+xml" href="../logo.svg" />
  <title>${guide.seoTitle || guide.title}</title>
  <meta name="description" content="${guide.description}" />
  <meta name="keywords" content="${guide.keywords}" />
  <meta name="robots" content="index, follow" />
  <meta name="dateUpdate" content="${TODAY}" />
  <link rel="canonical" href="${canonicalUrl}" />
  <meta property="og:type" content="article" />
  <meta property="og:title" content="${guide.title}" />
  <meta property="og:description" content="${guide.description}" />
  <meta property="og:url" content="${canonicalUrl}" />
  <meta property="og:image" content="${SITE_URL}/og-cover.png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:image" content="${SITE_URL}/og-cover.png" />
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "Article",
    "headline": ${JSON.stringify(guide.title)},
    "description": ${JSON.stringify(guide.description)},
    "datePublished": "${TODAY}",
    "dateModified": "${TODAY}",
    "author": { "@type": "Person", "name": "善意爱 (ShanYi·AI)", "url": "https://shanyiai.site/" },
    "mainEntityOfPage": "${canonicalUrl}"
  }
  </script>
  <style>
    ${SHARED_CSS}
    .breadcrumb {
      font-size: 13px;
      color: var(--muted);
      margin-bottom: 14px;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    .breadcrumb a { color: var(--muted); text-decoration: none; }
    .breadcrumb a:hover { color: var(--brand); }
    .article-layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 280px;
      gap: 22px;
      align-items: start;
    }
    .article-card {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 18px;
      padding: 28px 30px 26px;
      box-shadow: 0 8px 28px rgba(15, 23, 42, .04);
    }
    .meta-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      margin-bottom: 12px;
      font-size: 12px;
      color: var(--muted);
    }
    .badge {
      display: inline-block;
      background: var(--brand-soft);
      color: var(--brand);
      font-size: 12px;
      font-weight: 600;
      padding: 3px 10px;
      border-radius: 999px;
    }
    h1 {
      margin: 0 0 14px;
      font-size: 24px;
      line-height: 1.38;
    }
    .lead {
      background: linear-gradient(135deg, #f8faff 0%, #f1f6ff 100%);
      border-left: 4px solid var(--brand);
      padding: 14px 16px;
      border-radius: 0 12px 12px 0;
      color: #243347;
      margin-bottom: 22px;
      font-size: 15px;
    }
    h2 {
      margin: 26px 0 10px;
      font-size: 18px;
      border-bottom: 1px solid var(--line);
      padding-bottom: 6px;
    }
    ul, ol { padding-left: 20px; }
    li { margin: 6px 0; }
    .table-wrap { overflow-x: auto; margin: 14px 0; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 14px;
      min-width: 520px;
    }
    th, td {
      border: 1px solid var(--line);
      padding: 10px 12px;
      text-align: left;
    }
    th { background: #f8fafd; font-weight: 600; color: #334155; }
    .inline-action {
      color: var(--brand);
      font-weight: 600;
      text-decoration: none;
      white-space: nowrap;
    }
    .inline-action:hover { text-decoration: underline; }
    .side-panel {
      display: flex;
      flex-direction: column;
      gap: 16px;
      position: sticky;
      top: 72px;
    }
    .side-card {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 16px;
      padding: 18px;
      box-shadow: 0 6px 20px rgba(15, 23, 42, .03);
    }
    .side-card h3 {
      margin: 0 0 10px;
      font-size: 15px;
    }
    .quick-calc-btns {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      margin: 10px 0 12px;
    }
    .qc-btn {
      border: 1px solid var(--line);
      background: #f8fafd;
      border-radius: 8px;
      padding: 6px 0;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      color: var(--text);
    }
    .qc-btn.active {
      background: var(--brand);
      color: #fff;
      border-color: var(--brand);
    }
    .qc-result {
      background: #f8fafd;
      border: 1px solid var(--line);
      border-radius: 10px;
      padding: 10px 12px;
      font-size: 13px;
      line-height: 1.6;
    }
    .cta-box {
      margin-top: 28px;
      padding: 18px 20px;
      border-radius: 14px;
      background: linear-gradient(135deg, #eef4ff 0%, #f4f9ff 100%);
      border: 1px solid #d5e4ff;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
    }
    .cta-box p { margin: 4px 0 0; color: var(--muted); font-size: 14px; }
    .cta-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .related-section { margin-top: 30px; }
    .related-section h3 { font-size: 16px; margin: 0 0 12px; }
    .related-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
      gap: 12px;
    }
    .related-card {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 15px;
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 14px;
      text-decoration: none;
      color: var(--text);
      transition: border-color .15s, transform .15s;
    }
    .related-card:hover { border-color: var(--brand); transform: translateY(-2px); }
    .related-card span:last-child { font-size: 13px; color: var(--muted); line-height: 1.5; }
    .related-badge {
      align-self: flex-start;
      font-size: 11px;
      font-weight: 600;
      color: var(--brand);
      background: var(--brand-soft);
      padding: 2px 8px;
      border-radius: 999px;
    }
    @media (max-width: 860px) {
      .article-layout { grid-template-columns: 1fr; }
      .side-panel { position: static; }
    }
    @media (max-width: 640px) {
      .article-card { padding: 20px 16px; }
      h1 { font-size: 20px; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="../">🚇 上海地铁 2026 新票价助手</a>
      <div class="nav-actions">
        <a class="btn-outline" href="./">全部攻略</a>
        <a class="btn-cta" href="../">打开计算器</a>
      </div>
    </div>
  </header>

  <main class="wrap">
    <nav class="breadcrumb" aria-label="面包屑导航">
      <a href="../">首页计算器</a>
      <span>/</span>
      <a href="./">省钱攻略专题</a>
      <span>/</span>
      <span>${guide.shortTitle}</span>
    </nav>

    <div class="article-layout">
      <article class="article-card">
        <div class="meta-row">
          <span class="badge">${guide.badge}</span>
          <span>📂 ${guide.categoryLabel}</span>
          <span>⏱️ ${guide.readTime}</span>
          <span>👥 适合：${guide.audience}</span>
          <span>🗓️ 更新：${TODAY}</span>
        </div>
        <h1>${guide.title}</h1>
        <div class="lead"><strong>核心结论：</strong>${guide.summary}</div>
        ${guide.bodyHtml}
        <div class="cta-box">
          <div>
            <strong>算一算你自己的通勤路线最省方案</strong>
            <p>支持全网 418 座车站、2027 节假日调休排期与提前 1 站下车检测</p>
          </div>
          <div class="cta-actions">
            ${quickLinkHtml}
            <a class="btn-cta" href="../">立即免费测算 →</a>
          </div>
        </div>
      </article>

      <aside class="side-panel">
        <div class="side-card">
          <h3>⚡ 1 秒速算买卡划算吗</h3>
          <p style="margin:0;font-size:12px;color:var(--muted);">点选你的单程票价（按每月 22 天 / 44 趟）：</p>
          <div class="quick-calc-btns" id="qc-btns">
            <button type="button" class="qc-btn" data-f="3">¥3</button>
            <button type="button" class="qc-btn" data-f="4">¥4</button>
            <button type="button" class="qc-btn" data-f="5">¥5</button>
            <button type="button" class="qc-btn active" data-f="6">¥6</button>
            <button type="button" class="qc-btn" data-f="7">¥7</button>
            <button type="button" class="qc-btn" data-f="8">¥8</button>
            <button type="button" class="qc-btn" data-f="9">¥9</button>
            <button type="button" class="qc-btn" data-f="10">¥10</button>
          </div>
          <div class="qc-result" id="qc-result"></div>
          <div style="margin-top:10px;">
            <a id="qc-jump" class="btn-cta" style="display:block;text-align:center;" href="../?fare=6">带 ¥6 去主站精细测算 →</a>
          </div>
        </div>

        <div class="side-card">
          <h3>📌 2026 新票价速记</h3>
          <ul style="margin:0;padding-left:16px;font-size:13px;color:var(--muted);">
            <li>起步 0–4km：<strong>¥3</strong></li>
            <li>满 90 元享 9 折：<strong>跨自然月清零</strong></li>
            <li>35 次 / ¥190（约 ¥5.43/次）</li>
            <li>45 次 / ¥210（约 ¥4.67/次）</li>
            <li>60 次 / ¥270（¥4.50/次）</li>
            <li>90 次 / ¥390（约 ¥4.33/次）</li>
          </ul>
        </div>
      </aside>
    </div>

    <section class="related-section">
      <h3>更多上海地铁 2026 省钱专题</h3>
      <div class="related-grid">
        ${otherGuides}
      </div>
    </section>

    <footer class="foot">
      <a href="../">返回计算器首页</a> ·
      <a href="./">攻略专题汇总</a> ·
      <a href="https://shanyiai.site/" target="_blank" rel="noopener">善意 · ShanYi 主站</a> ·
      <a href="https://shanyiai.site/tools" target="_blank" rel="noopener">更多实用工具</a>
    </footer>
  </main>

  <script>
    (function () {
      var btns = document.querySelectorAll('#qc-btns .qc-btn');
      var resEl = document.getElementById('qc-result');
      var jumpEl = document.getElementById('qc-jump');
      function calcPayg(f) {
        var total = 0;
        for (var i = 0; i < 44; i++) {
          total += total >= 90 ? f * 0.9 : f;
        }
        return total;
      }
      function update(f) {
        btns.forEach(function (b) { b.classList.toggle('active', Number(b.dataset.f) === f); });
        var payg = calcPayg(f);
        var pass45 = 210;
        var diff = payg - pass45;
        var adv = f <= 4
          ? '<span class="tag-good">建议直接刷码</span> 满90打9折更省'
          : (diff > 0
            ? '<span class="tag-good">建议 45 次计次票</span> 每月省 ¥' + diff.toFixed(1)
            : '<span class="tag-warn">临界区间</span> 看周末是否额外坐地铁');
        resEl.innerHTML =
          '<div>刷码月费（含9折）：<strong>¥' + payg.toFixed(1) + '</strong></div>' +
          '<div>45次计次票：<strong>¥210.0</strong></div>' +
          '<div style="margin-top:4px;">' + adv + '</div>';
        jumpEl.href = '../?fare=' + f;
        jumpEl.textContent = '带 ¥' + f + ' 去主站精细测算 →';
      }
      btns.forEach(function (b) {
        b.addEventListener('click', function () { update(Number(b.dataset.f)); });
      });
      update(6);
    })();
  </script>
</body>
</html>
`;
}

function renderIndexHtml() {
  const cards = ALL_GUIDES.map(
    (g) => `
      <a class="guide-card" href="./${g.slug}.html" data-cat="${g.category}" data-search="${(g.shortTitle + ' ' + g.summary + ' ' + g.keywords).toLowerCase()}">
        <div class="card-top">
          <span class="badge">${g.badge}</span>
          <span class="card-meta">${g.readTime}</span>
        </div>
        <h2>${g.shortTitle}</h2>
        <p>${g.summary}</p>
        <div class="card-foot">
          <span class="cat-label">${g.categoryLabel}</span>
          <span class="more">阅读攻略 →</span>
        </div>
      </a>`
  ).join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" type="image/svg+xml" href="../logo.svg" />
  <title>2026上海地铁省钱攻略专题·计次票/退卡/商圈通勤</title>
  <meta name="description" content="汇集2026年12月1日上海地铁新票价施行后的实用攻略与热门商圈通勤表：计次票vs满90打9折盈亏对照、退卡扣费规则、5大虚拟换乘、提前1站下车省钱、2027节假日买卡日历及陆家嘴/张江/漕河泾等商圈实测。" />
  <meta name="robots" content="index, follow" />
  <meta name="dateUpdate" content="${TODAY}" />
  <link rel="canonical" href="${SITE_URL}/guides/" />
  <meta property="og:image" content="${SITE_URL}/og-cover.png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:image" content="${SITE_URL}/og-cover.png" />
  <style>
    ${SHARED_CSS}
    .hero {
      background: linear-gradient(135deg, #0f2957 0%, #1d56b8 60%, #2575e8 100%);
      color: #fff;
      border-radius: 20px;
      padding: 28px 28px 24px;
      margin-bottom: 22px;
      box-shadow: 0 12px 32px rgba(20, 62, 138, .18);
    }
    .hero h1 { margin: 0 0 8px; font-size: 26px; line-height: 1.3; }
    .hero p { margin: 0 0 18px; color: rgba(255,255,255,.86); font-size: 15px; max-width: 720px; }
    .hero-stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 10px;
    }
    .stat-pill {
      background: rgba(255,255,255,.12);
      border: 1px solid rgba(255,255,255,.2);
      border-radius: 12px;
      padding: 10px 14px;
    }
    .stat-pill strong { display: block; font-size: 15px; }
    .stat-pill span { font-size: 12px; color: rgba(255,255,255,.8); }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 18px;
    }
    .tabs { display: flex; flex-wrap: wrap; gap: 8px; }
    .tab-btn {
      border: 1px solid var(--line);
      background: #fff;
      color: var(--muted);
      font-size: 13px;
      font-weight: 600;
      padding: 7px 14px;
      border-radius: 999px;
      cursor: pointer;
      transition: all .15s;
    }
    .tab-btn.active {
      background: var(--brand);
      color: #fff;
      border-color: var(--brand);
    }
    .search-input {
      border: 1px solid var(--line);
      background: #fff;
      border-radius: 999px;
      padding: 8px 15px;
      font-size: 13px;
      min-width: 220px;
      outline: none;
    }
    .search-input:focus { border-color: var(--brand); }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; }
    .guide-card {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 16px;
      padding: 20px;
      text-decoration: none;
      color: var(--text);
      display: flex;
      flex-direction: column;
      gap: 10px;
      box-shadow: 0 4px 16px rgba(15, 23, 42, .03);
      transition: border-color .15s, transform .15s, box-shadow .15s;
    }
    .guide-card:hover {
      border-color: var(--brand);
      transform: translateY(-2px);
      box-shadow: 0 10px 24px rgba(29, 111, 235, .1);
    }
    .guide-card.hidden { display: none; }
    .card-top { display: flex; align-items: center; justify-content: space-between; }
    .badge {
      background: var(--brand-soft);
      color: var(--brand);
      font-size: 12px;
      font-weight: 600;
      padding: 3px 10px;
      border-radius: 999px;
    }
    .card-meta { font-size: 12px; color: var(--muted); }
    .guide-card h2 { margin: 0; font-size: 17px; line-height: 1.4; }
    .guide-card p { margin: 0; color: var(--muted); font-size: 14px; flex: 1; }
    .card-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-top: 8px;
      border-top: 1px dashed var(--line);
      font-size: 13px;
    }
    .cat-label { color: var(--muted); }
    .more { color: var(--brand); font-weight: 600; }
    @media (max-width: 640px) {
      .hero { padding: 22px 18px; }
      .hero h1 { font-size: 21px; }
      .search-input { width: 100%; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="../">🚇 上海地铁 2026 新票价助手</a>
      <a class="btn-cta" href="../">打开计算器</a>
    </div>
  </header>

  <main class="wrap">
    <section class="hero">
      <h1>上海地铁 2026 省钱攻略与商圈通勤中心</h1>
      <p>围绕 2026 年 12 月 1 日调价政策与 2027 节假日调休，整理 6 篇核心省钱攻略 + ${HUB_GUIDES.length} 个热门商圈实测通勤表，帮你精准避开买卡误区。</p>
      <div class="hero-stats">
        <div class="stat-pill"><strong>0–4km ¥3 起步</strong><span>4/4/4/7/7/10/10km 阶梯</span></div>
        <div class="stat-pill"><strong>满 ¥90 享 9 折</strong><span>自然月累计 · 1日清零</span></div>
        <div class="stat-pill"><strong>次卡低至 ¥4.33/次</strong><span>35 / 45 / 60 / 90 次 4 档</span></div>
        <div class="stat-pill"><strong>全网 418 站实测</strong><span>点击卡片直接带入算例</span></div>
      </div>
    </section>

    <div class="toolbar">
      <div class="tabs" id="cat-tabs">
        <button type="button" class="tab-btn active" data-cat="all">全部 (${ALL_GUIDES.length})</button>
        <button type="button" class="tab-btn" data-cat="rules">购票与省钱技巧 (${ALL_GUIDES.filter((g) => g.category === 'rules').length})</button>
        <button type="button" class="tab-btn" data-cat="pitfall">避坑与日历 (${ALL_GUIDES.filter((g) => g.category === 'pitfall').length})</button>
        <button type="button" class="tab-btn" data-cat="hub">热门商圈实测 (${HUB_GUIDES.length})</button>
      </div>
      <input type="search" id="guide-search" class="search-input" placeholder="搜商圈/关键词，如 陆家嘴、退卡..." />
    </div>

    <div class="grid" id="guides-grid">${cards}</div>

    <footer class="foot">
      <a href="../">返回计算器首页</a> ·
      <a href="https://shanyiai.site/" target="_blank" rel="noopener">善意 · ShanYi 主站</a> ·
      <a href="https://shanyiai.site/tools" target="_blank" rel="noopener">更多实用工具</a>
    </footer>
  </main>

  <script>
    (function () {
      var activeCat = 'all';
      var tabs = document.querySelectorAll('#cat-tabs .tab-btn');
      var input = document.getElementById('guide-search');
      var cards = document.querySelectorAll('#guides-grid .guide-card');

      function applyFilter() {
        var q = (input.value || '').trim().toLowerCase();
        cards.forEach(function (c) {
          var matchCat = activeCat === 'all' || c.dataset.cat === activeCat;
          var matchQ = !q || (c.dataset.search || '').indexOf(q) !== -1;
          c.classList.toggle('hidden', !(matchCat && matchQ));
        });
      }

      tabs.forEach(function (t) {
        t.addEventListener('click', function () {
          activeCat = t.dataset.cat;
          tabs.forEach(function (x) { x.classList.toggle('active', x === t); });
          applyFilter();
        });
      });
      input.addEventListener('input', applyFilter);
    })();
  </script>
</body>
</html>
`;
}

function renderSitemap() {
  const urls = [
    { loc: `${SITE_URL}/`, priority: '1.0', changefreq: 'weekly' },
    { loc: `${SITE_URL}/guides/`, priority: '0.9', changefreq: 'weekly' },
    ...ALL_GUIDES.map((g) => ({
      loc: `${SITE_URL}/guides/${g.slug}.html`,
      priority: g.category === 'hub' ? '0.75' : '0.8',
      changefreq: 'monthly',
    })),
  ];

  const entries = urls
    .map(
      (u) => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${TODAY}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`;
}

fs.mkdirSync(guidesDir, { recursive: true });
fs.writeFileSync(path.join(guidesDir, 'index.html'), renderIndexHtml(), 'utf8');
for (const guide of ALL_GUIDES) {
  fs.writeFileSync(path.join(guidesDir, `${guide.slug}.html`), renderGuideHtml(guide), 'utf8');
}
fs.writeFileSync(path.join(publicDir, 'sitemap.xml'), renderSitemap(), 'utf8');

console.log(
  `Generated ${ALL_GUIDES.length + 1} guide pages (${CORE_GUIDES.length} core + ${HUB_GUIDES.length} hubs) in public/guides/ and updated public/sitemap.xml (${ALL_GUIDES.length + 2} URLs).`
);
