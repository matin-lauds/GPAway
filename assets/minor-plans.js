// Requirements transcribed from the official minor PDFs in docs/.
const minorPlans = [
  {
    name: '会计学（国际会计方向）', source: 'Accounting', credits: '18 学分',
    document: 'Minor-Accounting.pdf', letterGrade: true,
    groups: [
      { title: '必修 · 4 门 · 12 学分', courses: [
        ['ACCT 2200', '会计学原理 I', 3],
        ['ACCT 2210', '会计学原理 II', 3],
        ['ACCT 3210', '中级会计 I', 3],
        ['ACCT 3220', '中级会计 II', 3]
      ] },
      { title: '选修 · 2 门 · 6 学分', slots: 2, slotCredits: 3, note: '在指导下选择 ACCT 3000 或 4000 级课程' }
    ],
    minimum: 'C'
  },
  {
    name: '计算机科学', source: 'Computer Science', credits: '24 学分',
    document: 'Minor-Computer-Science.pdf',
    groups: [
      { title: '必修 · 4 门 · 15 学分', courses: [['CPS 1231', '计算机科学基础', 4], ['CPS 2231', '计算机编程', 4], ['CPS 2232', '数据结构', 4], ['MATH 2110', '离散结构', 3]] },
      { title: '选修 · 3 门 · 9 学分', slots: 3, slotCredits: 3, note: 'CPS 3000 级及以上' }
    ],
    minimum: 'C'
  },
  {
    name: '经济学', source: 'Economics', credits: '18 学分',
    document: 'Minor-Economics.pdf',
    groups: [
      { title: '必修 · 5 门 · 15 学分', courses: [
        ['ECON 1021', '经济学原理 II', 3],
        ['ECON 1020', '经济学原理 I', 3],
        ['ECON 3020', '中级宏观经济学', 3],
        ['ECON 3021', '中级微观经济学', 3],
        ['ECON 3300', '货币与银行学', 3]
      ] },
      { title: '选修 · 1 门 · 3 学分', slots: 1, slotCredits: 3, note: 'ECON 3000 或 4000 级课程' }
    ]
  },
  {
    name: '金融科技', source: 'Fintech', credits: '15 学分',
    document: 'Minor-Fintech.pdf', letterGrade: true,
    groups: [
      { title: '必修 · 4 门 · 12 学分', courses: [
        ['FIN 3310', '基础金融 I', 3],
        ['FIN 3370', '金融科技导论', 3],
        ['FIN 3390', '金融数据分析', 3],
        ['FIN 4400', '金融机器学习', 3]
      ] },
      { title: '必修二选一 · 1 门 · 3 学分', choice: true, courses: [
        ['FIN 4300', '投资与投资组合管理', 3],
        ['FIN 4310', '金融机构与市场', 3]
      ] }
    ],
    minimum: 'C'
  },
  {
    name: '管理科学', source: 'Management', credits: '18 学分',
    document: 'Minor-Management.pdf', letterGrade: true,
    creditNote: '辅修绩点须达到 2.5。MGS 4801 至 MGS 4806 的实习课不计入。',
    groups: [
      { title: '必修 · 3 门 · 9 学分', courses: [
        ['MGS 2030', '管理学原理', 3],
        ['MKT 2500', '营销学原理', 3],
        ['MGS 3032', '组织行为学', 3]
      ] },
      { title: '选修 · 3 门 · 9 学分', slots: 3, slotCredits: 3, note: '管理学 3000 或 4000 级 · 每门 3 学分' }
    ],
    minimum: 'C'
  },
  {
    name: '数学', source: 'Mathematics', credits: '20 学分',
    document: 'Minor-Mathematics.pdf',
    groups: [
      { title: '必修 · 2 门 · 8 学分', courses: [['MATH 2415', '微积分 I', 4], ['MATH 2416', '微积分 II', 4]] },
      { title: '选修 · 12 学分', slots: 4, maxSlots: 12, slotCredits: 3, note: 'MATH 2000 级及以上，其中至少 6 学分为 3000 级及以上' }
    ]
  },
  {
    name: '哲学与宗教', source: 'Philosophy and Religion', credits: '18 学分',
    document: 'Minor-Philosophy-and-Religion.pdf',
    groups: [
      { title: '必修 · 3 门 · 9 学分', courses: [
        ['PHIL 1100', '哲学导论', 3],
        ['REL 1700', '世界宗教导论', 3],
        ['PHIL 4600', '高年级研讨课', 3]
      ] },
      { title: '选修 · 3 门 · 9 学分', choice: true, note: '至少 1 门为 3000 级课程', courses: [
        ['PHIL 2300', '伦理学导论', 3],
        ['PHIL 2502', '形式逻辑', 3],
        ['PHIL 2505', '批判性思维', 3],
        ['PHIL 3307', '法律哲学', 3],
        ['PHIL 3309', '惩罚理论', 3],
        ['PHIL 3314', '医学与医疗伦理', 3],
        ['REL 2700', '东方宗教', 3],
        ['REL 2702', '西方宗教', 3],
        ['ID 1350', '环境伦理学导论', 3],
        ['ID 3313', '正义与人权', 3],
        ['PHIL 4610', '哲学独立研究', 3]
      ] }
    ]
  },
  {
    name: '心理学', source: 'Psychology', credits: '21 学分',
    document: 'Minor-Psychology.pdf',
    creditNote: '至少半数课程须在肯恩大学修读。原件正文列 21 学分，课程清单列选修合计 18–19 学分。',
    groups: [
      { title: '必修先修课 · 1 门 · 3 学分', courses: [['PSY 1000', '心理学通识', 3]] },
      { title: '选修 · 6 门 · 18–19 学分', note: '至少覆盖下列 5 类中的 3 类' },
      { title: '发展心理学', choice: true, courses: [
        ['PSY 2100', '儿童心理学', 3],
        ['PSY 2110', '青少年心理学', 3],
        ['PSY 3110', '毕生发展心理学', 3],
        ['PSY 3120', '成人心理学', 3],
        ['PSY 3130', '老年心理学', 3]
      ] },
      { title: '理论基础', choice: true, courses: [
        ['PSY 3310', '学习心理学', 3],
        ['PSY 3320', '人格理论', 3],
        ['PSY 3360', '动机理论', 3],
        ['PSY 3540', '异常心理学', 3],
        ['PSY 4350', '进化心理学', 3]
      ] },
      { title: '应用领域', choice: true, courses: [
        ['PSY 2000', '专业心理学', 3],
        ['PSY 3200', '心理统计学', 3],
        ['PSY 3300', '研究设计与分析', 3],
        ['PSY 3410', '教育心理学', 3],
        ['PSY 3420', '环境心理学', 3],
        ['PSY 3660', '社区心理学', 3],
        ['PSY 4200', '测试与评估', 3],
        ['PSY 4230', '实验心理学', 4, '仅限心理学主修'],
        ['PSY 4400', '行为分析原理', 3],
        ['PSY 4420', '工业与组织心理学', 3],
        ['PSY 4430', '司法心理学', 3],
        ['PSY 4450', '心理治疗与咨询技术', 3]
      ] },
      { title: '社会与人际研究', choice: true, courses: [
        ['PSY 2630', '偏见与种族主义心理学 I', 3],
        ['PSY 2640', '婚姻与家庭导论', 3],
        ['PSY 3000', '跨文化心理学', 3],
        ['PSY 3340', '女性心理学', 3],
        ['PSY 3630', '社会心理学', 3],
        ['PSY 3650', '理解自己与他人', 3],
        ['PSY 3680', '积极心理学', 3],
        ['PSY 4500', '嘻哈文化心理学', 3],
        ['PSY 4630', '偏见与种族主义心理学 II', 3],
        ['PSY 4640', '婚姻与家庭治疗', 3],
        ['PSRT 1101', '精神康复', 3]
      ] },
      { title: '心智与大脑', choice: true, courses: [
        ['PSY 3330', '意识心理学', 3],
        ['PSY 3370', '注意心理学', 3],
        ['PSY 3380', '艺术心理学', 3],
        ['PSY 4360', '生理心理学', 3],
        ['PSY 4380', '知觉心理学', 3],
        ['PSY 4390', '认知过程', 3],
        ['PSY 4440', '功能神经心理学', 3]
      ] },
      { title: '按主题归类的课程', choice: true, note: '按授课主题确定类别', courses: [
        ['PSY 4313', '游学', 3, '须获教师许可'],
        ['PSY 4960', '专题研究', 3, '须获教师许可'],
        ['PSY 4970', '独立研究', 3, '须获教师许可'],
        ['PSY 3291', '心理学实习', 1],
        ['PSY 3292', '心理学实习', 2],
        ['PSY 3293', '心理学实习', 3]
      ] }
    ],
    minimum: 'C'
  },
  {
    name: '金融学（国际金融方向）', source: 'Finance', credits: '21 学分', minimum: 'C',
    document: 'Minor-Finance.pdf', letterGrade: true,
    groups: [
      { title: '必修 · 6 门 · 18 学分', courses: [
        ['ACCT 2200', '会计学原理 I', 3],
        ['ACCT 2210', '会计学原理 II', 3],
        ['FIN 3310', '基础金融 I', 3],
        ['FIN 3311', '基础金融 II', 3],
        ['FIN 4300', '投资与投资组合管理', 3],
        ['FIN 4310', '金融机构与市场', 3]
      ] },
      { title: '金融学专业选修 · 1 门 · 3 学分', slots: 1, slotCredits: 3, fixedSlotCredits: true, note: '选择 1 门 FIN 专业选修课' },
      { title: '通识先修课', reference: true, note: '经济学原理 I、II 均须完成，另从两门预备微积分中选 1 门。不计入辅修总学分。', courses: [
        ['ECON 1020', '经济学原理 I', 3],
        ['ECON 1021', '经济学原理 II', 3],
        ['MATH 1044', '商业预备微积分', 3],
        ['MATH 1054', '预备微积分', 3]
      ] }
    ]
  },
  {
    name: '市场营销（国际方向）', source: 'Marketing', credits: '18 学分', minimum: 'C',
    document: 'Minor-Marketing.pdf', letterGrade: true,
    creditNote: '辅修绩点须达到 2.5。MKT 4801 至 MKT 4806 的实习课不计入。',
    groups: [
      { title: '基础及必修 · 3 门 · 9 学分', courses: [
        ['MGS 2030', '管理学原理', 3],
        ['MKT 2500', '营销学原理', 3],
        ['MKT 3510', '消费者行为学', 3]
      ] },
      { title: '选修 · 3 门 · 9 学分', slots: 3, slotCredits: 3, fixedSlotCredits: true, note: 'MKT 3000 或 4000 级课程' }
    ]
  },
  {
    name: '传播学', source: 'Communication', credits: '18 学分',
    document: 'Minor-Communication.pdf',
    groups: [
      { title: '必修 · 3 门 · 9 学分', courses: [
        ['ID 2415', '小组沟通', 3],
        ['COMM 3720', '传播与媒体理论', 3],
        ['COMM 3510', '说服传播', 3]
      ] },
      { title: '二选一 · 3 学分', choice: true, courses: [
        ['COMM 2405', '公共演讲', 3],
        ['COMM 2920', '新闻学导论', 3]
      ] },
      { title: '高阶选修 · 2 门 · 6 学分', slots: 2, slotCredits: 3, fixedSlotCredits: true, note: 'COMM 3000 或 4000 级课程' }
    ]
  },
  {
    name: '传播学（社交媒体方向）', source: 'Social Media', credits: '18 学分',
    document: 'Minor-Social-Media.pdf',
    creditNote: '原版文件标注尚待大学课程委员会审批。下列选课数量按原版编号条目列出。',
    groups: [
      { title: '必修 · 1 门 · 3 学分', courses: [['COMM 3533', '社交媒体', 3]] },
      { title: '基础选修 · 三选二 · 6 学分', choice: true, courses: [
        ['COMM 2503', '大众传媒', 3],
        ['COMM 2920', '新闻学导论', 3],
        ['COMM 3660', '公共关系导论', 3]
      ] },
      { title: '方向选修 · 选 3 门 · 9 学分', choice: true, note: '经教师指导，可用其他 COMM 3000 或 4000 级课程替代。', courses: [
        ['COMM 2403', '媒体制作基础', 3],
        ['COMM 3917', '体育新闻写作', 3],
        ['COMM 3920', '网络专题写作', 3],
        ['COMM 3675', '媒体广告', 3],
        ['COMM 3915', '特稿写作', 3],
        ['COMM 4620', '公共关系写作', 3],
        ['COMM 3003', '媒体新闻实务', 3],
        ['COMM 3503', '媒体批评', 3],
        ['COMM 3910', '高级新闻学', 3]
      ] }
    ]
  },
  {
    name: '历史', source: 'History', credits: '18 学分',
    document: 'Minor-History.pdf',
    groups: [
      { title: '必修范围 · 四选二 · 6 学分', choice: true, courses: [
        ['HIST 2060', '世界文明 I', 3],
        ['HIST 2070', '世界文明 II', 3],
        ['HIST 2303', '美国史：至 1877 年', 3],
        ['HIST 2304', '美国史：1877 年至今', 3]
      ] },
      { title: '高阶选修 · 4 门 · 12 学分', slots: 4, slotCredits: 3, fixedSlotCredits: true, note: '在院系指导下选择 HIST 3000 或 4000 级课程' }
    ]
  },
  {
    name: '艺术史', source: 'Art History', credits: '18 学分',
    document: 'Minor-Art-History.pdf',
    groups: [
      { title: '必修 · 2 门 · 6 学分', courses: [
        ['AH 1700', '艺术史：史前至中世纪', 3],
        ['AH 1701', '艺术史：文艺复兴至现代', 3]
      ] },
      { title: '指定选修 · 六选一 · 3 学分', choice: true, courses: [
        ['AH 3730', '古埃及艺术', 3],
        ['AH 3750', '中国艺术', 3],
        ['AH 3751', '日本艺术', 3],
        ['AH 3752', '印度艺术', 3],
        ['AH 3780', '非洲艺术', 3],
        ['AH 3795', '哥伦布到来前的美洲艺术', 3]
      ] },
      { title: '高阶选修 · 3 门 · 9 学分', slots: 3, slotCredits: 3, fixedSlotCredits: true, note: '在院系指导下另选 AH 3000 或 4000 级课程' }
    ]
  },
  {
    name: '英语（国际应用方向）', source: 'English', credits: '18 学分',
    document: 'Minor-English.pdf',
    creditNote: 'ENG 1030 和 ENG 2403 或其同等课程不计入辅修学分。',
    groups: [
      { title: '必修 · 1 门 · 3 学分', courses: [['ENG 2000', '文学写作', 3]] },
      { title: '选修 · 5 门 · 15 学分', slots: 5, slotCredits: 3, note: '在指导下选择文学、语言学、写作或新闻学课程；至少 2 门为 3000 或 4000 级，最多 2 门可从其他院校转入。' },
      { title: '官方选课示例', reference: true, note: '下列课程供选课时参考。', courses: [
        ['ENG 2205', '英国文学 I', 3],
        ['ENG 3010', '剧本创作', 3],
        ['ENG 3030', '商务、专业与技术写作', 3],
        ['ENG 3090', '商务与专业写作', 3],
        ['ENG 3101', '语言学导论', 3],
        ['ENG 3200', '非裔美国文学概览', 3],
        ['ENG 3205', '东方文学', 3],
        ['ENG 3215', '莎士比亚作品概览', 3],
        ['ENG 3222', '电影与文学中的第二次世界大战', 3],
        ['ENG 3232', '女性与文学专题', 4],
        ['ENG 3260', '非洲文学概览', 3],
        ['ENG 3300', '古希腊罗马文学译读', 3],
        ['ENG 3320', '王政复辟时期文学与十八世纪戏剧', 3],
        ['ENG 3360', '两次世界大战之间的美国文学', 3],
        ['ENG 3365', '殖民与后殖民文学及理论', 3],
        ['ENG 3515', '现代戏剧', 3],
        ['ENG 3517', '传记文学', 3],
        ['ENG 3540', '电影中的美国短篇小说', 3],
        ['ENG 3700', '非裔美国女性作家', 3],
        ['ENG 3716', '英国女性作家', 3],
        ['ENG 4090', '职场协作写作', 3],
        ['ENG 4120', '社会中的语言变异', 3],
        ['ENG 4301', '当代加勒比英语女作家', 3],
        ['ENG 4417', '亨利·詹姆斯', 3],
        ['ENG 4430', '易卜生、斯特林堡、契诃夫与萧伯纳', 3],
        ['ENG 462', '艾米莉·狄金森', 3, '编号按原版 PDF 标注'],
        ['ENG 4630', '詹姆斯·乔伊斯（荣誉课程）', 3],
        ['ENG 4806', '出版实习', 6]
      ] }
    ]
  },
  {
    name: '政治学', source: 'Political Science', credits: '21 学分',
    document: 'Minor-Political-Science.pdf',
    groups: [
      { title: '必修 · 2 门 · 6 学分', courses: [
        ['PS 1010', '政治学导论', 3],
        ['PS 2100', '美国政府与政治', 3]
      ] },
      { title: '指定选修 · 二选一 · 3 学分', choice: true, courses: [
        ['PS 2300', '比较政治学导论', 3],
        ['PS 2400', '国际关系导论', 3]
      ] },
      { title: '选修 · 4 门 · 12 学分', slots: 4, slotCredits: 3, fixedSlotCredits: true, note: '在指导下选政治学课程，其中 3 门须为 3000 或 4000 级；经事先批准可含 1 门公共管理课。' }
    ]
  },
  {
    name: '环境（可持续发展科学）', source: 'Sustainability Science', credits: '15 学分',
    document: 'Minor-Sustainability-Science.pdf',
    groups: [
      { title: '基础课 · 三选一 · 3–4 学分', choice: true, courses: [
        ['SUST 1000', '可持续性科学导论', 3],
        ['ENV 1000', '环境科学导论', 3],
        ['ENV 1100', '环境科学基础', 4]
      ] },
      { title: '高阶必修 · 2 门 · 6 学分', courses: [
        ['SUST 3200', '可持续发展中的环境健康与安全', 3],
        ['SUST 3110', '可再生能源', 3]
      ] },
      { title: '高阶选修 · 2 门', slots: 2, note: '经辅修导师批准，从 ID、ENV、ES 或 SUST 课程中选择，原表每门标为 3–4 学分。' },
      { title: '官方推荐选修', reference: true, courses: [
        ['ID 1350', '环境伦理学', 3],
        ['ENV 2500', '仿生设计', 4],
        ['DSN 2500', '仿生设计', 4],
        ['ENV 4961', '独立研究', 1],
        ['ENV 4962', '独立研究', 2],
        ['ENV 4963', '独立研究', 3],
        ['ENV 4964', '独立研究', 4],
        ['ENV 4800', '环境毒理学与人类健康', 4],
        ['ES 3000', '全球气候变化与社会', 3],
        ['ES 3010', '环境与健康数据分析', 4],
        ['ES 3200', '环境与健康地理信息系统', 4],
        ['ES 3360', '空气污染', 4],
        ['ES 4200', '遥感', 4],
        ['SUST 2200', '法律与可持续发展导论', 3],
        ['SUST 3400', '环境工程导论', 4],
        ['SUST 4000', '可持续发展技术', 3],
        ['SUST 4110', '生命周期评估', 3],
        ['SUST 4300', '绿色建筑认证与专业资格备考', 4]
      ] }
    ]
  },
  {
    name: '化学', source: 'Chemistry', credits: '至少 18 学分',
    document: 'Minor-Chemistry.pdf',
    groups: [
      { title: '基础必修 · 2 门 · 8 学分', courses: [
        ['CHEM 1083', '普通化学 I', 4],
        ['CHEM 1084', '普通化学 II', 4]
      ] },
      { title: '指定选修 · 三选一 · 3 学分', choice: true, courses: [
        ['CHEM 2581', '有机化学 I（讲授）', 3],
        ['CHEM 2491', '无机化学', 3],
        ['CHEM 2283', '定量分析', 3]
      ] },
      { title: '高阶选修 · 7–8 学分', slots: 2, maxSlots: 8, note: '选择主修未要求的 CHEM 3000 或 4000 级讲授或实验课程。研究课程最多计 3 学分，辅修合计至少 18 学分。' }
    ]
  },
  {
    name: '生物', source: 'Biology', credits: '15 学分',
    document: 'Minor-Biology.pdf',
    creditNote: '申请辅修前须完成通识课程。本专业学生不可同时修读同一学科的辅修。',
    groups: [
      { title: '必修 · 2 门 · 8 学分', courses: [
        ['BIO 1300', '普通生物学 I', 4],
        ['BIO 1400', '普通生物学 II：进化、生物多样性与生态学', 4]
      ] },
      { title: '生物选修 · 7 学分', slots: 2, maxSlots: 7, note: '经院系导师批准。选修条目要求至少 4 学分为 3000 或 4000 级，总则另列至少 7 个高阶学分。独立研究最多计 3 学分，若选独立研究，其余 4 学分须来自一门高阶实验课。' }
    ]
  },
  {
    name: '生物信息学', source: 'Bioinformatics', credits: '16–17 学分', minimum: 'C',
    document: 'Minor-Bioinformatics.pdf',
    groups: [
      { title: '核心必修 · 3 门 · 10 学分', courses: [
        ['BIO 2910', '生物信息学基础', 3],
        ['BIO 3835', '生物统计学', 3],
        ['BIO 1400', '普通生物学 II：进化、生物多样性与生态学', 4]
      ] },
      { title: '计算基础 · 二选一 · 3–4 学分', choice: true, courses: [
        ['ID 1400', '现代社会中的计算技术', 3],
        ['CPS 1231', '计算机科学基础', 4]
      ] },
      { title: '指定选修 · 六选一 · 3 学分', choice: true, courses: [
        ['BIO 3910', '生命科学实用计算', 3],
        ['BIO 4963', '生物学独立研究', 3],
        ['CSP 3320', 'Python 编程', 3, '编号按原版 PDF 标注'],
        ['TECH 3740', '信息技术数据库管理系统', 3],
        ['CPS 3740', '数据库管理系统', 3],
        ['STME 5120', '生物信息学导论', 3]
      ] },
      { title: '通识先修课', reference: true, note: 'MATH 1054 对温州肯恩大学学生免修。此组不计入辅修总学分。', courses: [
        ['MATH 1054', '预备微积分', 3],
        ['BIO 1300', '普通生物学 I：细胞生物学与遗传学', 4]
      ] },
      { title: '可选参考课程', reference: true, note: '此组不计入辅修总学分。', courses: [
        ['BIO 4961', '生物学独立研究', 1],
        ['BIO 4962', '生物学独立研究', 2],
        ['BIO 4911', '生物学专题', 1],
        ['BIO 4912', '生物学专题', 2],
        ['BIO 4913', '生物学专题', 3],
        ['CPS 4881', '独立研究', 3],
        ['CPS 4882', '独立研究', 3],
        ['CPS 4883', '独立研究', 3],
        ['BIO 3709', '遗传学', 4]
      ] }
    ]
  }
]
