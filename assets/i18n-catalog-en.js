(() => {
  'use strict';

  const MAJOR_EN = {
    finance: 'Finance (International Finance)',
    'industrial-design': 'Industrial Design',
    'interior-design': 'Interior Design',
    architecture: 'Architecture',
    'graphic-design': 'Graphic Design',
    'environmental-science': 'Environmental Science',
    'computer-science': 'Computer Science',
    biology: 'Biology (Cell and Molecular)',
    'data-analytics': 'Mathematical Sciences (Data Analytics)',
    chemistry: 'Chemistry',
    'public-relations': 'Communication (Public Relations)',
    'film-media': 'Communication (Film and Media)',
    psychology: 'Psychology',
    english: 'English (International Studies)',
    entrepreneurship: 'Management (Entrepreneurship)',
    'supply-chain': 'Management (Supply Chain and Information Management)',
    'business-analytics': 'Management (Business Analytics)',
    'global-business': 'Global Business',
    accounting: 'Accounting (International Accounting)',
    economics: 'Economics',
    marketing: 'Marketing (International)'
  };

  const COLLEGE_EN = {
    '商务与公共管理学院': 'College of Business and Public Management',
    '建筑与设计学院': 'College of Architecture and Design',
    '理工学院': 'College of Science, Mathematics and Technology',
    '人文学院': 'College of Liberal Arts'
  };

  const CATEGORY_EN = {
    '通识选修': 'General Education Elective',
    '自由选修': 'Free Elective',
    '专业选修': 'Major Elective',
    '核心必修': 'Major Core',
    '通识课': 'General Education',
    '英语与学术写作': 'English and Academic Writing',
    '沟通与写作': 'Communication and Writing',
    '数学、统计与计算机': 'Mathematics, Statistics, and Computing',
    '经济学': 'Economics',
    '会计与商科核心': 'Accounting and Business Core',
    '金融专业课': 'Finance Core',
    '国情课': 'General Studies',
    '体育课': 'Physical Education',
    '艺术课': 'Arts',
    '必修': 'Required',
    '选修': 'Elective',
    '国情': 'General Studies',
    '体育': 'Physical Education',
    '艺术': 'Arts',
    '温肯': 'Wenzhou-Kean',
    '美肯': 'Kean USA',
    '两校': 'Both Campuses'
  };

  // Official English course names for Wenzhou-Kean Chinese-side courses (synced from assets/guide.js)
  const CHINA_TITLE_EN = {
    '辨与思': 'Arguing and Thinking',
    '我与社会': 'Social Concerns',
    '古与今': 'Approaching History',
    '文化传承与国际化': 'The Inheritance and Internationalization of Chinese Culture',
    '习近平新时代中国特色社会主义思想概论': 'Xi Jinping Thought on Socialism with Chinese Characteristics for a New Era',
    '形势与政策': 'Situation and Policies',
    '国家安全教育': 'National Security Education',
    '汉语一': 'Chinese I',
    '汉语二': 'Chinese II',
    '汉语三': 'Chinese III',
    '汉语四': 'Chinese IV',
    '中国概况一': 'China Panorama I',
    '中国概况二': 'China Panorama II',
    '中国道路与中国模式': "China's Path and China's Model",
    '篮球': 'Beginning Basketball',
    '排球': 'Beginning Volleyball',
    '足球': 'Soccer',
    '网球': 'Tennis',
    '乒乓球': 'Pingpong',
    '瑜伽': 'Yoga',
    '有氧健身操': 'Aerobics',
    '羽毛球': 'Badminton',
    '棒球': 'Baseball',
    '定向运动': 'Orienteering',
    '女子防身术': 'Women Self-Defense Technique',
    '太极拳': 'Tai Chi',
    '跆拳道': 'Taekwondo',
    '极限飞盘': 'Ultimate Frisbee',
    '壁球': 'Squash',
    '体适能': 'Physical Fitness',
    '游泳（男）': 'Swimming (Male)',
    '游泳（女）': 'Swimming (Female)',
    '自由搏击': 'Free Sparring',
    '吉他': 'Guitar (Beginning)',
    '吉他2': 'Guitar (Intermediate)',
    '茶艺': 'Chinese Tea Ceremony (Beginning)',
    '茶艺2': 'Chinese Tea Ceremony (Intermediate)',
    '花艺': 'Floral Design',
    '美妆': 'Beauty Make-up',
    '尤克里里': 'Ukulele',
    '普通话语言表达技巧及实践': 'Mandarin Skills and Practice',
    '播音主持艺术': 'Broadcasting and Hosting Art',
    '形体艺术': 'Aerobic Art',
    '音乐鉴赏': 'Music Appreciation',
    '当代艺术创造': 'Modern Art Creation',
    '创意美术': 'Creative Arts',
    '影视鉴赏': 'Film Appreciation',
    '舞蹈鉴赏': 'Dance Appreciation',
    '基础芭蕾': 'Ballet',
    '基础芭蕾2': 'Ballet (Intermediate)',
    '现代舞': 'Contemporary Dance',
    '戏剧鉴赏': 'Drama Appreciation',
    '导演': 'Directing',
    '摄影': 'Photography',
    '艺术鉴赏（美术馆方向）': 'Art Appreciation (Art Museum)',
    '中国舞蹈史': 'Dance History of China',
    '中国音乐史': 'Music History of China',
    '西方音乐史': 'A History of Western Music',
    '中外美术史': 'Chinese and International Art History',
    '音乐与健康': 'Music and Health',
    'AI影像创作': 'AI Filmmaking',
    '多声部流行音乐演唱': 'Multi-Voice Pop Vocal Performance'
  };

  // Official English names for placeholder and elective rows inside 4-year plans
  const PLACEHOLDER_EN = {
    '通识人文选修': 'General Education Humanities Elective',
    '通识社科选修': 'General Education Social Science Elective',
    '通识社会科学选修': 'General Education Social Science Elective',
    '通识科学选修': 'General Education Science Elective',
    '通识科学实验选修': 'General Education Laboratory Science Elective',
    '通识实验科学选修': 'General Education Laboratory Science Elective',
    '通识数学选修': 'General Education Mathematics Elective',
    '通识选修': 'General Education Elective',
    '自由选修': 'Free Elective',
    '专业选修': 'Major Elective',
    '专业必修': 'Major Required Course',
    '学术口语演讲 I': 'Academic Speaking and Listening I',
    '学术口语演讲 II': 'Academic Speaking and Listening II',
    '学术书面用语 I': 'Academic Writing I',
    '学术书面用语 II': 'Academic Writing II',
    '过渡到肯恩': 'Transition to Kean',
    '研究与技术': 'Research and Technology',
    '口语交流': 'Speech Communication',
    '待选择': 'To Be Selected',
    '或': 'OR',
    '且': 'AND',
    '从后续指定清单选1门': 'Choose 1 course from the list below'
  };

  const TEXT_MAP_EN = {
    // Minor grade requirements
    'GS 2500、4800明确≥C；其余按通则': 'GS 2500 and GS 4800 require at least C; standard policy applies to others',
    '全部≥C': 'Minimum grade C in all courses',
    '单科≥C': 'Minimum grade C per course',
    '单科≥C（除非另列）': 'Minimum grade C per course (unless noted otherwise)',
    '单科≥C，字母评分；辅修GPA≥2.5': 'Minimum grade C per course (letter graded); minor GPA at least 2.5',
    '单科≥C；录取及维持GPA≥2.0': 'Minimum grade C per course; admission and continuation GPA at least 2.0',
    '必修、选修均≥C': 'Minimum grade C in both required and elective courses',
    '必修明确≥C；其余按通则': 'Minimum grade C in required courses; standard policy applies to others',
    '总 GPA≥2.0，辅修必修课 GPA≥2.5': 'Overall GPA at least 2.0; required minor courses GPA at least 2.5',
    '申请GPA≥2.0；课程≥C': 'Application GPA at least 2.0; minimum grade C per course',

    // Wenzhou-Kean minor group titles
    '二选一 · 3 学分': 'Choose 1 of 2 · 3 credits',
    '发展心理学': 'Developmental Psychology',
    '可选参考课程': 'Optional Reference Courses',
    '基础及必修 · 3 门 · 9 学分': 'Foundation and Required · 3 courses · 9 credits',
    '基础必修 · 2 门 · 8 学分': 'Foundation Required · 2 courses · 8 credits',
    '基础课 · 三选一 · 3–4 学分': 'Foundation · Choose 1 of 3 · 3 to 4 credits',
    '基础选修 · 三选二 · 6 学分': 'Foundation Electives · Choose 2 of 3 · 6 credits',
    '官方推荐选修': 'Recommended Electives',
    '官方选课示例': 'Official Sample Courses',
    '应用领域': 'Applied Areas',
    '心智与大脑': 'Mind and Brain',
    '必修 · 1 门 · 3 学分': 'Required · 1 course · 3 credits',
    '必修 · 2 门 · 6 学分': 'Required · 2 courses · 6 credits',
    '必修 · 2 门 · 8 学分': 'Required · 2 courses · 8 credits',
    '必修 · 3 门 · 9 学分': 'Required · 3 courses · 9 credits',
    '必修 · 4 门 · 12 学分': 'Required · 4 courses · 12 credits',
    '必修 · 4 门 · 15 学分': 'Required · 4 courses · 15 credits',
    '必修 · 5 门 · 15 学分': 'Required · 5 courses · 15 credits',
    '必修 · 6 门 · 18 学分': 'Required · 6 courses · 18 credits',
    '必修二选一 · 1 门 · 3 学分': 'Required Choice · Choose 1 of 2 · 3 credits',
    '必修先修课 · 1 门 · 3 学分': 'Required Prerequisite · 1 course · 3 credits',
    '必修范围 · 四选二 · 6 学分': 'Required Pool · Choose 2 of 4 · 6 credits',
    '指定选修 · 三选一 · 3 学分': 'Directed Elective · Choose 1 of 3 · 3 credits',
    '指定选修 · 二选一 · 3 学分': 'Directed Elective · Choose 1 of 2 · 3 credits',
    '指定选修 · 六选一 · 3 学分': 'Directed Elective · Choose 1 of 6 · 3 credits',
    '按主题归类的课程': 'Courses Grouped by Topic',
    '方向选修 · 选 3 门 · 9 学分': 'Track Electives · Choose 3 · 9 credits',
    '核心必修 · 3 门 · 10 学分': 'Core Required · 3 courses · 10 credits',
    '理论基础': 'Theoretical Foundations',
    '生物选修 · 7 学分': 'Biology Electives · 7 credits',
    '社会与人际研究': 'Social and Interpersonal Studies',
    '计算基础 · 二选一 · 3–4 学分': 'Computing Foundation · Choose 1 of 2 · 3 to 4 credits',
    '选修 · 1 门 · 3 学分': 'Elective · 1 course · 3 credits',
    '选修 · 12 学分': 'Electives · 12 credits',
    '选修 · 2 门 · 6 学分': 'Electives · 2 courses · 6 credits',
    '选修 · 3 门 · 9 学分': 'Electives · 3 courses · 9 credits',
    '选修 · 4 门 · 12 学分': 'Electives · 4 courses · 12 credits',
    '选修 · 5 门 · 15 学分': 'Electives · 5 courses · 15 credits',
    '选修 · 6 门 · 18–19 学分': 'Electives · 6 courses · 18 to 19 credits',
    '通识先修课': 'General Education Prerequisites',
    '金融学专业选修 · 1 门 · 3 学分': 'Finance Major Elective · 1 course · 3 credits',
    '高阶必修 · 2 门 · 6 学分': 'Upper-Level Required · 2 courses · 6 credits',
    '高阶选修 · 2 门': 'Upper-Level Electives · 2 courses',
    '高阶选修 · 2 门 · 6 学分': 'Upper-Level Electives · 2 courses · 6 credits',
    '高阶选修 · 3 门 · 9 学分': 'Upper-Level Electives · 3 courses · 9 credits',
    '高阶选修 · 4 门 · 12 学分': 'Upper-Level Electives · 4 courses · 12 credits',
    '高阶选修 · 7–8 学分': 'Upper-Level Electives · 7 to 8 credits',

    // Wenzhou-Kean minor notes
    'COMM 3000 或 4000 级课程': 'COMM 3000 or 4000 level courses',
    'CPS 3000 级及以上': 'CPS 3000 level or above',
    'ECON 3000 或 4000 级课程': 'ECON 3000 or 4000 level courses',
    'MATH 1054 对温州肯恩大学学生免修。此组不计入辅修总学分。': 'MATH 1054 is waived for Wenzhou-Kean University students. This group does not count toward minor total credits.',
    'MATH 2000 级及以上，其中至少 6 学分为 3000 级及以上': 'MATH 2000 level or above, including at least 6 credits at 3000 level or above',
    'MKT 3000 或 4000 级课程': 'MKT 3000 or 4000 level courses',
    '下列课程供选课时参考。': 'The following courses are provided as registration references.',
    '在指导下选择 ACCT 3000 或 4000 级课程': 'Select ACCT 3000 or 4000 level courses with advisor guidance',
    '在指导下选择文学、语言学、写作或新闻学课程；至少 2 门为 3000 或 4000 级，最多 2 门可从其他院校转入。': 'Select literature, linguistics, writing, or journalism courses with advisor guidance; at least 2 must be at 3000 or 4000 level, and at most 2 may transfer from another institution.',
    '在指导下选政治学课程，其中 3 门须为 3000 或 4000 级；经事先批准可含 1 门公共管理课。': 'Select political science courses with advisor guidance, including 3 at 3000 or 4000 level; 1 public administration course may count with prior approval.',
    '在院系指导下另选 AH 3000 或 4000 级课程': 'Select additional AH 3000 or 4000 level courses with department guidance',
    '在院系指导下选择 HIST 3000 或 4000 级课程': 'Select HIST 3000 or 4000 level courses with department guidance',
    '按授课主题确定类别': 'Category determined by course topic',
    '此组不计入辅修总学分。': 'This group does not count toward minor total credits.',
    '管理学 3000 或 4000 级 · 每门 3 学分': 'Management 3000 or 4000 level · 3 credits each',
    '经教师指导，可用其他 COMM 3000 或 4000 级课程替代。': 'May be substituted with another COMM 3000 or 4000 level course with faculty guidance.',
    '经济学原理 I、II 均须完成，另从两门预备微积分中选 1 门。不计入辅修总学分。': 'Complete both Principles of Economics I and II, plus 1 of the 2 precalculus courses. Does not count toward minor total credits.',
    '经辅修导师批准，从 ID、ENV、ES 或 SUST 课程中选择，原表每门标为 3–4 学分。': 'With minor advisor approval, select from ID, ENV, ES, or SUST courses (listed as 3 to 4 credits each).',
    '经院系导师批准。选修条目要求至少 4 学分为 3000 或 4000 级，总则另列至少 7 个高阶学分。独立研究最多计 3 学分，若选独立研究，其余 4 学分须来自一门高阶实验课。': 'With department advisor approval. Electives require at least 4 credits at 3000 or 4000 level (general policy lists 7 upper-level credits). Independent study counts for at most 3 credits, leaving 4 credits from an upper-level laboratory course.',
    '至少 1 门为 3000 级课程': 'At least 1 course must be at 3000 level',
    '至少覆盖下列 5 类中的 3 类': 'Cover at least 3 of the 5 categories below',
    '选择 1 门 FIN 专业选修课': 'Select 1 Finance major elective course',
    '选择主修未要求的 CHEM 3000 或 4000 级讲授或实验课程。研究课程最多计 3 学分，辅修合计至少 18 学分。': 'Select CHEM 3000 or 4000 level lecture or laboratory courses not required by your major. Research counts for at most 3 credits, and the minor totals at least 18 credits.',

    // Wenzhou-Kean minor row notes
    '先修 ECON 1020、ECON 1021、ACCT 2200，以及 MATH 1044 或 MATH 1054': 'Prerequisites: ECON 1020, ECON 1021, ACCT 2200, and MATH 1044 or MATH 1054',
    '先修 PSY 2100 或 PSY 2110': 'Prerequisite: PSY 2100 or PSY 2110',
    '先修 PSY 3200': 'Prerequisite: PSY 3200',
    '先修 PSY 3200，仅限心理学主修': 'Prerequisite: PSY 3200, Psychology majors only',
    '先修 PSY 3540': 'Prerequisite: PSY 3540',
    '编号按原版 PDF 标注': 'Code shown as printed in the original PDF',
    '须获教师许可': 'Instructor permission required',

    // Kean USA minor row notes
    'MATH 1054｜申报前通识': 'MATH 1054 | General Education prerequisite before declaring',
    'SPAN 1102｜先修，可经系里批准豁免': 'SPAN 1102 | Prerequisite, may be waived with department approval',
    'STME 4805｜或一门CPS教学法课': 'STME 4805 | Or one CPS pedagogy course',
    '可重复修读': 'Repeatable for credit',
    '源页链接为归档课程；确认替代或是否开课': 'Catalog link points to an archived course; verify replacement or availability',
    '源页链接为旧版课程；核对现行替代': 'Catalog link points to an older course; verify current replacement',
    '研究生级课号；确认本科修读权限': 'Graduate-level course code; confirm undergraduate permission',

    // Kean USA minor group titles
    '2000级社会学选修': '2000-Level Sociology Electives',
    '3000–4000级社会学选修': '3000 to 4000 Level Sociology Electives',
    '与主修相关的必修选项': 'Required Options Related to Major',
    '专业安全研究选修': 'Specialized Security Studies Electives',
    '中级西语必修/母语替代': 'Intermediate Spanish Required or Native Speaker Alternative',
    '传播学主修': 'Communication Majors',
    '健康学选修': 'Health Electives',
    '公管选修': 'Public Administration Electives',
    '其他主修': 'All Other Majors',
    '刑事司法方向': 'Criminal Justice Track',
    '刑事司法自选': 'Criminal Justice Free Choice',
    '刑事司法选修': 'Criminal Justice Electives',
    '创业基础': 'Entrepreneurship Foundation',
    '固定必修': 'Fixed Required Courses',
    '固定必修（目录公开部分）': 'Fixed Required Courses (Published Catalog Portion)',
    '基础必修': 'Foundation Required',
    '必修': 'Required',
    '必修合计': 'Required Total',
    '必修顶点课': 'Required Capstone',
    '戏剧主修': 'Theatre Majors',
    '戏剧必修': 'Theatre Required',
    '戏剧选修': 'Theatre Electives',
    '执法类选一': 'Law Enforcement (Choose 1)',
    '指导选修': 'Guided Electives',
    '按主修分流': 'Track Selection by Major',
    '支持课（另计）': 'Supporting Courses (Counted Separately)',
    '政治学选项（不需政治学先修）': 'Political Science Option (No Political Science Prerequisite)',
    '政治学选项（需政治学先修）': 'Political Science Option (Political Science Prerequisite Required)',
    '文化课程': 'Culture Courses',
    '文学与文明选修': 'Literature and Civilization Electives',
    '方案1合奏示例': 'Option 1 Ensemble Examples',
    '方案1必修': 'Option 1 Required',
    '方案1课程示例': 'Option 1 Course Examples',
    '方案1选修': 'Option 1 Electives',
    '方案1：所有学生': 'Option 1: All Students',
    '方案2必修': 'Option 2 Required',
    '方案2：教学法（教育学院）': 'Option 2: Pedagogy (College of Education)',
    '方案3必修': 'Option 3 Required',
    '方案3：表演（教育学院）': 'Option 3: Performance (College of Education)',
    '核心必修': 'Core Required',
    '法律类选一': 'Law (Choose 1)',
    '环境科学方向': 'Environmental Science Track',
    '矫正类选一': 'Corrections (Choose 1)',
    '老年学辅修要求': 'Gerontology Minor Requirements',
    '语言与文学汇总': 'Language and Literature Summary',
    '语言课程': 'Language Courses',
    '语言课选修': 'Language Electives',
    '读写与推理选修': 'Reading, Writing, and Reasoning Electives',
    '跨学科关联选修': 'Interdisciplinary Related Electives',
    '跨学科汇总': 'Interdisciplinary Summary',
    '跨学科选修': 'Interdisciplinary Electives',
    '辅修必修': 'Minor Required',
    '追加课程': 'Additional Courses',
    '选修': 'Electives',
    '选修可选课': 'Eligible Electives',
    '选修合计': 'Elective Total',
    '选修方向总计': 'Elective Track Total',
    '选修汇总': 'Elective Summary',
    '附加必修': 'Additional Required',
    '限定选修': 'Restricted Electives',
    '顶点课汇总': 'Capstone Summary',
    '高年级必修': 'Upper-Level Required',
    '高年级必修选项': 'Upper-Level Required Options',
    '高阶西语选修': 'Upper-Level Spanish Electives',
    '高阶选修': 'Upper-Level Electives',

    // Kean USA minor notes & group rules
    '18–19不含单列11学分支持课；等效编程课程可获准豁免。必修方案有跨列课程，另选两门选修。': '18 to 19 credits exclude 11 supporting credits listed separately; equivalent programming courses may waive prerequisites. Complete cross-listed required options plus 2 electives.',
    '18–19不含单列14–21学分支持课。等效编程可免CPS 1231/2231；TECH 1010与TECH 1505是IT主修的支持课。四组必修各二选一，另选两门选修。': '18 to 19 credits exclude 14 to 21 supporting credits listed separately. Equivalent programming may waive CPS 1231/2231; TECH 1010 and TECH 1505 support IT majors. Pick 1 from each of 4 required pairs, plus 2 electives.',
    '19–20不含单列14学分支持课，等效编程课程可获豁免。选两门3000级以上TECH或CPS。': '19 to 20 credits exclude 14 supporting credits listed separately; equivalent programming may be waived. Choose 2 TECH or CPS courses at 3000 level or above.',
    '20–21不含单列10学分支持课；完成同等课程者可获豁免。选STME 4805或一门CPS教学法课，再选一门3000–4000级CPS。': '20 to 21 credits exclude 10 supporting credits listed separately; equivalent coursework may be waived. Choose STME 4805 or a CPS pedagogy course, plus 1 CPS course at 3000 to 4000 level.',
    'CJ 3750/3760二选一；其余指定课程全修。': 'Choose either CJ 3750 or CJ 3760; complete all other listed courses.',
    'CJ 3750与CJ 3760二选一，其余表列固定课程全修。': 'Choose either CJ 3750 or CJ 3760; complete all other listed required courses.',
    'EDUC 2000，加SPED 2200或EMSE 4441。': 'Complete EDUC 2000, plus either SPED 2200 or EMSE 4441.',
    'ENV 1000或ENV 1100二选一，再修SUST 1000。': 'Choose either ENV 1000 or ENV 1100, then complete SUST 1000.',
    'ENV 1000或ENV 1100二选一，另修SUST 1000。选修按低阶2–3、高阶6分开。': 'Choose either ENV 1000 or ENV 1100, plus SUST 1000. Electives split into 2 to 3 lower-level credits and 6 upper-level credits.',
    'ENV 4450与ENV 5750二选一。': 'Choose either ENV 4450 or ENV 5750.',
    'EXSC 3510建议先学解剖与生理。': 'Anatomy and Physiology is recommended prior to EXSC 3510.',
    'EXSC 3510建议先学解剖与生理；从清单任意组合5学分。': 'Anatomy and Physiology is recommended prior to EXSC 3510; combine any 5 credits from the list.',
    'FA 1230 必修，另选 FA 1100 或 FA 1101。': 'FA 1230 is required, plus either FA 1100 or FA 1101.',
    'GERO 3750必修，PSY 3110/GERO 3760二选一；PSY 3110先修PSY 1000。': 'GERO 3750 is required, plus either PSY 3110 or GERO 3760; PSY 3110 requires PSY 1000.',
    'SOC 1000、ANTH 2801 必修，历史课选一门。': 'SOC 1000 and ANTH 2801 are required, plus 1 history course.',
    'SOC 1000加两门2000级和三门3000–4000级社会学选修。': 'SOC 1000 plus 2 sociology electives at 2000 level and 3 at 3000 to 4000 level.',
    'STME 4805或一门CPS教学法课，再选一门3000–4000级CPS。': 'Choose STME 4805 or a CPS pedagogy course, plus 1 CPS course at 3000 to 4000 level.',
    'SUST 1000、ENV 1000或ENV 1100三选一，再修SUST 3200。': 'Choose 1 of SUST 1000, ENV 1000, or ENV 1100, then complete SUST 3200.',
    'THE 2301跨两学期修两次。': 'Take THE 2301 twice across two semesters.',
    '七门全修。': 'Complete all 7 courses.',
    '七门固定课，共21学分。': '7 required courses totaling 21 credits.',
    '三种方案不可累加；音乐基础适用时仅选3.5选修学分。后两种15学分方案只限教育学院学生。': 'The three options cannot be combined. When music foundations apply, choose only 3.5 elective credits. The two 15-credit options are restricted to College of Education students.',
    '三选一。': 'Choose 1 of 3.',
    '三门。': '3 courses.',
    '三门固定课；无政治学先修的政治课、有政治学先修的政治课、强化读写或批判思考的选修各一门。开放选修须预先咨询导师。': '3 required courses, plus 1 political science course without prerequisite, 1 with prerequisite, and 1 writing or critical thinking elective. Consult an advisor for open electives.',
    '下一两组2000级6、3000–4000级9；勿重复相加。': 'The next two groups hold 6 credits at 2000 level and 9 credits at 3000 to 4000 level; do not double-count.',
    '下列三个清单只使用适合自己主修的一个，不是三个都选。': 'Use only the 1 list matching your major, not all 3.',
    '下列任选7门。HED 3110先修HED 3515。目录提及教师专门认证仍须新泽西教育部门批准，不等于修完辅修即获得。 HED 3110链接指向归档，选课前核对。': 'Choose any 7 courses below. HED 3110 requires HED 3515. Teacher endorsement requires separate New Jersey Department of Education approval. Verify HED 3110 availability before enrolling.',
    '下列四组选项各选一门；勿重复累加。': 'Choose 1 course from each of the 4 pairs below; do not double-count.',
    '下组两门皆修；勿重复累加。': 'Complete both courses in the group below; do not double-count.',
    '下组选1门；勿重复计算。': 'Choose 1 course below; do not double-count.',
    '两组跨列课号每组各选一门。': 'Choose 1 course from each of the 2 cross-listed groups.',
    '两门。': '2 courses.',
    '两门全修；与下一组共同组成12学分必修。': 'Complete both courses; combined with the next group for 12 required credits.',
    '两门均须修读。': 'Both courses are required.',
    '两门皆修。': 'Complete both courses.',
    '五选二。': 'Choose 2 of 5.',
    '从3门中选2；不能用MKT 3291–3293实习/合作教育。': 'Choose 2 of 3; MKT 3291 to 3293 internships or co-ops cannot count.',
    '从下列任选1门。': 'Choose 1 course below.',
    '从下列选四门。': 'Choose 4 courses below.',
    '从以下两个方向选一个，且在同一方向完成9学分。': 'Choose 1 of the 2 tracks below and complete 9 credits within that single track.',
    '从以下清单选三门。': 'Choose 3 courses from the list below.',
    '从传播学清单选1门。': 'Choose 1 course from the Communication list.',
    '从全球研究课程选三门，至少两门3000级及以上。': 'Choose 3 Global Studies courses, including at least 2 at 3000 level or above.',
    '从戏剧清单选1门。': 'Choose 1 course from the Theatre list.',
    '从清单中选一门。': 'Choose 1 course from the list.',
    '从清单中选足8–9学分。': 'Choose 8 to 9 credits from the list.',
    '从清单（含任意ESHC课程）选四门。': 'Choose 4 courses from the list (including any ESHC course).',
    '从社区关系、大屠杀研究、世界视角中至少选两个领域，共三门。': 'Choose 3 courses spanning at least 2 of: Community Relations, Holocaust Studies, and World Perspectives.',
    '从语言、文化及以下自由选修课中另选两门。': 'Choose 2 additional courses from language, culture, or free electives below.',
    '任意组合修足5学分。': 'Combine any courses totaling 5 credits.',
    '任选2门。': 'Choose any 2 courses.',
    '任选一门其他刑事司法选修课。': 'Choose any 1 additional Criminal Justice elective.',
    '低阶2–3学分，高阶6学分。': '2 to 3 lower-level credits and 6 upper-level credits.',
    '修本方案各组，不与其他方案相加。': 'Complete all groups in this option; do not combine with other options.',
    '修本方案各组，不与方案2或3相加。': 'Complete all groups in this option; do not combine with Options 2 or 3.',
    '入门三选一，CPS 2800必修，CPS 3830/TECH 3832二选一。': 'Choose 1 intro course, complete CPS 2800, and choose either CPS 3830 or TECH 3832.',
    '入门三选一；CPS 2800必修；TECH 3740/CPS 3740二选一。': 'Choose 1 intro course, complete CPS 2800, and choose either TECH 3740 or CPS 3740.',
    '其中至少 6 学分须为 3000–4000 级。': 'At least 6 credits must be at 3000 to 4000 level.',
    '前三门必修，另从 DANC 2110、2120、2130 中选一门。': 'First 3 courses are required, plus 1 from DANC 2110, 2120, or 2130.',
    '包含至少一门高阶；同组“且”为组合项，不表示整个清单全修。': 'Include at least 1 upper-level course; "AND" pairs denote bundled items rather than the entire list.',
    '包括下方语言组6与文学文明组9；勿重复计算。': 'Includes 6 credits from Language and 9 credits from Literature and Civilization below; do not double-count.',
    '另选两门公共行政课程。': 'Choose 2 additional Public Administration courses.',
    '另选四门 FA 课程，其中一门可用 3000 级 AH 课程替代。': 'Choose 4 additional FA courses; 1 may be replaced by a 3000-level AH course.',
    '只适用于选择该方向者，按方向合计修9学分。': 'Applies only to students choosing this track; complete 9 credits in this track.',
    '同等编程课可豁免。': 'Equivalent programming course may waive this requirement.',
    '名单选3门；其他IDAW或GERO经批准可选。先修部分以课程目录和导师复核；GERO 4290另有实习资格。': 'Choose 3 courses from the list; other IDAW or GERO courses allowed with approval. Verify prerequisites with catalog and advisor; GERO 4290 has separate internship eligibility.',
    '四对课号每对选一。': 'Choose 1 course from each of the 4 pairs.',
    '四选一。': 'Choose 1 of 4.',
    '四选二。': 'Choose 2 of 4.',
    '四门全修；目录未列辅修总计，12是已列小计。': 'Complete all 4 courses; catalog omits total minor credits (12 listed subtotal).',
    '在体育教育协调员指导下选三门。': 'Choose 3 courses with Physical Education coordinator guidance.',
    '在导师指导下任选4门HLTH。': 'Choose any 4 HLTH courses with advisor guidance.',
    '在院系指导下选四门3000–4000级西语课。': 'Choose 4 Spanish courses at 3000 to 4000 level with department guidance.',
    '如适用基础课按目录与导师确认。': 'Confirm applicable foundation courses with the catalog and advisor.',
    '如需修基础课，音乐选修为3.5；下列独奏、课程及合奏为可选示例。': 'If foundations apply, choose 3.5 elective credits; recitals, courses, and ensembles below are examples.',
    '完成同等课可豁免。': 'Equivalent coursework may waive this requirement.',
    '对应下方FREN 4700。': 'Corresponds to FREN 4700 below.',
    '对应下方跨学科关联组选1门。': 'Corresponds to 1 course from Interdisciplinary Related below.',
    '必修FREN 4700。': 'FREN 4700 is required.',
    '按曲目/课程搭配以及表中OR关系选择，核实所需学分。': 'Select by repertoire, coursework, and OR choices listed; confirm required credits.',
    '按课组及表中OR关系选择。': 'Select according to course groups and OR relationships listed.',
    '按选修总量使用。': 'Apply toward the elective total.',
    '瑜伽教师指导下选7学分；EXSC 3510与3505同修。': 'Choose 7 credits under yoga instructor guidance; EXSC 3510 and EXSC 3505 must be taken together.',
    '由协调员指导从两个学科选四门。': 'Choose 4 courses across 2 disciplines with coordinator guidance.',
    '等效编程课可豁免CPS 1231/2231；TECH 1010/1505为IT主修的支持课。': 'Equivalent programming may waive CPS 1231/2231; TECH 1010 and TECH 1505 support IT majors.',
    '表列4门中修足9学分。': 'Earn 9 credits from the 4 listed courses.',
    '表列任选7门；HED 3110先修HED 3515。': 'Choose any 7 listed courses; HED 3110 requires HED 3515.',
    '西班牙语初级、中级或高级任选一组修满 6 学分，再从 SPAN 3225、3230 中选一门。母语为西班牙语者可申请替代语言课。': 'Earn 6 credits from one Spanish tier (elementary, intermediate, or advanced), plus either SPAN 3225 or SPAN 3230. Native speakers may request alternative courses.',
    '跨至少三个学科选五门。': 'Choose 5 courses across at least 3 disciplines.',
    '跨至少三个学科选四门。': 'Choose 4 courses across at least 3 disciplines.',
    '跨至少两个学科选三门。': 'Choose 3 courses across at least 2 disciplines.',
    '跨至少两个学科选两门；其他相关课可经协调员预批。': 'Choose 2 courses across at least 2 disciplines; other related courses may be pre-approved by the coordinator.',
    '选1门。': 'Choose 1 course.',
    '选1门；导师可认可其他阅读、写作或批判思考课。': 'Choose 1 course; advisor may approve other reading, writing, or critical thinking courses.',
    '选2门。': 'Choose 2 courses.',
    '选3门。': 'Choose 3 courses.',
    '选两门3000级及以上TECH或CPS。': 'Choose 2 TECH or CPS courses at 3000 level or above.',
    '选两门。': 'Choose 2 courses.',
    '选两门，中文为传承语言的学生须选 3000 级。': 'Choose 2 courses; heritage Chinese speakers must take 3000-level courses.',
    '选两门；不能替课。': 'Choose 2 courses; no substitutions allowed.',
    '选两门；可用一门未计入另一主修或辅修的外语/ASL课。': 'Choose 2 courses; 1 may be a foreign language or American Sign Language course not counted elsewhere.',
    '选两门；最多转6学分，至少两门3000级以上为项目全局要求。': 'Choose 2 courses; up to 6 transfer credits allowed, with at least 2 upper-level courses overall.',
    '非母语者两门全修；母语者用两门3000–4000级西语替代。SPAN 1102为SPAN 2101先修，可获豁免。': 'Non-native speakers complete both; native speakers substitute 2 courses at 3000 to 4000 level. SPAN 1102 prerequisite may be waived.',
    '不对市场营销主修开放。除MKT 2500外，不得与主修重复计入要求，须归为自由选修；MKT 3291–3293实习/合作教育不计。': 'Closed to Marketing majors. Except MKT 2500, courses may not double-count with a major and must count as free electives; MKT 3291 to 3293 internships do not count.',
    '两门固定必修；矫正、执法、法律各选一门，再加一门刑事司法选修。': '2 required courses, plus 1 each from Corrections, Law Enforcement, and Law, plus 1 Criminal Justice elective.',
    '两门固定课＋四选二＝必修12，另选两门公共行政课计6。': '2 required courses plus 2 of 4 (12 required credits total), plus 2 Public Administration electives (6 credits).',
    '两门必修；选定一个方向，在该方向修9学分，不混选两个方向。': '2 required courses, plus 9 credits within 1 chosen track without mixing tracks.',
    '从选项选4门共12学分；目录另允许任意ESHC课。': 'Choose 4 courses totaling 12 credits; catalog also permits any ESHC course.',
    '修完12学分固定课，再按主修从三个选课清单中选一门：戏剧主修选传播学，传播学主修选戏剧，其他主修可在两边任选。': 'Complete 12 required credits, then choose 1 by major: Theatre majors pick Communication, Communication majors pick Theatre, and all other majors pick from either.',
    '入门三选一，CPS 2800必修，TECH 3740与CPS 3740二选一。选修的两组跨列课号各选其一。': 'Choose 1 intro course, complete CPS 2800, choose either TECH 3740 or CPS 3740, plus 1 from each cross-listed elective group.',
    '六门固定必修。': '6 fixed required courses.',
    '六门必修共20学分，四门选项中选一门3学分。 部分统计选项链接指向归档。': '6 required courses (20 credits) plus 1 of 4 options (3 credits). Some statistics links point to archived pages.',
    '六门课程均为必修。': 'All 6 courses are required.',
    '四门必修加两门选修。因认证安排，不能用其他课程替代。': '4 required courses plus 2 electives. Substitutions are not permitted due to accreditation.',
    '四门必修；专业安全研究、刑事司法各选一门。': '4 required courses, plus 1 from Specialized Security Studies and 1 from Criminal Justice.',
    '四门必修；选修五选二。': '4 required courses, plus 2 of 5 electives.',
    '在瑜伽教师指导下选修7学分；EXSC 3510与EXSC 3505必须一起修。': 'Choose 7 credits with yoga instructor guidance; EXSC 3510 and EXSC 3505 must be taken together.',
    '在项目协调员指导下，从两个学科选4门、共12学分。 部分ID、HED选项链接指向归档。': 'Choose 4 courses (12 credits) across 2 disciplines with coordinator guidance. Some ID and HED links point to archived pages.',
    '基础组选三门共9学分；MGS 3013必修；与主修相关课程三选一。': 'Choose 3 foundation courses (9 credits), complete MGS 3013, and choose 1 major-related option.',
    '基础课三选一，在 SUST 3200 之前完成。选修中至少两门为 3000 级或以上。': 'Choose 1 foundation course before taking SUST 3200. At least 2 electives must be 3000 level or above.',
    '对所有主修开放，清单选一门作为选修。': 'Open to all majors; choose 1 elective from the list.',
    '导师指导任选4门HLTH；目录所列课程不是唯一选择。': 'Choose any 4 HLTH courses with advisor guidance; catalog examples are not exhaustive.',
    '必修 16 学分，选修 3–6 学分。': '16 required credits and 3 to 6 elective credits.',
    '戏剧实验室须跨两个学期修读，每学期 0.5 学分。': 'Theatre lab must be completed across 2 semesters at 0.5 credits each.',
    '标注可重复修读的课程，每门最多计 4 学分。': 'Repeatable courses count for at most 4 credits each.',
    '申报前完成MATH 1054（GE，另计）。四门FSC等核心共13，另选5学分；目录要求必修和选修中各至少一门3000级以上；部分推荐课程在表中列为配修。': 'Complete MATH 1054 (General Education, counted separately) before declaring. 4 core courses (13 credits) plus 5 elective credits; at least 1 required and 1 elective must be 3000 level or above.',
    '申请需GPA≥2.0，填申报表并与协调员见面填写信息申请；修四门选修。': 'Requires at least 2.0 GPA, declaration form, and meeting with coordinator; complete 4 electives.',
    '目录只列四门必修共12学分，未列项目总计，低于校级一般最低15学分；不得视为12学分即可完成，请向开设单位核对。': 'Catalog lists only 4 required courses (12 credits) without a total, below the standard 15-credit minimum. Verify total requirements with the department.',
    '至少两门3000级以上；转学最多6学分；ID 1350可同时满足GE；研究生课程不能同时计入学士及硕士。ENV 4450与5750二选一。': 'At least 2 courses at 3000 level or above; up to 6 transfer credits; ID 1350 may satisfy General Education; graduate courses cannot double-count toward bachelor and master degrees. Choose ENV 4450 or ENV 5750.',
    '至少两门为 3000–4000 级课程，不含 FA 1000。': 'At least 2 courses at 3000 to 4000 level, excluding FA 1000.',
    '至少两门为 3000–4000 级课程，转入学分最多 9 学分。': 'At least 2 courses at 3000 to 4000 level; up to 9 transfer credits allowed.',
    '语言组选2门6学分、文学与文明组选3门9学分、跨学科关联组选1门3学分，另修FREN 4700顶点课。 多门法语选项链接指向归档；先向系里确认当期能否选及替代。': 'Choose 2 language courses (6 credits), 3 literature and civilization courses (9 credits), 1 interdisciplinary course (3 credits), plus FREN 4700 capstone. Confirm archived options with the department.',
    '选两门。可用一门其他外语或ASL课代替其中一门，前提是它未同时计入另一主修或辅修。先修可经许可豁免。': 'Choose 2 courses. One may be replaced by another language or American Sign Language course not counted elsewhere. Prerequisites may be waived with permission.',
    '选修全球研究课程9学分，至少2门3000级以上。': 'Complete 9 credits of Global Studies electives, including at least 2 at 3000 level or above.',
    '选修须由体育教育协调员指导，选三门共9学分。': 'Choose 3 electives (9 credits) under Physical Education coordinator guidance.',
    '除人工智能BS主修外可申报。入门三选一；CPS 2800必修；CPS 3830与TECH 3832二选一；再选两门高阶选修。': 'Open to all majors except Bachelor of Science in Artificial Intelligence. Choose 1 intro course, complete CPS 2800, choose either CPS 3830 or TECH 3832, plus 2 upper-level electives.',
    '非母语者修中级西语两门；母语者以两门3000–4000级课替代。另在指导下选4门同等级课。SPAN 1102为SPAN 2101先修，院系可豁免。': 'Non-native speakers take 2 intermediate Spanish courses; native speakers substitute 2 courses at 3000 to 4000 level. Choose 4 additional upper-level courses with guidance. SPAN 1102 prerequisite may be waived.',
    '须按协调员指导，开放给所有主修、主要面向教育类。至少两门3000–4000级，转学最多3学分。选择课的先修SOC 1000或PSY 1000可能增加总学分；教育类课先修可经教育学院许可豁免。': 'Advisor-guided, open to all majors (oriented toward education). At least 2 upper-level courses; up to 3 transfer credits. SOC 1000 or PSY 1000 prerequisites may add credits; education prerequisites may be waived by permission.',
    '须申报；入读及维持GPA≥2.0。GERO 4290实习要求已申报、本辅修完成6学分、GPA≥2.0及导师同意。': 'Formal declaration required; admission and continuation GPA at least 2.0. GERO 4290 internship requires declaration, 6 completed minor credits, 2.0 GPA, and advisor approval.'
  };

  // 旧版、合并课号和无课号选修项无法从当前目录查到时，才按完整课程名补译。
  // 这些名称只在培养方案内匹配，避免把用户输入或同名的其他界面字段当成课程。
  const PLAN_TITLE_EN = {
    '自由选修（3000/4000级）': 'Free Elective (3000/4000 level)',
    '数学选修': 'Mathematics Elective',
    '艺术史：史前至中世纪': 'Art History: Prehistory to the Middle Ages',
    '艺术史：文艺复兴至现代': 'Art History: Renaissance to Modern Art',
    '数字设计选修': 'Digital Design Elective',
    '专业选修（含策展专题）': 'Major Elective (including Curatorial Topics)',
    '室内设计工作室 III（医疗空间）': 'Interior Design Studio III (Healthcare)',
    '建筑照明设计': 'Architectural Lighting Design',
    '通识数学或科学选修': 'General Education Math or Science Elective',
    '附加科学选修（3–4 学分）': 'Additional Science Elective (3 to 4 credits)',
    '艺术史与设计选修 I': 'Art History and Design Elective I',
    '艺术史选修': 'Art History Elective',
    '视觉传达设计选修': 'Visual Communication Design Elective',
    '视觉传达设计实践选修': 'Visual Communication Design Practice Elective',
    '视觉传达作品集 I': 'Visual Communication Portfolio I',
    '推广设计': 'Promotional Design',
    '自由选修（3000／4000 级）': 'Free Elective (3000/4000 level)',
    '批判性思维选修': 'Critical Thinking Elective',
    '通识实验科学选修 I': 'General Education Lab Science Elective I',
    '计算机科学选修': 'Computer Science Elective',
    '计算机科学选修 1 计算机选修课 I': 'Computer Science Elective 1 (Computing Elective I)',
    '通识非实验科学选修 II': 'General Education Non-Lab Science Elective II',
    '计算机科学或数学选修': 'Computer Science or Mathematics Elective',
    '跨文化理解选修': 'Intercultural Understanding Elective',
    '批判性阅读选修': 'Critical Reading Elective',
    '伦理推理选修': 'Ethical Reasoning Elective',
    '生物专业必修选修': 'Required Biology Major Elective',
    '健康与身心发展选修': 'Health and Well-Being Elective',
    '实验科学选修': 'Lab Science Elective',
    '数学专业选修 I': 'Mathematics Major Elective I',
    '自由选修（1000／2000 级）': 'Free Elective (1000/2000 level)',
    '附加科学选修': 'Additional Science Elective',
    '批判性与创造性思维选修': 'Critical and Creative Thinking Elective',
    '专业选修（4000 级化学实验）': 'Major Elective (4000-level Chemistry Lab)',
    '专业选修（4000 级化学、物理、数学或地球科学）': 'Major Elective (4000-level Chemistry, Physics, Mathematics or Earth Science)',
    '定量与科学推理选修': 'Quantitative and Scientific Reasoning Elective',
    '基础统计学': 'Basic Statistics',
    '数字媒体选修': 'Digital Media Elective',
    '传播学选修': 'Communication Elective',
    '新闻素养': 'News Literacy',
    '统计学': 'Statistics',
    '通识非实验科学选修': 'General Education Non-Lab Science Elective',
    '心理学专业选修（2000–4000 级）': 'Psychology Major Elective (2000 to 4000 level)',
    '人文与社会科学选修': 'Humanities and Social Sciences Elective',
    '通识基础数学选修': 'General Education Foundational Mathematics Elective',
    '通识人文选修 I': 'General Education Humanities Elective I',
    '时政翻译': 'Translation of Current Affairs',
    '通识人文选修 II': 'General Education Humanities Elective II',
    '通识社会科学选修 I': 'General Education Social Sciences Elective I',
    '英语专业选修': 'English Major Elective',
    '通识社会科学选修 II': 'General Education Social Sciences Elective II',
    '自由选修（可选）': 'Free Elective (optional)',
    '商业数据挖掘': 'Business Data Mining',
    '外语 I': 'Foreign Language I',
    '外语 II': 'Foreign Language II',
    '经济学定量方法选修': 'Quantitative Methods in Economics Elective',
    '商业数据分析选修': 'Business Analytics Elective',
    '贫困经济学': 'Economics of Poverty',
    '专业选修课': 'Major Elective',

    // 两校辅修中的归档课程和清单提示。
    '高年级研讨课': 'Senior Seminar',
    '商务、专业与技术写作': 'Business, Professional and Technical Writing',
    '电影与文学中的第二次世界大战': 'World War II in Film and Literature',
    '传记文学': 'Biographical Literature',
    '职场协作写作': 'Collaborative Writing in the Workplace',
    '艾米莉·狄金森': 'Emily Dickinson',
    '詹姆斯·乔伊斯（荣誉课程）': 'James Joyce (Honors)',
    '出版实习': 'Publishing Internship',
    '空气污染': 'Air Pollution',
    '环境工程导论': 'Introduction to Environmental Engineering',
    'Python 编程': 'Python Programming',
    '生物信息学导论': 'Introduction to Bioinformatics',
    '解放与自由：非洲与犹太视角': 'Liberation and Freedom: African and Jewish Perspectives',
    '从后续清单选3门': 'Choose 3 courses from the following list',
    '经批准的其他IDAW或GERO课': 'Other approved IDAW or GERO courses',
    '亚洲人与亚裔美国人形象': 'Images of Asians and Asian Americans',
    '巴洛克艺术': 'Baroque Art',
    '国际比较媒体': 'International Comparative Media',
    '国际新闻': 'International Journalism',
    '印度虔信诗歌': 'Indian Devotional Poetry',
    '中日现代化': 'Modernization of China and Japan',
    '亚洲女性': 'Women in Asia',
    '孔子时代的中国': 'China in the Age of Confucius',
    '中东政治': 'Middle Eastern Politics',
    '远东政治': 'Far Eastern Politics',
    '国际经济关系政治学': 'Politics of International Economic Relations',
    '运动损伤护理与预防': 'Care and Prevention of Athletic Injuries',
    '从后续清单选2门': 'Choose 2 courses from the following list',
    '跨媒介中国文学': 'Chinese Literature Across Media',
    '任意ESHC课程': 'Any ESHC course',
    '环境毒理学与人类健康': 'Environmental Toxicology and Human Health',
    '环境健康': 'Environmental Health',
    '公共卫生导论': 'Introduction to Public Health',
    '流行病学与疾病': 'Epidemiology and Disease',
    '当代健康关键问题与价值观': 'Critical Issues and Values in Contemporary Health',
    '气候正义': 'Climate Justice',
    '3000级及以上课程': 'Courses at the 3000 level or above',
    '符合条件的转学课程': 'Eligible transfer courses',
    '环境科学低阶选修': 'Lower-Level Environmental Science Elective',
    '环境科学高阶选修': 'Upper-Level Environmental Science Elective',
    '瑜伽 I': 'Yoga I',
    '健康': 'Health',
    '从后续清单选1门': 'Choose 1 course from the following list',
    '法语语音学': 'French Phonetics',
    '法语海外暑期项目': 'French Summer Program Abroad',
    '或更高阶法语海外项目': 'Or a higher-level French study abroad program',
    '商务法语 I': 'Business French I',
    '商务法语 II': 'Business French II',
    '法语语法：形态与句法': 'French Grammar: Morphology and Syntax',
    '翻译（法语与英语）': 'Translation between French and English',
    '当代法语阅读 I': 'Contemporary French Readings I',
    '法国文学名著 I': 'Masterpieces of French Literature I',
    '法国文学名著 II': 'Masterpieces of French Literature II',
    '法国文明 I': 'French Civilization I',
    '法国文明 II': 'French Civilization II',
    '法语地区文化与文明：海地': 'Francophone Culture and Civilization: Haiti',
    '法国电影专题': 'Topics in French Cinema',
    '法国中世纪文学': 'Medieval French Literature',
    '法国戏剧史导论': 'Introduction to the History of French Theater',
    '法国小说': 'The French Novel',
    '法国诗歌': 'French Poetry',
    '法国文学名家译读 I': 'Major French Authors in Translation I',
    '法国文学名家译读 II': 'Major French Authors in Translation II',
    '探索法国': 'Discovering France',
    '法语语言或文学独立研究': 'Independent Study in French Language or Literature',
    '拿破仑以来的法国与革命传统': 'France and the Revolutionary Tradition Since Napoleon',
    '老龄化基本概念': 'Basic Concepts of Aging',
    '老龄化、家庭与社会': 'Aging, Family and Society',
    '美国健康不平等': 'Health Disparities in the United States',
    '身心健康': 'Physical and Mental Health',
    '死亡的多重视角': 'Perspectives on Death',
    '全球研究课程': 'Global Studies Courses',
    '自闭症人群的健康促进': 'Health Promotion for People with Autism',
    '美国犹太小说家与现代世界': 'American Jewish Novelists and the Modern World',
    '19与20世纪犹太哲学主要思潮': 'Major Trends in Jewish Philosophy in the 19th and 20th Centuries',
    '极端情境社会学': 'Sociology of Extreme Situations',
    '经济发展': 'Economic Development',
    '国际经济学': 'International Economics',
    '任意外语或美国手语课': 'Any foreign language or American Sign Language course',
    '物理学 III': 'Physics III',
    '活动规划与组织': 'Activity Planning and Organization',
    '2000级社会学课': '2000-Level Sociology Course',
    '3000–4000级社会学课': '3000 to 4000-Level Sociology Course',
    '非参数统计': 'Nonparametric Statistics',
    '博弈与赌博': 'Games and Gambling',
    '经协调员事前批准的其他相关课程': 'Other related courses with prior approval from the coordinator',
    '女性健康视角': 'Perspectives on Women\'s Health',
    '人类性学': 'Human Sexuality',
    '全球女性健康与人权': 'Global Women\'s Health and Human Rights',
    '历史中的性': 'Sexuality in History',
    '急救、备灾、心肺复苏/自动体外除颤器': 'First Aid, Disaster Preparedness and CPR/AED',
  };

  // 整条保留目录给出的先修逻辑，不能靠全局替换“或”“和”推断课程组合。
  const MINOR_PREREQUISITE_EN = {
    'THE 2110或导师许可': 'THE 2110 or instructor permission',
    'THE 3145或导师许可': 'THE 3145 or instructor permission',
    'BIO 1400 或导师许可': 'BIO 1400 or instructor permission',
    'PSY 2100 或 PSY 2110': 'PSY 2100 or PSY 2110',
    'TR 3020 或 GERO 3750': 'TR 3020 or GERO 3750',
    'CPS 3820或CPS 3601或TECH 3601': 'CPS 3820 or CPS 3601 or TECH 3601',
    'MATH 1000 或 MATH 1054': 'MATH 1000 or MATH 1054',
    'CPS 1231 和 MATH 1054': 'CPS 1231 and MATH 1054',
    'CPS 2231（CS、IT、AI专业）': 'CPS 2231 (for CS, IT, and AI majors)',
    'CPS 2800（针对CS和AI专业）；不向IT专业开放': 'CPS 2800 (for CS and AI majors); Not open to IT majors',
    'CPS 2800（IT类及非专业）；不对CS或AI专业开放': 'CPS 2800 (for IT and non-majors); Not open to CS or AI majors',
    'ENG 1030 或同等内容以及 COMM 1402': 'ENG 1030 or equivalent and COMM 1402',
    'ENG 1030 或 ENG 1430 和 COMM 1402': 'ENG 1030 or ENG 1430 and COMM 1402',
    'CPS 2231 和 MATH 2110': 'CPS 2231 and MATH 2110',
    'STME 2403 或 STME 2200 和 STME 2299': 'STME 2403 or STME 2200 and STME 2299',
    'MATH 1000，或同等水平，或分班考试的合格分数。': 'MATH 1000, or the equivalent, or a qualifying score on the placement examination.',
    'CJ 2600或导师许可': 'CJ 2600 or instructor permission',
    'CJ 2600 和 CJ 3610': 'CJ 2600 and CJ 3610',
    'CJ 2600 和 CJ 3600': 'CJ 2600 and CJ 3600',
    'CJ 2630 或 CPS 1231': 'CJ 2630 or CPS 1231',
    'CJ 2630 或导师许可或CPS 1231': 'CJ 2630 or instructor permission or CPS 1231',
    'CPS 2232 或 CPS 2233': 'CPS 2232 or CPS 2233',
    'CPS 2240 和 TECH 2520': 'CPS 2240 and TECH 2520',
    'CPS 3498 或 TECH 3498': 'CPS 3498 or TECH 3498',
    'CPS 2240（IT专业）或CPS 2800（非专业）；不对CS或AI专业开放。': 'CPS 2240 (for IT majors) or CPS 2800 (for non-majors); Not open to CS or AI majors.',
    'CPS 3740 和 MATH 2526': 'CPS 3740 and MATH 2526',
    'MKT 2500 和 MATH 1016 或同等版本': 'MKT 2500 and MATH 1016 or equivalent',
    'MATH 1054、PHYS 2091 或 PHYS 2095': 'MATH 1054, PHYS 2091 or PHYS 2095',
    'CJ 2600 和 CJ 2610': 'CJ 2600 and CJ 2610',
    'ESHC 3231 或 ESHC 3232': 'ESHC 3231 or ESHC 3232',
    'SUST 1000 和 SUST 2200': 'SUST 1000 and SUST 2200',
    'BIO 1000 或BIO 1300，以及 GE 2024': 'BIO 1000 or BIO 1300, and GE 2024',
    'CHEM 2583 和 BIO 3305': 'CHEM 2583 and BIO 3305',
    '至少一门 2000-3000 级 ENV、SUST 或 CHEM 课程。': 'At least one 2000 to 3000-level ENV, SUST or CHEM course.',
    '导师许可': 'instructor permission',
    '需要批准申请': 'Approved Petition Required',
    '明确无先修要求': 'None',
    'FSC 2600 或 BIO 1400 或导师许可': 'FSC 2600 or BIO 1400 or instructor permission',
    'BIO 1400 和 FSC 2600': 'BIO 1400 and FSC 2600',
    'CHEM 1084、FSC 2000 或教练许可': 'CHEM 1084, FSC 2000 or instructor permission',
    'FSC 3300 或导师许可': 'FSC 3300 or instructor permission',
    'BIO 3704 和 BIO 4105': 'BIO 3704 and BIO 4105',
    'BIO 3709或导师许可': 'BIO 3709 or instructor permission',
    'FSC 2600 和 BIO 3709': 'FSC 2600 and BIO 3709',
    'CHEM 1084 或导师许可': 'CHEM 1084 or instructor permission',
    'FREN 1102 和 ENG 2403': 'FREN 1102 and ENG 2403',
    '15 个 GERO 小学分': '15 GERO Minor Credits',
    'HED*1225 和 PSY 1000': 'HED*1225 and PSY 1000',
    'PSY 3200 或 MATH 1016（需咨询）': 'PSY 3200 or MATH 1016 with Advisement',
    '至少完成 60 个学分': 'At Least 60 completed credit hours',
    'CPS 2232 或 CPS 2240': 'CPS 2232 or CPS 2240',
    'TECH 3750 和 CPS 3740 或 TECH 3740': 'TECH 3750 and CPS 3740 or TECH 3740',
    'CPS 2232或CPS 2233或CPS 2240': 'CPS 2232 or CPS 2233 or CPS 2240',
    'TR 3020 和 TR 3030': 'TR 3020 and TR 3030',
    'MKT 3480、DSN 2300、COMM 3566 或教练许可': 'MKT 3480, DSN 2300, COMM 3566 or instructor permission',
    '课程讲师批准的请愿书': 'Approved petition from course instructors',
    'CDD 2250：语言的本质': 'CDD 2250: Nature of Language',
    'PSY 4360 或 PSY 1000 或任何生物学课程': 'PSY 4360 or PSY 1000 or any Biology course',
    'ENG 1030 或同等学历': 'ENG 1030 or equivalent',
    'GE 2023 或同等学历': 'GE 2023 or equivalent',
    'SPAN 3100 和 SPAN 3105': 'SPAN 3100 and SPAN 3105',
    '需要申请': 'Petition Required',
    '导师的许可': 'instructor permission',
    'ENG 1030 或同等版本、CJ 2600、CJ 2610 和 MATH 1016': 'ENG 1030 or equivalent, CJ 2600, CJ 2610, and MATH 1016',
    'TR 3020 休闲疗法简介': 'TR 3020 Introduction to Recreational Therapy',
    'CDD 2253、CDD 2254、CDD 2256 和 CDD 2260': 'CDD 2253, CDD 2254, CDD 2256 and CDD 2260',
    'CDD 2250、CDD 2253、CDD 2254、CDD 2256 和 CDD 2260': 'CDD 2250, CDD 2253, CDD 2254, CDD 2256 and CDD 2260',
    'BIO 1000、BIO 2402 和 CDD 2260': 'BIO 1000, BIO 2402 and CDD 2260',
    '完成包括REC 2901在内的15个主要学分；批准的请愿书；专业必修课GPA为2.5': 'Completion of 15 major credits including REC 2901; Approved petition; GPA of 2.5 in the major required courses',
    'MATH 1054、MATH 1044 或 MATH 2400': 'MATH 1054, MATH 1044 or MATH 2400',
    'MATH 2995 和 MATH 2526': 'MATH 2995 and MATH 2526',
    'CPS 1031、MATH 3452、MATH 2110、MATH 4545；数学/计算机科学 3 个学期学时。': 'CPS 1031, MATH 3452, MATH 2110, and MATH 4545; 3 semester hours in mathematics/computer science.',
    'THE 1000或导师许可': 'THE 1000 or instructor permission',
    'EDUC 2000 和 SPED 2200 或 EMSE 4441': 'EDUC 2000 and SPED 2200 or EMSE 4441',
    'YOGA 1023 和 YOGA 2023 II 首选或瑜伽体验': 'YOGA 1023 and YOGA 2023 II preferred or Yoga Experience',
    'YOGA 2023 和 YOGA 3023': 'YOGA 2023 and YOGA 3023',
  };

  const MINOR_CREDIT_NOTE_EN = {
    '辅修绩点须达到 2.5。MGS 4801 至 MGS 4806 的实习课不计入。': 'A minor GPA of at least 2.5 is required. Internships MGS 4801 through MGS 4806 do not count.',
    '至少半数课程须在肯恩大学修读。原件正文列 21 学分，课程清单列选修合计 18–19 学分。': 'At least half the courses must be taken at Kean University. The source document states 21 credits, while the listed electives total 18 to 19 credits.',
    '辅修绩点须达到 2.5。MKT 4801 至 MKT 4806 的实习课不计入。': 'A minor GPA of at least 2.5 is required. Internships MKT 4801 through MKT 4806 do not count.',
    '原版文件标注尚待大学课程委员会审批。下列选课数量按原版编号条目列出。': 'The original document indicates that University Curriculum Committee approval is pending. Course counts below follow the numbered entries in that document.',
    'ENG 1030 或同等课程是 2000、3000、4000 级英语课的先修；文学课还须先修 ENG 2403 或同等课程。这两门通识课不计入辅修。': 'ENG 1030 or its equivalent is required before taking 2000, 3000 or 4000-level English courses. Literature courses also require ENG 2403 or its equivalent. Neither general education course counts toward the minor.',
    '申请辅修前须完成通识课程。本专业学生不可同时修读同一学科的辅修。': 'Complete general education requirements before applying for the minor. Students cannot minor in the same field as their major.',
  };

  // 生成课程索引键。
  const courseKey = code => String(code || '').toUpperCase().replace(/[\s*\-]+/g, '');
  // 清理英文文本。
  const cleanEn = raw => {
    const fn = (typeof window !== 'undefined' && window.GPAwayI18n?.cleanEnTitle) || (s => String(s || '').trim());
    return fn(raw);
  };

  // 翻译课程元信息。
  function translateMetaText(text) {
    if (!text) return text;
    const raw = String(text).trim();
    if (TEXT_MAP_EN[raw]) return TEXT_MAP_EN[raw];
    if (PLACEHOLDER_EN[raw]) return PLACEHOLDER_EN[raw];
    if (CATEGORY_EN[raw]) return CATEGORY_EN[raw];
    return raw
      .replace(/（等级制）/g, ' (letter graded)')
      .replace(/单科≥([A-F][+-]?)/g, 'Minimum grade $1 per course')
      .replace(/平均GPA≥([\d.]+)/gi, 'Minimum GPA $1')
      .replace(/GPA≥([\d.]+)/gi, 'Minimum GPA $1')
      .replace(/必修/g, 'Required')
      .replace(/选修/g, 'Elective')
      .replace(/(\d+)\s*[–-]\s*(\d+)\s*学分/g, '$1 to $2 credits')
      .replace(/(\d+(?:\.\d+)?)\s*学分/g, '$1 credits')
      .replace(/(\d+)\s*门/g, '$1 courses')
      .replace(/先修[：:]\s*/g, 'Prerequisites: ')
      .replace(/([0-9])级/g, '$1-level');
  }

  // 翻译分组标题。
  function translateGroupTitle(title) {
    return translateMetaText(title);
  }

  // 翻译成绩要求。
  function translateGradeReq(grade) {
    return translateMetaText(grade);
  }

  // 翻译学分标签。
  function translateCreditsLabel(text) {
    if (!text) return text;
    return String(text)
      .replace(/^至少\s*/, 'At least ')
      .replace(/(\d+)\s*[–-]\s*(\d+)\s*学分/g, '$1 to $2 Credits')
      .replace(/(\d+(?:\.\d+)?)\s*学分/g, '$1 Credits');
  }

  let enByCode = new Map();

  // 建立英文课程索引。
  function buildEnMap(courseCatalog, minorCatalog) {
    const map = new Map();
    if (Array.isArray(minorCatalog)) {
      for (const item of minorCatalog) {
        if (!item?.code || !item?.en) continue;
        const cleaned = cleanEn(item.en);
        if (cleaned) map.set(courseKey(item.code), cleaned);
      }
    }
    if (courseCatalog && typeof courseCatalog === 'object') {
      for (const [code, entry] of Object.entries(courseCatalog)) {
        if (!Array.isArray(entry) || !entry[2]) continue;
        const key = courseKey(code);
        if (!map.has(key)) {
          const cleaned = cleanEn(entry[2]);
          if (cleaned) map.set(key, cleaned);
        }
      }
    }
    enByCode = map;
    return map;
  }

  // 查找英文课程资料。
  function resolveEnCourse(code, currentTitle) {
    if (code) {
      const hit = enByCode.get(courseKey(code));
      if (hit) return hit;
    }
    if (currentTitle) {
      if (CHINA_TITLE_EN[currentTitle]) return CHINA_TITLE_EN[currentTitle];
      if (PLACEHOLDER_EN[currentTitle]) return PLACEHOLDER_EN[currentTitle];
      if (TEXT_MAP_EN[currentTitle]) return TEXT_MAP_EN[currentTitle];
      if (Object.hasOwn(PLAN_TITLE_EN, currentTitle)) return PLAN_TITLE_EN[currentTitle];
    }
    return currentTitle;
  }

  // 应用英文目录。
  function applyEnglishCatalog(courseCatalog, minorCatalog, keanMinors) {
    buildEnMap(courseCatalog, minorCatalog);

    if (courseCatalog && typeof courseCatalog === 'object') {
      for (const [code, entry] of Object.entries(courseCatalog)) {
        if (!Array.isArray(entry)) continue;
        const en = enByCode.get(courseKey(code)) || cleanEn(entry[2]);
        if (en) entry[0] = en;
      }
    }

    if (Array.isArray(minorCatalog)) {
      for (const item of minorCatalog) {
        if (!item) continue;
        const en = cleanEn(item.en) || enByCode.get(courseKey(item.code));
        if (en) item.title = en;
        if (CATEGORY_EN[item.campus]) item.campus = CATEGORY_EN[item.campus];
      }
    }

    if (Array.isArray(keanMinors)) {
      for (const m of keanMinors) {
        if (!m) continue;
        if (m.english) m.name = m.english;
        if (m.grade) m.grade = translateMetaText(m.grade);
        if (m.note) m.note = translateMetaText(m.note);
        if (Array.isArray(m.groups)) {
          for (const g of m.groups) {
            if (!g) continue;
            if (g.title) g.title = translateMetaText(g.title);
            if (g.note) g.note = translateMetaText(g.note);
            if (g.rule) g.rule = translateMetaText(g.rule);
            if (Array.isArray(g.rows)) {
              for (const row of g.rows) {
                if (!Array.isArray(row)) continue;
                row[1] = resolveEnCourse(row[0], row[1]);
                if (row[3]) row[3] = translateMetaText(row[3]);
                if (Object.hasOwn(MINOR_PREREQUISITE_EN, row[4])) row[4] = MINOR_PREREQUISITE_EN[row[4]];
              }
            }
          }
        }
      }
    }
  }

  // 应用英文培养方案。
  function applyEnglishAppPlans() {
    if (typeof GPAwayMajors !== 'undefined' && GPAwayMajors && typeof GPAwayMajors === 'object') {
      for (const [key, major] of Object.entries(GPAwayMajors)) {
        if (!major) continue;
        if (MAJOR_EN[key]) major.name = MAJOR_EN[key];
        if (major.college && COLLEGE_EN[major.college]) major.college = COLLEGE_EN[major.college];
        if (major.terms && typeof major.terms === 'object') {
          for (const rows of Object.values(major.terms)) {
            if (!Array.isArray(rows)) continue;
            for (const row of rows) {
              if (!Array.isArray(row)) continue;
              row[1] = resolveEnCourse(row[0], row[1]);
              if (row[3] && CATEGORY_EN[row[3]]) row[3] = CATEGORY_EN[row[3]];
            }
          }
        }
      }
    }

    if (typeof minorPlans !== 'undefined' && Array.isArray(minorPlans)) {
      for (const m of minorPlans) {
        if (!m) continue;
        if (m.source) m.name = m.source;
        if (m.credits) m.credits = translateCreditsLabel(m.credits);
        if (Object.hasOwn(MINOR_CREDIT_NOTE_EN, m.creditNote)) m.creditNote = MINOR_CREDIT_NOTE_EN[m.creditNote];
        if (Array.isArray(m.groups)) {
          for (const g of m.groups) {
            if (!g) continue;
            if (g.title) g.title = translateMetaText(g.title);
            if (g.note) g.note = translateMetaText(g.note);
            if (Array.isArray(g.courses)) {
              for (const row of g.courses) {
                if (!Array.isArray(row)) continue;
                row[1] = resolveEnCourse(row[0], row[1]);
                if (row[3]) row[3] = translateMetaText(row[3]);
              }
            }
          }
        }
      }
    }
  }

  const ext = {
    MAJOR_EN,
    COLLEGE_EN,
    CATEGORY_EN,
    CHINA_TITLE_EN,
    PLACEHOLDER_EN,
    TEXT_MAP_EN,
    translateMetaText,
    translateGroupTitle,
    translateGradeReq,
    applyEnglishCatalog,
    applyEnglishAppPlans,
    resolveEnCourse
  };

  if (typeof window !== 'undefined') {
    window.GPAwayI18n = Object.assign(window.GPAwayI18n || {}, ext);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ext;
  }
})();
