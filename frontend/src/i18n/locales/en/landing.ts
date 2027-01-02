export default {
  batchImageGuide: {
    title: 'Batch Image Generation',
    description: 'Submit multiple prompts in one job and download the generated images when complete'
  },
  // Home Page
  home: {
    viewOnGithub: 'View on GitHub',
    viewDocs: 'View Documentation',
    docs: 'Docs',
    switchToLight: 'Switch to Light Mode',
    switchToDark: 'Switch to Dark Mode',
    dashboard: 'Dashboard',
    login: 'Login',
    getStarted: 'Get Started',
    goToDashboard: 'Go to Dashboard',
    // User-focused value proposition
    heroBadge: 'AI API Gateway',
    heroSubtitle: 'One key for every model',
    heroDescription: 'Route Claude, GPT, Gemini and more through one OpenAI-compatible endpoint. Pool upstream accounts, fail over automatically, and follow every token with transparent billing.',
    previewLabel: 'Gateway request preview',
    tags: {
      subscriptionToApi: 'Subscription to API',
      stickySession: 'Sticky sessions',
      realtimeBilling: 'Usage-based billing'
    },
    stats: {
      protocols: { value: 'OpenAI · Claude · Gemini', label: 'Compatible gateway protocols' },
      accounts: { value: 'OAuth + API Key', label: 'Upstream account types' },
      billing: { value: 'Token-level', label: 'Usage accounting & billing' }
    },
    featuresSection: {
      title: 'Everything behind one endpoint',
      subtitle: 'Account pools, routing, billing and monitoring run behind one compatible gateway.'
    },
    features: {
      unifiedGateway: 'One endpoint, every model',
      unifiedGatewayDesc: 'Issue a single key and call every connected model with OpenAI-, Claude- or Gemini-compatible requests.',
      multiAccount: 'Automatic failover',
      multiAccountDesc: 'Pool multiple upstream accounts, spread traffic across them and retry on the next healthy account.',
      balanceQuota: 'Transparent billing',
      balanceQuotaDesc: 'Token-level usage, quotas, balance and per-group rates stay visible in one console.',
      subscription: 'Subscriptions to API keys',
      subscriptionDesc: 'Turn subscription accounts into quota-aware API keys with groups, limits and expiry.',
      channelMonitor: 'Live channel health',
      channelMonitorDesc: 'Watch upstream latency and availability with status pages and incident history.',
      modelPlaza: 'Model plaza',
      modelPlazaDesc: 'Browse available models, platform availability and pricing before you connect.'
    },
    providers: {
      title: 'Supported AI Models',
      description: 'One API, multiple providers',
      supported: 'Supported',
      soon: 'Soon',
      claude: 'Claude',
      gemini: 'Gemini',
      antigravity: 'Antigravity',
      more: 'More'
    },
    steps: {
      title: 'Get started in three steps',
      subtitle: 'From key creation to a routed, billed request in minutes.',
      one: {
        title: 'Create an API key',
        desc: 'Sign in to the console and issue a platform key with its own quota, group and limits.'
      },
      two: {
        title: 'Connect your client',
        desc: 'Point your OpenAI-, Claude- or Gemini-compatible client at the gateway with your key. No client rewrite required.'
      },
      three: {
        title: 'Track usage and scale',
        desc: 'Follow token usage, cost and channel health while account pools fail over and keep sessions sticky.'
      }
    },
    // CTA section
    cta: {
      title: 'Start building today',
      description: 'Create an account and get a key to call every connected model through one gateway.',
      button: 'Sign Up Free'
    },
    footer: {
      allRightsReserved: 'All rights reserved.',
      product: 'Product',
      resources: 'Resources',
      keyUsage: 'API Key Usage'
    }
  },

  // Key Usage Query Page
  keyUsage: {
    title: 'API Key Usage',
    subtitle: 'Enter your API Key to view real-time spending and usage status',
    placeholder: 'sk-ant-mirror-xxxxxxxxxxxx',
    query: 'Query',
    querying: 'Querying...',
    privacyNote: 'Your Key is processed locally in the browser and will not be stored',
    dateRange: 'Date Range:',
    dateRangeToday: 'Today',
    dateRange7d: '7 Days',
    dateRange30d: '30 Days',
    dateRange90d: '90 Days',
    dateRangeCustom: 'Custom',
    apply: 'Apply',
    used: 'Used',
    detailInfo: 'Detail Information',
    tokenStats: 'Token Statistics',
    dailyDetail: 'Daily Detail',
    modelStats: 'Model Usage Statistics',
    // Table headers
    date: 'Date',
    model: 'Model',
    requests: 'Requests',
    inputTokens: 'Input Tokens',
    outputTokens: 'Output Tokens',
    cacheCreationTokens: 'Cache Creation',
    cacheReadTokens: 'Cache Read',
    cacheWriteTokens: 'Cache Write',
    totalTokens: 'Total Tokens',
    cost: 'Cost',
    // Status
    quotaMode: 'Key Quota Mode',
    walletBalance: 'Wallet Balance',
    // Ring card titles
    totalQuota: 'Total Quota',
    limit5h: '5-Hour Limit',
    limitDaily: 'Daily Limit',
    limit7d: '7-Day Limit',
    limitWeekly: 'Weekly Limit',
    limitMonthly: 'Monthly Limit',
    // Detail rows
    remainingQuota: 'Remaining Quota',
    expiresAt: 'Expires At',
    todayExpires: '(expires today)',
    daysLeft: '({days} days)',
    usedQuota: 'Used Quota',
    resetNow: 'Resetting soon',
    subscriptionType: 'Subscription Type',
    billingType: 'Billing Type',
    subscriptionExpires: 'Subscription Expires',
    // Usage stat cells
    todayRequests: 'Today Requests',
    todayInputTokens: 'Today Input',
    todayOutputTokens: 'Today Output',
    todayTokens: 'Today Tokens',
    todayCacheCreation: 'Today Cache Creation',
    todayCacheRead: 'Today Cache Read',
    todayCost: 'Today Cost',
    rpmTpm: 'RPM / TPM',
    totalRequests: 'Total Requests',
    totalInputTokens: 'Total Input',
    totalOutputTokens: 'Total Output',
    totalTokensLabel: 'Total Tokens',
    totalCacheCreation: 'Total Cache Creation',
    totalCacheRead: 'Total Cache Read',
    totalCost: 'Total Cost',
    avgDuration: 'Avg Duration',
    // Messages
    enterApiKey: 'Please enter an API Key',
    querySuccess: 'Query successful',
    queryFailed: 'Query failed',
    queryFailedRetry: 'Query failed, please try again later',
    noDailyUsage: 'No daily usage data',
  },

  // Setup Wizard
  setup: {
    title: 'Sub2API Plus Setup',
    description: 'Configure your Sub2API Plus instance',
    database: {
      title: 'Database Configuration',
      description: 'Connect to your PostgreSQL database',
      host: 'Host',
      port: 'Port',
      username: 'Username',
      password: 'Password',
      databaseName: 'Database Name',
      sslMode: 'SSL Mode',
      passwordPlaceholder: 'Password',
      ssl: {
        disable: 'Disable',
        require: 'Require',
        verifyCa: 'Verify CA',
        verifyFull: 'Verify Full'
      }
    },
    redis: {
      title: 'Redis Configuration',
      description: 'Connect to your Redis server',
      host: 'Host',
      port: 'Port',
      username: 'Username (optional)',
      password: 'Password (optional)',
      database: 'Database',
      usernamePlaceholder: 'Leave empty for default user',
      passwordPlaceholder: 'Password',
      enableTls: 'Enable TLS',
      enableTlsHint: 'Use TLS when connecting to Redis (public CA certs)'
    },
    admin: {
      title: 'Admin Account',
      description: 'Create your administrator account',
      email: 'Email',
      password: 'Password',
      confirmPassword: 'Confirm Password',
      passwordPlaceholder: '8–72 bytes (UTF-8)',
      passwordLengthError: 'Password must be 8–72 UTF-8 bytes. Non-ASCII characters may use multiple bytes.',
      confirmPasswordPlaceholder: 'Confirm password',
      passwordMismatch: 'Passwords do not match'
    },
    ready: {
      title: 'Ready to Install',
      description: 'Review your configuration and complete setup',
      database: 'Database',
      redis: 'Redis',
      adminEmail: 'Admin Email'
    },
    status: {
      testing: 'Testing...',
      success: 'Connection Successful',
      testConnection: 'Test Connection',
      installing: 'Installing...',
      completeInstallation: 'Complete Installation',
      completed: 'Installation completed!',
      redirecting: 'Redirecting to login page...',
      restarting: 'Service is restarting, please wait...',
      timeout: 'Service restart is taking longer than expected. Please refresh the page manually.'
    }
  },

  // Common
}
