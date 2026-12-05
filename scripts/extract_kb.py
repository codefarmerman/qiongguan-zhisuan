#!/usr/bin/env python3
"""
从竞赛官方配套资料包提取并构建离线前端知识库模块 src/data/kb_data.js。
确保零幻觉、前导零严格保留、所有条文与数字可溯源。
"""

import csv
import json
from pathlib import Path

KB_ROOT = Path(__file__).resolve().parent.parent / "materials" / "hainan-ftp-tax-assistant-kb"
OUT_FILE = Path(__file__).resolve().parent.parent / "src" / "data" / "kb_data.js"


def read_csv_dicts(path: Path) -> list[dict]:
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def main():
    if not KB_ROOT.exists():
        print("未找到原始资料目录 materials/，沿用已生成的 src/data/kb_data.js")
        return
    # 1. 财关税〔2025〕13号 进口征税商品清单（2323项，紧凑数组存储）
    taxable_rows = read_csv_dicts(KB_ROOT / "02_tariff_and_lists/2026_window/s002_taxable_list_8digit.csv")
    taxable_compact = [
        [r["seq"], r["hs_code_8"], r["goods_name_ref"], r["mfn_rate_2025_pct_or_specific"]]
        for r in taxable_rows
    ]

    # 2. 2026 10位编码精选税率样本
    tariff_samples = read_csv_dicts(KB_ROOT / "02_tariff_and_lists/2026_window/tariff_2026_10digit_sample.csv")

    # 3. 四类措施表
    four_measures = read_csv_dicts(KB_ROOT / "02_tariff_and_lists/2026_window/trade_remedy_and_four_measures.csv")

    # 4. T001 官方政策实施总量
    official_stats = read_csv_dicts(KB_ROOT / "00_contest_baseline/选手手册与配套资料/T001_pack/数据包/政策实施总量.csv")

    # 5. T001 官方媒体真实案例
    media_cases = read_csv_dicts(KB_ROOT / "00_contest_baseline/选手手册与配套资料/T001_pack/数据包/真实案例.csv")

    # 6. 缺口冲突与复核清单
    known_gaps = read_csv_dicts(KB_ROOT / "04_deliverables/08_缺口冲突与复核清单.csv")

    # 7. 政策校验卡
    policy_cards_raw = json.loads(
        (KB_ROOT / "01_policy_library/_validation/policy_validation_cards.json").read_text(encoding="utf-8")
    )

    # 8. 精编核心政策条文速查库（直接支撑结论旁点击溯源）
    policy_articles = [
        {
            "id": "P-158-2",
            "sourceId": "S-003",
            "docNo": "海关总署公告2025年第158号",
            "article": "第二条",
            "title": "加工增值 ≥ 30% 免征进口关税、照章征收进口增消税",
            "effectiveDate": "2025-12-18",
            "confidence": "已确认",
            "tag": "核心免税规则",
            "summary": "对海南自由贸易港内鼓励类产业企业生产的含进口料件在海南自由贸易港加工增值达到或超过 30% 的货物，从海南自由贸易港进入内地免征进口关税，照章征收进口环节增值税和消费税。",
            "keywords": ["免关税", "30%", "增值税", "消费税", "二线", "鼓励类"]
        },
        {
            "id": "P-158-3",
            "sourceId": "S-003",
            "docNo": "海关总署公告2025年第158号",
            "article": "第三条",
            "title": "鼓励类产业企业备案与进口料件范围界定",
            "effectiveDate": "2025-12-18",
            "confidence": "已确认",
            "tag": "主体与料件定义",
            "summary": "鼓励类产业企业须从事《海南自由贸易港鼓励类产业目录》规定产业项目生产加工业务，在海南登记注册、具有独立法人资格，并在海南省相关公共信息服务平台完成备案。进口料件指从境外进入海南自贸港未完成进口税收缴纳手续的货物，包括保税货物和“零关税”货物。",
            "keywords": ["鼓励类产业", "独立法人", "备案", "保税货物", "零关税", "进口料件"]
        },
        {
            "id": "P-158-4",
            "sourceId": "S-003",
            "docNo": "海关总署公告2025年第158号",
            "article": "第四条",
            "title": "加工增值率法定计算公式与三项价格口径",
            "effectiveDate": "2025-12-18",
            "confidence": "已确认",
            "tag": "核心公式",
            "summary": "公式：（货物内销价格 − ∑进口料件价格 − ∑境内采购料件价格）÷（∑进口料件价格 + ∑境内采购料件价格）× 100% ≥ 30%。进口料件价格含运抵境内输入地点起卸前运保费；境内采购料件按不含国内增值税的到厂价计算，不含运抵加工厂仓库前运保费；内销与进口料件审价参照海关总署令第 273 号执行。",
            "keywords": ["公式", "内销价格", "进口料件", "境内采购", "不含税", "运保费", "273号令", "审价"]
        },
        {
            "id": "P-158-5",
            "sourceId": "S-003",
            "docNo": "海关总署公告2025年第158号",
            "article": "第五条",
            "title": "上下游备案企业的增值部分可以累计计算",
            "effectiveDate": "2025-12-18",
            "confidence": "已确认",
            "tag": "累计计算",
            "summary": "海南自贸港海关特殊监管区域、保税监管场所内的企业以及从事加工贸易的企业保税进口的货物，在岛内经过生产工序上下游不同的备案企业加工制造产生增值的，增值部分可以累计计算。累计公式：（货物内销价格 − ∑参与累计企业进口料件价格 − ∑参与累计企业境内采购料件价格）÷（∑参与累计企业进口料件价格 + ∑参与累计企业境内采购料件价格）× 100% ≥ 30%。",
            "keywords": ["累计", "上下游", "保税", "加工贸易", "累计编号"]
        },
        {
            "id": "P-158-7",
            "sourceId": "S-003",
            "docNo": "海关总署公告2025年第158号",
            "article": "第七条、第八条",
            "title": "备案程序、加工增值申报与内销免征进口关税确认编号",
            "effectiveDate": "2025-12-18",
            "confidence": "已确认",
            "tag": "备案与申报",
            "summary": "首次申请享受政策的，向海南省商务厅指定单位提交申请，经市县初核、省商务厅会同省内相关单位审核同意，经海口海关评估符合监管条件后，通过省公共信息服务平台向海关备案（含企业、料件及制成品、加工工艺、参与累计的上下游企业信息）。货物进入内地前，备案企业应办理加工增值申报并对申报数据的真实、准确、完整负责；达到或超过 30% 的，海关系统自动生成内销免征进口关税确认编号，企业凭此办理进口申报纳税手续。",
            "keywords": ["备案", "确认编号", "确认码", "申报", "商务厅", "海口海关评估"]
        },
        {
            "id": "P-158-11",
            "sourceId": "S-003",
            "docNo": "海关总署公告2025年第158号",
            "article": "第十一条",
            "title": "达到 30% 仍不免征进口关税的情形",
            "effectiveDate": "2025-12-18",
            "confidence": "已确认",
            "tag": "排除红线",
            "summary": "加工增值达到或超过 30% 的货物内销时，有下列情形之一的不免征进口关税：（一）进口料件或其加工后制成品涉及关税配额管理、贸易救济措施、中止关税减让义务、加征关税措施或为征收报复性关税而实施的加征关税措施（加征关税均获排除的除外）；（二）仅经过掺混（含掺水、稀释等）、粘贴标签、更换包装、分拆、组合包装、削尖、去壳、简单研磨或简单切割等一种或多种微小加工或处理的，微小加工由海南省商务厅会同省内相关单位认定；（三）其他按有关规定应当征收进口关税的。",
            "keywords": ["微小加工", "贴标", "换包装", "排除", "不免税", "废止"]
        },
        {
            "id": "P-HK-6",
            "sourceId": "S-004",
            "docNo": "海口海关公告〔2025〕6号",
            "article": "实施要求全文要点",
            "title": "专用账册备案、确认码/累计码与单耗核销",
            "effectiveDate": "2025-12-18",
            "confidence": "基本确认",
            "tag": "海口海关实操",
            "summary": "企业向海南省商务厅指定单位申请、经市县初核与省级审核后通过“单一窗口”向海关备案并建专用账册。单家企业保税料件加工增值不足 30% 但上下游备案企业开展联合保税加工累计的，上游企业可申请“累计码”随账册结转至下游累计核算。外币按申报纳税当日海关计征汇率折算。",
            "keywords": ["累计码", "联合加工", "上下游", "专用账册", "单一窗口", "汇率", "单耗"]
        },
        {
            "id": "P-HN-34",
            "sourceId": "S-016",
            "docNo": "琼府办〔2025〕34号",
            "article": "海南自产货物认定暂行办法",
            "title": "经认定的海南自产货物可从境内料件中扣除（计入增值）",
            "effectiveDate": "2025-12-18",
            "confidence": "基本确认",
            "tag": "封关红利优化",
            "summary": "加工增值备案企业采购《经认定的海南自产货物企业（货物）名录》内的货物，计算加工增值率时可从“境内采购料件价格”中扣除该海南自产货物价值（相当于计入增值部分）。企业经单一窗口申报，公示 3 个工作日后获取“海南自产货物认定码”。",
            "keywords": ["海南自产", "自产货物", "扣除", "认定码", "名录", "凑30%"]
        },
        {
            "id": "P-12-ALL",
            "sourceId": "S-001",
            "docNo": "财关税〔2025〕12号",
            "article": "第一条至第五条",
            "title": "一线、二线及岛内流通税收政策（含未达标补税口径）",
            "effectiveDate": "2025-12-18",
            "confidence": "基本确认",
            "tag": "封关税收总纲",
            "summary": "第一条：享惠主体进口征税商品目录以外的货物，免征进口关税、进口环节增值税和消费税（“零关税”）。第二条：“零关税”货物及其加工制成品经“二线”进入内地，按进口料件补缴进口关税、进口环节增值税和消费税。第三条：鼓励类产业企业生产的含进口料件在海南加工增值超过 30%（含）的货物，经“二线”进入内地免征进口关税，照章征收进口环节增值税和消费税。第五条：涉及四类措施的，进入内地时按第二条补缴并执行四类措施。",
            "keywords": ["财关税12号", "一线", "二线", "补税", "零关税", "四类措施"]
        },
        {
            "id": "P-13-LIST",
            "sourceId": "S-002",
            "docNo": "财关税〔2025〕13号",
            "article": "附件1《进口征税商品清单》",
            "title": "进口征税商品清单（2,323 个编码，清单外一线“零关税”）",
            "effectiveDate": "2025-12-18",
            "confidence": "基本确认",
            "tag": "征税目录",
            "summary": "封关后实行“负面清单”管理，约 6600 个税目（占比约 74%）不在征税目录内、享惠主体一线进口免税；本工具离线收录附件 1 全部 2,323 个 8 位编码，可查询是否在一线征税目录内。",
            "keywords": ["13号文", "2323", "征税清单", "HS编码", "负面清单"]
        },
        {
            "id": "P-83-FOUR",
            "sourceId": "S-014",
            "docNo": "海关总署等六部门公告2025年第83号",
            "article": "四类措施专用账册与内销约束",
            "title": "关税配额、贸易救济等四类措施商品不得混用且受内销限制",
            "effectiveDate": "2025-06-10",
            "confidence": "基本确认",
            "tag": "四类措施拦截",
            "summary": "四类措施包括：关税配额（小麦/玉米/大米/棉花/食糖/羊毛/毛条/化肥）、贸易救济（反倾销/反补贴/保障措施）、中止减让加征、报复性加征。保税进口须设专用账册，不得流转至普通账册；未经保税流转的成品内销须按全部保税进口料件征税并执行四类措施；经保税流转的不得内销仅可出口。",
            "keywords": ["四类措施", "关税配额", "反倾销", "保障措施", "专用账册", "83号公告"]
        },
        {
            "id": "P-159-L2",
            "sourceId": "S-005",
            "docNo": "海关总署公告2025年第159号",
            "article": "第二条、第三条",
            "title": "二线通道分流：三类监管货物 vs 非海关监管国内流通",
            "effectiveDate": "2025-12-18",
            "confidence": "基本确认",
            "tag": "二线通关路径",
            "summary": "仅三类货物须经 10 个“二线口岸”海关监管通道申报：①“零关税”货物及其加工制成品；②享受加工增值免关税政策的保税货物；③放宽贸易管理措施货物及其加工制成品。其余已完税或纯国内流通货物无需经二线监管通道，按国内流通办理。",
            "keywords": ["159号公告", "二线口岸", "监管通道", "三类货物", "国内流通"]
        },
        {
            "id": "P-HK-4",
            "sourceId": "S-015",
            "docNo": "海口海关公告〔2025〕4号",
            "article": "分批出岛、集中申报",
            "title": "AEO 及白名单企业可享“分批出岛、集中申报”便利",
            "effectiveDate": "2025-12-18",
            "confidence": "基本确认",
            "tag": "通关便利化",
            "summary": "符合条件的高级认证企业（AEO）或“白名单”企业，经二线口岸向内地运送加工增值免关税货物等，可先分批办理实际出岛手续，再于次月 25 日前集中办理报关和纳税手续，",
            "keywords": ["分批出岛", "集中申报", "AEO", "次月25日", "海口海关4号"]
        },
        {
            "id": "P-227-CAT",
            "sourceId": "S-009",
            "docNo": "发改区域规〔2024〕227号",
            "article": "鼓励类产业目录（2024年本）",
            "title": "鼓励类产业双层目录结构（含海南新增 14 大类 176 条）",
            "effectiveDate": "2024-03-01",
            "confidence": "基本确认",
            "tag": "产业门槛",
            "summary": "包含全国性鼓励类目录（产业结构调整指导目录 + 鼓励外商投资产业目录）及海南自贸港地区性新增目录（14 大类 176 条，覆盖热带特色高效农业深加工、医药健康、高新技术、新材料、珠宝加工、食品制造等）。边界争议可提请海南省发改委认定。",
            "keywords": ["鼓励类产业目录", "176条", "2024年本", "发改委"]
        },
        {
            "id": "P-CIT-15",
            "sourceId": "WEB-CIT",
            "docNo": "财税〔2020〕31号、财税〔2025〕3号",
            "article": "鼓励类产业企业减按 15% 征收企业所得税",
            "title": "海南鼓励类产业企业 15% 企业所得税（延续至 2027 年底）",
            "effectiveDate": "2025-01-01",
            "confidence": "基本确认",
            "tag": "所得税优惠",
            "summary": "注册在海南自由贸易港并实质性运营的鼓励类产业企业，减按 15% 的税率征收企业所得税；财税〔2025〕3号将该政策延续执行至 2027 年 12 月 31 日。享受条件包括实质性运营及主营业务收入占比等要求，具体以国家税务总局海南省税务局公告为准。本工具中该项为可选测算项，默认不计入。",
            "keywords": ["15%", "企业所得税", "实质性运营", "鼓励类", "财税31号"]
        },
        {
            "id": "P-TAXBASE",
            "sourceId": "S-001/S-003",
            "docNo": "财关税〔2025〕12号第二条；158号公告第四条",
            "article": "进口环节增值税、消费税的计税基础（待书面确认）",
            "title": "达标后进口环节增值税、消费税以什么为计税基础",
            "effectiveDate": "2025-12-18",
            "confidence": "待核（缺口 G-009）",
            "tag": "计税基础",
            "summary": "158 号公告只规定“照章征收进口环节增值税和消费税”，未单列计税基础。12 号文第二条对“零关税”货物及其加工制成品进入内地规定“按进口料件补缴”；158 号公告第四条援引的《海关确定内销保税货物计税价格办法》对保税料件制成品内销亦以料件价格为基础。本工具默认按进口料件计算，并提供以制成品内销价格计算的对照口径。两种口径下的进口环节增值税对一般纳税人均可抵扣，不影响关税收益结论；正式申报前请向海口海关书面确认。",
            "keywords": ["计税基础", "进口料件", "制成品", "G-009", "增值税"]
        },
        {
            "id": "P-MEDIA-RMRB",
            "sourceId": "C-RMRB",
            "docNo": "人民日报 2025-12-04 第02版（媒体个案口径，非A级法条）",
            "article": "《从一张免税单看海南自贸港建设》",
            "title": "消耗性风味辅料（如腌制用葱姜蒜）不计入料件成本的个案口径",
            "effectiveDate": "2025-12-04",
            "confidence": "媒体个案参考(C级)",
            "tag": "个案参考",
            "summary": "报道称经海关与企业多轮研讨，加工中必然消耗、不增加成品重量但提升风味的投入（如腌制牛肉用的葱姜蒜），不计入料件成本，视同水电、人工一类的增值投入。注意：此为个案报道口径，企业实操前须经主管海关单耗备案确认。",
            "keywords": ["葱姜蒜", "风味辅料", "牛肉干", "人民日报", "单耗"]
        }
    ]

    # 9. 内置鼓励类产业代表分类（供表单快捷选择）
    encouraged_industries = [
        {"code": "TBD-00", "name": "待确认是否属于鼓励类产业目录", "source": "需对照《海南自由贸易港鼓励类产业目录（2024年本）》确认"},
        {"code": "HN-AGR-01", "name": "热带特色高效农业及农产品精深加工（牛肉/椰制品/咖啡/水产）", "source": "发改区域规〔2024〕227号 海南新增目录"},
        {"code": "HN-MED-02", "name": "生物医药、现代中药、海洋生物制品及高端医疗器械制造", "source": "发改区域规〔2024〕227号 海南新增目录"},
        {"code": "HN-JEW-03", "name": "珍珠、钻石、宝玉石及贵金属精深加工与设计制造", "source": "发改区域规〔2024〕227号 海南新增目录"},
        {"code": "HN-ELE-04", "name": "集成电路、电子元器件、智能终端及新能源装备制造", "source": "全国性鼓励类目录 / 海南新增目录"},
        {"code": "HN-MAT-05", "name": "绿色石化新材料、生物降解材料及高端精细化工", "source": "发改区域规〔2024〕227号"},
        {"code": "NON-ENC-00", "name": "不属于鼓励类产业目录（如普通商贸）", "source": "不满足 158 号公告第三条"}
    ]

    # 10. 10个二线口岸清单
    second_line_ports = [
        {"name": "海口港（秀英/马村）", "type": "海港", "region": "海口/澄迈"},
        {"name": "洋浦港", "type": "海港（核心枢纽）", "region": "儋州洋浦"},
        {"name": "八所港", "type": "海港", "region": "东方"},
        {"name": "三亚港", "type": "海港", "region": "三亚"},
        {"name": "清澜港", "type": "海港", "region": "文昌"},
        {"name": "海口新海港", "type": "滚装客货港", "region": "海口"},
        {"name": "海口南港", "type": "铁路轮渡港", "region": "海口"},
        {"name": "海口美兰国际机场", "type": "空港", "region": "海口"},
        {"name": "三亚凤凰国际机场", "type": "空港", "region": "三亚"},
        {"name": "琼海博鳌国际机场", "type": "空港", "region": "琼海"}
    ]

    # 11. 预设基准用例（官方练习表 P1-P4 + 虚构企业全场景演示集 D1-D6）
    preset_scenarios = [
        {
            "id": "P1",
            "group": "official",
            "badge": "官方练习 P1",
            "tagType": "success",
            "name": "P1 牛肉干原案例",
            "dataLabel": "官方配套数据包（红焱食品企业负责人举例，非真实成交）",
            "companyName": "海南红焱食品有限公司（人民日报案例练习数据）",
            "productName": "深加工风干牛肉干",
            "industryCode": "HN-AGR-01",
            "hsCode": "0202300000",
            "currency": "CNY",
            "fxRate": "1",
            "unitMode": "wan",
            "importItems": [
                {"name": "阿根廷进口冻去骨牛肉（含运保费）", "hsCode": "02023000", "amount": "35.6", "materialType": "bonded", "dutyRate": "12", "vatRate": "9", "consRate": "0"}
            ],
            "domesticItems": [],
            "hainanSelfProducedAmount": "0",
            "salesPrice": "50",
            "finishedVatRate": "13",
            "finishedConsRate": "0",
            "compliance": {
                "isEncouraged": True,
                "isIndependentLegal": True,
                "isFiledAndErp": True,
                "isSubstantialProcessing": True,
                "processingDesc": "解冻、分割、秘制腌制、低温烘烤、真空灭菌包装（实质性食品深加工）",
                "isFourMeasures": False,
                "isInfoComplete": True,
                "isAeo": False
            },
            "chain": {"enabled": False, "upstreamImport": "0", "upstreamDomestic": "0", "upstreamTransfer": "0"},
            "note": "官方练习表 P1：进口料件 35.6 万元，境内采购按 0 计（原文未披露），内销 50 万元，理论增值率 40.45%，关税率 12%，免征进口关税约 4.27 万元（与报道近 4.3 万元吻合）。"
        },
        {
            "id": "P2",
            "group": "official",
            "badge": "官方练习 P2",
            "tagType": "success",
            "name": "P2 临界值：恰好 30%",
            "dataLabel": "官方配套数据包推导用例",
            "companyName": "海南红焱食品有限公司（官方推导临界测试）",
            "productName": "深加工风干牛肉干（临界测算批）",
            "industryCode": "HN-AGR-01",
            "hsCode": "0202300000",
            "currency": "CNY",
            "fxRate": "1",
            "unitMode": "wan",
            "importItems": [
                {"name": "阿根廷进口冻去骨牛肉", "hsCode": "02023000", "amount": "35.6", "materialType": "bonded", "dutyRate": "12", "vatRate": "9", "consRate": "0"}
            ],
            "domesticItems": [],
            "hainanSelfProducedAmount": "0",
            "salesPrice": "46.28",
            "finishedVatRate": "13",
            "finishedConsRate": "0",
            "compliance": {
                "isEncouraged": True,
                "isIndependentLegal": True,
                "isFiledAndErp": True,
                "isSubstantialProcessing": True,
                "processingDesc": "深度腌制与烘焙加工",
                "isFourMeasures": False,
                "isInfoComplete": True,
                "isAeo": False
            },
            "chain": {"enabled": False, "upstreamImport": "0", "upstreamDomestic": "0", "upstreamTransfer": "0"},
            "note": "官方练习表 P2：35.6 × 1.3 = 46.28 万元，精确增值率恰好等于 0.300000（30.00%），依法应判达标。"
        },
        {
            "id": "P3",
            "group": "official",
            "badge": "官方练习 P3",
            "tagType": "danger",
            "name": "P3 临界值：差 0.01 万元",
            "dataLabel": "官方配套数据包临界拦截用例",
            "companyName": "海南红焱食品有限公司（官方临界拦截测试）",
            "productName": "深加工风干牛肉干（差 0.01 万批）",
            "industryCode": "HN-AGR-01",
            "hsCode": "0202300000",
            "currency": "CNY",
            "fxRate": "1",
            "unitMode": "wan",
            "importItems": [
                {"name": "阿根廷进口冻去骨牛肉", "hsCode": "02023000", "amount": "35.6", "materialType": "bonded", "dutyRate": "12", "vatRate": "9", "consRate": "0"}
            ],
            "domesticItems": [],
            "hainanSelfProducedAmount": "0",
            "salesPrice": "46.27",
            "finishedVatRate": "13",
            "finishedConsRate": "0",
            "compliance": {
                "isEncouraged": True,
                "isIndependentLegal": True,
                "isFiledAndErp": True,
                "isSubstantialProcessing": True,
                "processingDesc": "深度腌制与烘焙加工",
                "isFourMeasures": False,
                "isInfoComplete": True,
                "isAeo": False
            },
            "chain": {"enabled": False, "upstreamImport": "0", "upstreamDomestic": "0", "upstreamTransfer": "0"},
            "note": "官方练习表 P3：仅比 P2 少 0.01 万元（100 元），未舍入的精确增值率约 29.9719%，低于 30%，应判不达标；提价缺口恰好 0.01 万元。不能先把比例四舍五入再判定。"
        },
        {
            "id": "P4",
            "group": "official",
            "badge": "官方练习 P4",
            "tagType": "warning",
            "name": "P4 计入境内采购 5 万元",
            "dataLabel": "官方配套数据包推导用例",
            "companyName": "海南红焱食品有限公司（境内料件计入测试）",
            "productName": "深加工风干牛肉干（含境内辅料包材）",
            "industryCode": "HN-AGR-01",
            "hsCode": "0202300000",
            "currency": "CNY",
            "fxRate": "1",
            "unitMode": "wan",
            "importItems": [
                {"name": "阿根廷进口冻去骨牛肉", "hsCode": "02023000", "amount": "35.6", "materialType": "bonded", "dutyRate": "12", "vatRate": "9", "consRate": "0"}
            ],
            "domesticItems": [
                {"name": "内地采购调味料与复合包装袋（不含税到厂价）", "amount": "5", "isTaxIncluded": False, "vatRate": "13", "isHainanSelfProduced": False}
            ],
            "hainanSelfProducedAmount": "0",
            "salesPrice": "50",
            "finishedVatRate": "13",
            "finishedConsRate": "0",
            "compliance": {
                "isEncouraged": True,
                "isIndependentLegal": True,
                "isFiledAndErp": True,
                "isSubstantialProcessing": True,
                "processingDesc": "深度腌制与烘焙加工",
                "isFourMeasures": False,
                "isInfoComplete": True,
                "isAeo": False
            },
            "chain": {"enabled": False, "upstreamImport": "0", "upstreamDomestic": "0", "upstreamTransfer": "0"},
            "note": "官方练习表 P4：加入 5 万元非海南自产境内采购料件后，分子减 5、分母加 5（变为 40.6 万），增值率降至 23.15%，不达标。若这 5 万元是经认定的海南自产货物，可从境内料件中扣除。"
        },
        {
            "id": "D1",
            "group": "demo",
            "badge": "虚构演示 D1",
            "tagType": "success",
            "name": "D1 冷萃咖啡液：自产货物扣除后达标",
            "dataLabel": "虚构数据 / 演示企业（91460000DEMO000001）",
            "companyName": "海南琼岛热风食品科技演示有限公司（虚构数据）",
            "productName": "精品冷萃浓缩咖啡液（瓶装礼盒）",
            "industryCode": "HN-AGR-01",
            "hsCode": "0901210000",
            "currency": "CNY",
            "fxRate": "1",
            "unitMode": "wan",
            "importItems": [
                {"name": "埃塞俄比亚进口已焙炒咖啡豆（含运保费，零关税/保税）", "hsCode": "09012100", "amount": "62.00", "materialType": "bonded", "dutyRate": "15", "vatRate": "13", "consRate": "0"},
                {"name": "德国进口食品级锁鲜氮气阀（不含税CIF）", "hsCode": "84818040", "amount": "6.00", "materialType": "zero_tariff", "dutyRate": "7", "vatRate": "13", "consRate": "0"}
            ],
            "domesticItems": [
                {"name": "内地采购铝箔礼盒与玻璃瓶（不含税到厂价）", "amount": "14.00", "isTaxIncluded": False, "vatRate": "13", "isHainanSelfProduced": False},
                {"name": "经认定海南自产椰子糖浆（琼府办34号名录，可扣除）", "amount": "8.00", "isTaxIncluded": False, "vatRate": "9", "isHainanSelfProduced": True}
            ],
            "hainanSelfProducedAmount": "8.00",
            "salesPrice": "116.00",
            "finishedVatRate": "13",
            "finishedConsRate": "0",
            "compliance": {
                "isEncouraged": True,
                "isIndependentLegal": True,
                "isFiledAndErp": True,
                "isSubstantialProcessing": True,
                "processingDesc": "二次拼配、精密研磨、低温冷萃萃取、UHT无菌灌装与充氮封口",
                "isFourMeasures": False,
                "isInfoComplete": True,
                "isAeo": True
            },
            "chain": {"enabled": False, "upstreamImport": "0", "upstreamDomestic": "0", "upstreamTransfer": "0"},
            "note": "虚构数据演示：综合运用多料件 + 海南自产椰子糖浆 8 万元扣除（分母由 90 万降至 82 万），增值率由 28.89% 升至 41.46%；单批可免征进口关税 9.72 万元。"
        },
        {
            "id": "D2",
            "group": "demo",
            "badge": "虚构演示 D2",
            "tagType": "warning",
            "name": "D2 胶原蛋白肽：差 3.2 个百分点",
            "dataLabel": "虚构数据 / 演示企业（91460000DEMO000002）",
            "companyName": "海南崖州海洋生物制造演示有限公司（虚构数据）",
            "productName": "深海胶原蛋白肽固体饮料",
            "industryCode": "HN-MED-02",
            "hsCode": "3504009000",
            "currency": "CNY",
            "fxRate": "1",
            "unitMode": "wan",
            "importItems": [
                {"name": "挪威进口深海鳕鱼皮原料（含运保费）", "hsCode": "03057200", "amount": "80.00", "materialType": "bonded", "dutyRate": "10", "vatRate": "9", "consRate": "0"}
            ],
            "domesticItems": [
                {"name": "内地采购麦芽糊精与维C辅料（含13%增值税发票22.6万→不含税20万）", "amount": "20.00", "isTaxIncluded": False, "vatRate": "13", "isHainanSelfProduced": False}
            ],
            "hainanSelfProducedAmount": "0",
            "salesPrice": "126.80",
            "finishedVatRate": "13",
            "finishedConsRate": "0",
            "compliance": {
                "isEncouraged": True,
                "isIndependentLegal": True,
                "isFiledAndErp": True,
                "isSubstantialProcessing": True,
                "processingDesc": "定向生物酶解、超滤膜分离提纯、喷雾干燥造粒",
                "isFourMeasures": False,
                "isInfoComplete": True,
                "isAeo": False
            },
            "chain": {"enabled": False, "upstreamImport": "0", "upstreamDomestic": "0", "upstreamTransfer": "0"},
            "note": "虚构数据演示：当前增值率 26.80%（距 30% 差 3.20 个百分点）。若将约 2.47 万元内地辅料改为采购经认定的海南自产货物，可在不调价的情况下达标。"
        },
        {
            "id": "D3",
            "group": "demo",
            "badge": "虚构演示 D3",
            "tagType": "info",
            "name": "D3 珍珠饰品：上下游累计计算",
            "dataLabel": "虚构数据 / 演示企业（91460000DEMO000003）",
            "companyName": "海南洋浦海珍供应链演示有限公司（下游备案厂·虚构数据）",
            "productName": "高端海蓝珍珠镶嵌饰品",
            "industryCode": "HN-JEW-03",
            "hsCode": "7101229000",
            "currency": "CNY",
            "fxRate": "1",
            "unitMode": "wan",
            "importItems": [
                {"name": "上游企业保税进口海水珍珠原珠（经累计结转）", "fromUpstream": True, "hsCode": "71012190", "amount": "100.00", "materialType": "bonded", "dutyRate": "21", "vatRate": "13", "consRate": "0"}
            ],
            "domesticItems": [
                {"name": "本厂采购18K金托与微镶辅料（不含税）", "amount": "20.00", "isTaxIncluded": False, "vatRate": "13", "isHainanSelfProduced": False}
            ],
            "hainanSelfProducedAmount": "0",
            "salesPrice": "168.75",
            "finishedVatRate": "13",
            "finishedConsRate": "0",
            "compliance": {
                "isEncouraged": True,
                "isIndependentLegal": True,
                "isFiledAndErp": True,
                "isSubstantialProcessing": True,
                "processingDesc": "上游分选漂白打孔（累计码结转）+ 下游精工微镶成型与抛光",
                "isFourMeasures": False,
                "isInfoComplete": True,
                "isAeo": True
            },
            "chain": {
                "enabled": True,
                "upstreamName": "海南洋浦珍珠初加工演示厂（上游备案企业·虚构数据）",
                "upstreamImport": "100.00",
                "upstreamDomestic": "5.00",
                "upstreamTransfer": "123.00"
            },
            "note": "虚构数据演示：上游厂单厂增值仅 17.14%，下游厂单厂增值仅 18.01%，均不足 30%；按 158 号公告第五条累计计算后增值率为 35.00%，可免征进口关税 21 万元。"
        },
        {
            "id": "D4",
            "group": "demo",
            "badge": "虚构演示 D4",
            "tagType": "danger",
            "name": "D4 护肤霜：仅分装贴标（微小加工）",
            "dataLabel": "虚构数据 / 合规反面教材（91460000DEMO000004）",
            "companyName": "海南海口优品分装演示有限公司（虚构数据）",
            "productName": "礼盒装法国进口高档护肤霜（仅分装贴标）",
            "industryCode": "HN-MAT-05",
            "hsCode": "3304990000",
            "currency": "CNY",
            "fxRate": "1",
            "unitMode": "wan",
            "importItems": [
                {"name": "法国进口大桶装成品护肤霜（含运保费）", "hsCode": "33049900", "amount": "50.00", "materialType": "bonded", "dutyRate": "1", "vatRate": "13", "consRate": "15"}
            ],
            "domesticItems": [
                {"name": "定制中文礼盒与防伪贴标（不含税）", "amount": "6.00", "isTaxIncluded": False, "vatRate": "13", "isHainanSelfProduced": False}
            ],
            "hainanSelfProducedAmount": "0",
            "salesPrice": "79.52",
            "finishedVatRate": "13",
            "finishedConsRate": "15",
            "compliance": {
                "isEncouraged": True,
                "isIndependentLegal": True,
                "isFiledAndErp": True,
                "isSubstantialProcessing": False,
                "processingDesc": "仅分拆为小瓶、粘贴中文标签、装入礼盒（属于微小加工）",
                "isFourMeasures": False,
                "isInfoComplete": True,
                "isAeo": False
            },
            "chain": {"enabled": False, "upstreamImport": "0", "upstreamDomestic": "0", "upstreamTransfer": "0"},
            "note": "演示“达到 30% ≠ 一定免税”：虽然数学增值率高达 42.00%，但加工工艺仅属微小加工，触发 158 号公告排除条款，比例条件满足，但属于第十一条规定的微小加工，不免征进口关税。"
        },
        {
            "id": "D5",
            "group": "demo",
            "badge": "虚构演示 D5",
            "tagType": "danger",
            "name": "D5 小麦粉：涉及关税配额",
            "dataLabel": "虚构数据 / 四类措施反面教材（91460000DEMO000005）",
            "companyName": "海南琼北粮油食品演示有限公司（虚构数据）",
            "productName": "特制高筋烘焙预拌粉",
            "industryCode": "HN-AGR-01",
            "hsCode": "1001990000",
            "currency": "CNY",
            "fxRate": "1",
            "unitMode": "wan",
            "importItems": [
                {"name": "进口非种用小麦（配额外65% / 关税配额管理）", "hsCode": "10019900", "amount": "40.00", "materialType": "bonded", "dutyRate": "65", "vatRate": "9", "consRate": "0"}
            ],
            "domesticItems": [
                {"name": "内地采购烘焙改良剂与包装（不含税）", "amount": "10.00", "isTaxIncluded": False, "vatRate": "13", "isHainanSelfProduced": False}
            ],
            "hainanSelfProducedAmount": "0",
            "salesPrice": "68.00",
            "finishedVatRate": "9",
            "finishedConsRate": "0",
            "compliance": {
                "isEncouraged": True,
                "isIndependentLegal": True,
                "isFiledAndErp": True,
                "isSubstantialProcessing": True,
                "processingDesc": "研磨制粉、配比复配、杀菌包装",
                "isFourMeasures": True,
                "isInfoComplete": True,
                "isAeo": False
            },
            "chain": {"enabled": False, "upstreamImport": "0", "upstreamDomestic": "0", "upstreamTransfer": "0"},
            "note": "演示四类措施红线：虽然加工增值率达 36.00%，但核心原料小麦（10019900）属于海关总署等六部门 2025 年第 83 号公告及 12 号文第五条规定的关税配额商品（四类措施），进入内地时按进口料件补缴并执行四类措施。"
        },
        {
            "id": "D6",
            "group": "official",
            "badge": "公开报道 D6",
            "tagType": "neutral",
            "name": "D6 椰浆粉：缺少内销价格",
            "dataLabel": "官方数据包真实报道反例（中国新闻网 2026-06-17）",
            "companyName": "海南臻格食品有限责任公司（公开报道资料不足对照）",
            "productName": "热带椰浆粉（135吨原料批次）",
            "industryCode": "HN-AGR-01",
            "hsCode": "2008199900",
            "currency": "CNY",
            "fxRate": "1",
            "unitMode": "wan",
            "importItems": [
                {"name": "进口椰肉原料（135吨，报道约129.6万元）", "hsCode": "08011990", "amount": "129.6", "materialType": "bonded", "dutyRate": "5", "vatRate": "9", "consRate": "0"}
            ],
            "domesticItems": [],
            "hainanSelfProducedAmount": "0",
            "salesPrice": "",
            "finishedVatRate": "13",
            "finishedConsRate": "0",
            "compliance": {
                "isEncouraged": True,
                "isIndependentLegal": True,
                "isFiledAndErp": True,
                "isSubstantialProcessing": True,
                "processingDesc": "椰肉压榨、调配、喷雾干燥制成椰浆粉",
                "isFourMeasures": False,
                "isInfoComplete": False,
                "isAeo": False
            },
            "chain": {"enabled": False, "upstreamImport": "0", "upstreamDomestic": "0", "upstreamTransfer": "0"},
            "note": "复刻官方数据包“资料不够就不能下结论”案例：报道披露进口 129.6 万元、税率 5%，但未披露内销价格及境内采购料件，且 129.6×5%=6.48 万元与报道约 4.4 万元无法印证，因此暂不出具结论。"
        }
    ]

    # 12. 8票批量测算默认演示数据
    batch_sample_rows = [
        {"ticketNo": "DEMO-2026-001", "product": "风干牛肉干(官方P1基准)", "hsCode": "02023000", "importMat": "35.60", "domesticMat": "0.00", "hainanSelf": "0.00", "salesPrice": "50.00", "dutyRate": "12", "vatRate": "9", "consRate": "0", "encouraged": "是", "filed": "是", "substantial": "是", "fourMeasures": "否"},
        {"ticketNo": "DEMO-2026-002", "product": "风干牛肉干(官方P2临界)", "hsCode": "02023000", "importMat": "35.60", "domesticMat": "0.00", "hainanSelf": "0.00", "salesPrice": "46.28", "dutyRate": "12", "vatRate": "9", "consRate": "0", "encouraged": "是", "filed": "是", "substantial": "是", "fourMeasures": "否"},
        {"ticketNo": "DEMO-2026-003", "product": "风干牛肉干(官方P3差100元)", "hsCode": "02023000", "importMat": "35.60", "domesticMat": "0.00", "hainanSelf": "0.00", "salesPrice": "46.27", "dutyRate": "12", "vatRate": "9", "consRate": "0", "encouraged": "是", "filed": "是", "substantial": "是", "fourMeasures": "否"},
        {"ticketNo": "DEMO-2026-004", "product": "冷萃浓缩咖啡液(含自产扣除)", "hsCode": "09012100", "importMat": "68.00", "domesticMat": "22.00", "hainanSelf": "8.00", "salesPrice": "116.00", "dutyRate": "15", "vatRate": "13", "consRate": "0", "encouraged": "是", "filed": "是", "substantial": "是", "fourMeasures": "否"},
        {"ticketNo": "DEMO-2026-005", "product": "深海胶原蛋白肽(高危临界)", "hsCode": "35040090", "importMat": "80.00", "domesticMat": "20.00", "hainanSelf": "0.00", "salesPrice": "126.80", "dutyRate": "10", "vatRate": "13", "consRate": "0", "encouraged": "是", "filed": "是", "substantial": "是", "fourMeasures": "否"},
        {"ticketNo": "DEMO-2026-006", "product": "高端珍珠饰品(单厂不达标)", "hsCode": "71012290", "importMat": "100.00", "domesticMat": "20.00", "hainanSelf": "0.00", "salesPrice": "152.00", "dutyRate": "21", "vatRate": "13", "consRate": "0", "encouraged": "是", "filed": "是", "substantial": "是", "fourMeasures": "否"},
        {"ticketNo": "DEMO-2026-007", "product": "进口高档护肤霜(仅贴标分装)", "hsCode": "33049900", "importMat": "50.00", "domesticMat": "6.00", "hainanSelf": "0.00", "salesPrice": "79.52", "dutyRate": "1", "vatRate": "13", "consRate": "15", "encouraged": "是", "filed": "是", "substantial": "否", "fourMeasures": "否"},
        {"ticketNo": "DEMO-2026-008", "product": "进口小麦预拌粉(关税配额)", "hsCode": "10019900", "importMat": "40.00", "domesticMat": "10.00", "hainanSelf": "0.00", "salesPrice": "68.00", "dutyRate": "65", "vatRate": "9", "consRate": "0", "encouraged": "是", "filed": "是", "substantial": "是", "fourMeasures": "是"}
    ]

    kb = {
        "meta": {
            "version": "2026.12.04-T001-FTP",
            "cutoffDate": "2026-12-03",
            "contestTeam": "登岛海霸王",
            "contestTopic": "T001 这批货卖到内地，能不能免关税？",
            "taxableListCount": len(taxable_compact)
        },
        "taxableList13": taxable_compact,
        "tariff2026Samples": tariff_samples,
        "fourMeasures": four_measures,
        "officialStats": official_stats,
        "mediaCases": media_cases,
        "knownGaps": known_gaps,
        "policyCards": policy_cards_raw.get("cards", []),
        "policyArticles": policy_articles,
        "encouragedIndustries": encouraged_industries,
        "secondLinePorts": second_line_ports,
        "presetScenarios": preset_scenarios,
        "batchSampleRows": batch_sample_rows
    }

    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    js_content = (
        "// 自动从官方配套资料包提取的离线知识库底座（请勿手改，更新请运行 scripts/extract_kb.py）\n"
        "const KB_DATA = " + json.dumps(kb, ensure_ascii=False, separators=(",", ":")) + ";\n"
        "if (typeof module !== 'undefined' && module.exports) { module.exports = KB_DATA; }\n"
        "if (typeof window !== 'undefined') { window.KB_DATA = KB_DATA; }\n"
    )
    OUT_FILE.write_text(js_content, encoding="utf-8")
    print(f"已生成离线知识库: {OUT_FILE} ({len(js_content) / 1024:.1f} KB, 含 {len(taxable_compact)} 条13号文征税清单)")


if __name__ == "__main__":
    main()
