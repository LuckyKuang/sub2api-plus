export default {
  batchImageGuide: {
    title: '图片批量生成',
    description: '一次提交多条提示词，任务完成后可统一下载图片结果'
  },
  // Home Page
  home: {
    viewOnGithub: '在 GitHub 上查看',
    viewDocs: '查看文档',
    docs: '文档',
    switchToLight: '切换到浅色模式',
    switchToDark: '切换到深色模式',
    dashboard: '控制台',
    login: '登录',
    getStarted: '立即开始',
    goToDashboard: '进入控制台',
    // 新增：面向用户的价值主张
    heroBadge: 'AI API 网关',
    heroSubtitle: '一个密钥，接入所有模型',
    heroDescription: '通过一个兼容 OpenAI 的端点调用 Claude、GPT、Gemini 等主流模型；账号池自动故障转移，Token 级用量与计费清晰可见。',
    previewLabel: '网关请求预览',
    tags: {
      subscriptionToApi: '订阅转 API',
      stickySession: '会话保持',
      realtimeBilling: '按量计费'
    },
    stats: {
      protocols: { value: 'OpenAI · Claude · Gemini', label: '兼容网关协议' },
      accounts: { value: 'OAuth + API Key', label: '上游账号类型' },
      billing: { value: 'Token 级', label: '用量统计与计费' }
    },
    featuresSection: {
      title: '一个端点，承载完整能力',
      subtitle: '账号池、调度、计费与监控，全部运行在同一个兼容网关之后。'
    },
    features: {
      unifiedGateway: '一个端点，调用所有模型',
      unifiedGatewayDesc: '签发一个密钥，即可用 OpenAI、Claude 或 Gemini 兼容请求调用全部已接入模型。',
      multiAccount: '自动故障转移',
      multiAccountDesc: '汇总多个上游账号并智能分流，失败时自动切换到下一个可用账号。',
      balanceQuota: '透明计费',
      balanceQuotaDesc: 'Token 级用量、配额、余额与分组倍率集中在一个控制台，一目了然。',
      subscription: '订阅转 API 密钥',
      subscriptionDesc: '将订阅账号转换为带分组、限额与有效期的 API 密钥。',
      channelMonitor: '渠道健康监控',
      channelMonitorDesc: '实时观察上游延迟与可用性，提供状态页与事件记录。',
      modelPlaza: '模型广场',
      modelPlazaDesc: '接入前先浏览可用模型、平台支持情况与价格。'
    },
    providers: {
      title: '已支持的 AI 模型',
      description: '一个 API，多种选择',
      supported: '已支持',
      soon: '即将推出',
      claude: 'Claude',
      gemini: 'Gemini',
      antigravity: 'Antigravity',
      more: '更多'
    },
    steps: {
      title: '三步开始使用',
      subtitle: '从创建密钥到完成路由与计费，只需几分钟。',
      one: {
        title: '创建 API 密钥',
        desc: '登录控制台，签发带有独立额度、分组与限额的平台密钥。'
      },
      two: {
        title: '接入兼容端点',
        desc: '使用 OpenAI、Claude 或 Gemini 兼容客户端与密钥接入网关，无需改造现有代码。'
      },
      three: {
        title: '查看用量与扩展',
        desc: '跟踪 Token 用量、费用与渠道健康；账号池自动故障转移并保持会话粘性。'
      }
    },
    // CTA 区块
    cta: {
      title: '现在开始构建',
      description: '注册账号并获取密钥，通过一个网关调用所有已接入模型。',
      button: '免费注册'
    },
    footer: {
      allRightsReserved: '保留所有权利。',
      product: '产品',
      resources: '资源',
      keyUsage: 'API Key 用量查询'
    }
  },

  // Key Usage Query Page
  keyUsage: {
    title: 'API Key 用量查询',
    subtitle: '输入您的 API Key 以查看实时消费金额与使用状态',
    placeholder: 'sk-ant-mirror-xxxxxxxxxxxx',
    query: '查询',
    querying: '查询中...',
    privacyNote: '您的 Key 仅在浏览器本地处理，不会被存储',
    dateRange: '统计范围:',
    dateRangeToday: '今日',
    dateRange7d: '7 天',
    dateRange30d: '30 天',
    dateRange90d: '90 天',
    dateRangeCustom: '自定义',
    apply: '应用',
    used: '已使用',
    detailInfo: '详细信息',
    tokenStats: 'Token 统计',
    dailyDetail: '按日明细',
    modelStats: '模型用量统计',
    // Table headers
    date: '日期',
    model: '模型',
    requests: '请求数',
    inputTokens: '输入 Tokens',
    outputTokens: '输出 Tokens',
    cacheCreationTokens: '缓存创建',
    cacheReadTokens: '缓存读取',
    cacheWriteTokens: '缓存写入',
    totalTokens: '总 Tokens',
    cost: '费用',
    // Status
    quotaMode: 'Key 限额模式',
    walletBalance: '钱包余额',
    // Ring card titles
    totalQuota: '总额度',
    limit5h: '5 小时限额',
    limitDaily: '日限额',
    limit7d: '7 天限额',
    limitWeekly: '周限额',
    limitMonthly: '月限额',
    // Detail rows
    remainingQuota: '剩余额度',
    expiresAt: '过期时间',
    todayExpires: '(今日到期)',
    daysLeft: '({days} 天)',
    usedQuota: '已用额度',
    resetNow: '即将重置',
    subscriptionType: '订阅类型',
    billingType: '计费方式',
    subscriptionExpires: '订阅到期',
    // Usage stat cells
    todayRequests: '今日请求',
    todayInputTokens: '今日输入',
    todayOutputTokens: '今日输出',
    todayTokens: '今日 Tokens',
    todayCacheCreation: '今日缓存创建',
    todayCacheRead: '今日缓存读取',
    todayCost: '今日费用',
    rpmTpm: 'RPM / TPM',
    totalRequests: '累计请求',
    totalInputTokens: '累计输入',
    totalOutputTokens: '累计输出',
    totalTokensLabel: '累计 Tokens',
    totalCacheCreation: '累计缓存创建',
    totalCacheRead: '累计缓存读取',
    totalCost: '累计费用',
    avgDuration: '平均耗时',
    // Messages
    enterApiKey: '请输入 API Key',
    querySuccess: '查询成功',
    queryFailed: '查询失败',
    queryFailedRetry: '查询失败，请稍后重试',
    noDailyUsage: '暂无按日用量数据',
  },

  // Setup Wizard
  setup: {
    title: 'Sub2API Plus 安装向导',
    description: '配置您的 Sub2API Plus 实例',
    database: {
      title: '数据库配置',
      description: '连接到您的 PostgreSQL 数据库',
      host: '主机',
      port: '端口',
      username: '用户名',
      password: '密码',
      databaseName: '数据库名称',
      sslMode: 'SSL 模式',
      passwordPlaceholder: '密码',
      ssl: {
        disable: '禁用',
        require: '要求',
        verifyCa: '验证 CA',
        verifyFull: '完全验证'
      }
    },
    redis: {
      title: 'Redis 配置',
      description: '连接到您的 Redis 服务器',
      host: '主机',
      port: '端口',
      username: '用户名（可选）',
      password: '密码（可选）',
      database: '数据库',
      usernamePlaceholder: '默认用户留空',
      passwordPlaceholder: '密码',
      enableTls: '启用 TLS',
      enableTlsHint: '连接 Redis 时使用 TLS（公共 CA 证书）'
    },
    admin: {
      title: '管理员账户',
      description: '创建您的管理员账户',
      email: '邮箱',
      password: '密码',
      confirmPassword: '确认密码',
      passwordPlaceholder: '8–72 字节（UTF-8）',
      passwordLengthError: '密码必须为 8–72 个 UTF-8 字节，中文等字符可能占用多个字节。',
      confirmPasswordPlaceholder: '确认密码',
      passwordMismatch: '密码不匹配'
    },
    ready: {
      title: '准备安装',
      description: '检查您的配置并完成安装',
      database: '数据库',
      redis: 'Redis',
      adminEmail: '管理员邮箱'
    },
    status: {
      testing: '测试中...',
      success: '连接成功',
      testConnection: '测试连接',
      installing: '安装中...',
      completeInstallation: '完成安装',
      completed: '安装完成！',
      redirecting: '正在跳转到登录页面...',
      restarting: '服务正在重启，请稍候...',
      timeout: '服务重启时间超出预期，请手动刷新页面。'
    }
  },

  // Common
}
