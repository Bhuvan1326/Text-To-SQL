export type UiLanguage = "en" | "hi" | "mr";

export interface Dictionary {
  nav: { workspace: string; start: string; docs: string };
  landing: {
    eyebrow: string;
    heroTitle: string;
    heroSubtitle: string;
    heroNote: string;
    ctaStart: string;
    ctaLearn: string;
    modesTitle: string;
    modesSubtitle: string;
    securityTitle: string;
    securityBody: string;
    languagesTitle: string;
    dialectsTitle: string;
  };
  modes: {
    generator: string;
    generatorDesc: string;
    schemaOnly: string;
    schemaOnlyDesc: string;
    privateExecution: string;
    privateExecutionDesc: string;
  };
  sidebar: {
    mode: string;
    database: string;
    schema: string;
    privacy: string;
    settings: string;
  };
  schema: {
    title: string;
    pasteDDL: string;
    uploadDatabase: string;
    manualEntry: string;
    ddlPlaceholder: string;
    parseButton: string;
    uploading: string;
    parsing: string;
    explorerEmpty: string;
    explorerTitle: string;
    sensitiveColumn: string;
    sensitiveApproved: string;
    deleteUpload: string;
    tablesFound: string;
    connectionOptional: string;
    useForGeneration: string;
  };
  query: {
    title: string;
    placeholder: string;
    generate: string;
    generating: string;
    inputLanguage: string;
    outputLanguage: string;
    dialect: string;
    resetLabel: string;
    shortcutHint: string;
    noSchemaYet: string;
    noSchemaHint: string;
  };
  result: {
    generatedQuery: string;
    explanation: string;
    tablesUsed: string;
    columnsUsed: string;
    assumptions: string;
    confidence: string;
    warnings: string;
    safetyValidated: string;
    safetyFailed: string;
    syntaxOnlyValidated: string;
    noSchemaInfo: string;
    inferredIdentifiers: string;
    noSchemaBadge: string;
    targetDialect: string;
    copy: string;
    copied: string;
    download: string;
    edit: string;
    format: string;
    validate: string;
    execute: string;
    followUp: string;
    followUpPlaceholder: string;
    complexity: string;
    complexityEasy: string;
    complexityMedium: string;
    complexityHard: string;
    complexityExpert: string;
    semanticValidation: string;
    semanticVerified: string;
    executionNotEligible: string;
  };
  clarification: {
    title: string;
    body: string;
    respond: string;
  };
  sensitiveApproval: {
    title: string;
    intro: string;
    table: string;
    column: string;
    type: string;
    reason: string;
    approve: string;
    cancel: string;
    grantedNote: string;
  };
  confirm: {
    title: string;
    database: string;
    operation: string;
    tables: string;
    maxRows: string;
    readOnlyNote: string;
    cancel: string;
    execute: string;
  };
  results: {
    title: string;
    rows: string;
    executionTime: string;
    truncatedNote: string;
    empty: string;
    exportCsv: string;
    showTable: string;
    showChart: string;
  };
  privacy: {
    title: string;
    databaseUploaded: string;
    schemaSentToCloud: string;
    rowsSentToCloud: string;
    historyEnabled: string;
    telemetryEnabled: string;
    sessionExpiry: string;
    fileRetention: string;
    deleteSession: string;
    deleteConfirm: string;
    yes: string;
    no: string;
  };
  common: {
    loading: string;
    error: string;
    tryAgain: string;
    cancel: string;
    confirm: string;
    close: string;
    lightMode: string;
    darkMode: string;
  };
}

const en: Dictionary = {
  nav: { workspace: "Workspace", start: "Start Workspace", docs: "How it works" },
  landing: {
    eyebrow: "Privacy-first · multilingual · read-only by design",
    heroTitle: "Ask your data. In plain language.",
    heroSubtitle:
      "Text-To-SQL turns a plain-language question into a database query — validated, explained, and sealed safe before anything ever runs.",
    heroNote: "You can generate queries without ever uploading a database.",
    ctaStart: "Start Workspace",
    ctaLearn: "See how validation works",
    modesTitle: "Three ways to work",
    modesSubtitle: "Choose how much Text-To-SQL gets to see.",
    securityTitle: "Nothing runs until it's sealed",
    securityBody:
      "Every generated query is parsed into a structure, checked against an allow-list of safe read-only operations, and stamped only if it passes. Destructive statements, multi-statement injections, and unauthorized tables are rejected before they ever reach a database.",
    languagesTitle: "Ask in your language",
    dialectsTitle: "Speak your database's dialect"
  },
  modes: {
    generator: "Query Generator",
    generatorDesc: "Generate queries without accessing a database.",
    schemaOnly: "Schema-Only",
    schemaOnlyDesc: "Generate queries using schema metadata only. No database rows are available.",
    privateExecution: "Private Execution",
    privateExecutionDesc: "Use a private database and execute validated, read-only queries."
  },
  sidebar: {
    mode: "Mode",
    database: "Database",
    schema: "Schema",
    privacy: "Privacy",
    settings: "Settings"
  },
  schema: {
    title: "Schema",
    pasteDDL: "Paste DDL",
    uploadDatabase: "Upload database",
    manualEntry: "Enter manually",
    ddlPlaceholder:
      "CREATE TABLE employees (\n  id INTEGER PRIMARY KEY,\n  name TEXT,\n  salary NUMERIC\n);",
    parseButton: "Parse schema",
    uploading: "Uploading and inspecting…",
    parsing: "Parsing…",
    explorerEmpty: "No schema yet. Paste DDL or upload a database to begin.",
    explorerTitle: "Schema explorer",
    sensitiveColumn: "excluded from AI context by default",
    sensitiveApproved: "approved for this query",
    deleteUpload: "Remove",
    tablesFound: "tables found",
    connectionOptional:
      "Database connection is optional. You can generate queries without connecting to a database. Connect only when you want to inspect a live database or execute queries against actual records.",
    useForGeneration: "Use this schema when generating queries"
  },
  query: {
    title: "Ask a question",
    placeholder: "Show the top 10 employees by salary.",
    generate: "Generate",
    generating: "Generating…",
    inputLanguage: "Ask in",
    outputLanguage: "Explain in",
    dialect: "Dialect",
    resetLabel: "Clear",
    shortcutHint: "⌘/Ctrl + Enter to generate",
    noSchemaYet: "Add a schema first — paste DDL or upload a database.",
    noSchemaHint:
      "No schema loaded — table and column names will be inferred. You can generate queries for any dialect without connecting a database."
  },
  result: {
    generatedQuery: "Generated query",
    explanation: "Explanation",
    tablesUsed: "Tables used",
    columnsUsed: "Columns used",
    assumptions: "Assumptions",
    confidence: "Confidence",
    warnings: "Warnings",
    safetyValidated: "Validated · read-only",
    safetyFailed: "Failed validation",
    syntaxOnlyValidated: "Syntax validated · read-only",
    noSchemaInfo:
      "No schema provided. The query is generated using inferred table and column names. Replace inferred identifiers with your actual database identifiers before execution.",
    inferredIdentifiers: "Inferred identifiers",
    noSchemaBadge: "No schema",
    targetDialect: "Target dialect",
    copy: "Copy",
    copied: "Copied",
    download: "Download",
    edit: "Edit",
    format: "Format",
    validate: "Re-validate",
    execute: "Execute",
    followUp: "Ask a follow-up",
    followUpPlaceholder: "Only from the Pune department.",
    complexity: "Complexity",
    complexityEasy: "Easy",
    complexityMedium: "Medium",
    complexityHard: "Hard",
    complexityExpert: "Expert",
    semanticValidation: "Semantic validation",
    semanticVerified: "All requested clauses are present in the generated query.",
    executionNotEligible:
      "This query is not eligible for execution — identifiers or relationships could not be fully verified."
  },
  clarification: {
    title: "One more detail",
    body: "Text-To-SQL needs clarification before it can generate a safe query.",
    respond: "Send clarification"
  },
  sensitiveApproval: {
    title: "Sensitive column approval",
    intro:
      "The following column(s) are classified as sensitive and excluded from AI context by default. Approving makes them available to the AI for this query only.",
    table: "Table",
    column: "Column",
    type: "Type",
    reason: "Reason",
    approve: "Approve for this query",
    cancel: "Cancel",
    grantedNote: "Sensitive-column approval granted for this query."
  },
  confirm: {
    title: "Private Execution",
    database: "Database",
    operation: "Operation",
    tables: "Tables",
    maxRows: "Maximum rows",
    readOnlyNote: "Execution is read-only. Nothing is written or changed.",
    cancel: "Cancel",
    execute: "Execute"
  },
  results: {
    title: "Results",
    rows: "rows",
    executionTime: "execution time",
    truncatedNote: "Result was truncated to the row limit.",
    empty: "This query returned no rows.",
    exportCsv: "Export CSV",
    showTable: "Table",
    showChart: "Chart"
  },
  privacy: {
    title: "Privacy",
    databaseUploaded: "Database uploaded",
    schemaSentToCloud: "Schema sent to cloud model",
    rowsSentToCloud: "Rows sent to cloud model",
    historyEnabled: "Query history",
    telemetryEnabled: "Telemetry",
    sessionExpiry: "Session expires",
    fileRetention: "Uploaded files are temporary and deleted with this session.",
    deleteSession: "Delete session data",
    deleteConfirm:
      "This permanently deletes your session, schema, and any uploaded database. Continue?",
    yes: "Delete everything",
    no: "Keep session"
  },
  common: {
    loading: "Loading…",
    error: "Something went wrong.",
    tryAgain: "Try again",
    cancel: "Cancel",
    confirm: "Confirm",
    close: "Close",
    lightMode: "Light mode",
    darkMode: "Dark mode"
  }
};

const hi: Dictionary = {
  nav: { workspace: "वर्कस्पेस", start: "वर्कस्पेस शुरू करें", docs: "यह कैसे काम करता है" },
  landing: {
    eyebrow: "गोपनीयता-प्रथम · बहुभाषी · केवल-पठन डिज़ाइन",
    heroTitle: "अपने डेटा से पूछें। सामान्य भाषा में।",
    heroSubtitle:
      "Text-To-SQL सामान्य भाषा के प्रश्न को डेटाबेस क्वेरी में बदलता है — चलाने से पहले सत्यापित, समझाया और सील किया जाता है।",
    heroNote: "आप बिना कोई डेटाबेस अपलोड किए क्वेरी बना सकते हैं।",
    ctaStart: "वर्कस्पेस शुरू करें",
    ctaLearn: "सत्यापन कैसे काम करता है देखें",
    modesTitle: "काम करने के तीन तरीके",
    modesSubtitle: "चुनें कि Text-To-SQL को कितना देखने दिया जाए।",
    securityTitle: "सील होने तक कुछ नहीं चलता",
    securityBody:
      "हर जनरेट की गई क्वेरी को संरचना में पार्स किया जाता है, सुरक्षित केवल-पठन संचालन की अनुमति-सूची से जांचा जाता है, और पास होने पर ही सील की जाती है।",
    languagesTitle: "अपनी भाषा में पूछें",
    dialectsTitle: "अपने डेटाबेस की भाषा बोलें"
  },
  modes: {
    generator: "क्वेरी जनरेटर",
    generatorDesc: "डेटाबेस तक पहुंच के बिना क्वेरी बनाएं।",
    schemaOnly: "केवल-स्कीमा",
    schemaOnlyDesc:
      "केवल स्कीमा मेटाडेटा का उपयोग करके क्वेरी बनाएं। कोई डेटाबेस पंक्तियाँ उपलब्ध नहीं हैं।",
    privateExecution: "निजी निष्पादन",
    privateExecutionDesc: "एक निजी डेटाबेस का उपयोग करें और सत्यापित, केवल-पठन क्वेरी चलाएं।"
  },
  sidebar: {
    mode: "मोड",
    database: "डेटाबेस",
    schema: "स्कीमा",
    privacy: "गोपनीयता",
    settings: "सेटिंग्स"
  },
  schema: {
    title: "स्कीमा",
    pasteDDL: "DDL पेस्ट करें",
    uploadDatabase: "डेटाबेस अपलोड करें",
    manualEntry: "मैन्युअल रूप से दर्ज करें",
    ddlPlaceholder:
      "CREATE TABLE employees (\n  id INTEGER PRIMARY KEY,\n  name TEXT,\n  salary NUMERIC\n);",
    parseButton: "स्कीमा पार्स करें",
    uploading: "अपलोड और जाँच हो रही है…",
    parsing: "पार्स हो रहा है…",
    explorerEmpty: "अभी कोई स्कीमा नहीं है। DDL पेस्ट करें या डेटाबेस अपलोड करें।",
    explorerTitle: "स्कीमा एक्सप्लोरर",
    sensitiveColumn: "डिफ़ॉल्ट रूप से AI संदर्भ से बाहर रखा गया",
    sensitiveApproved: "इस क्वेरी के लिए स्वीकृत",
    deleteUpload: "हटाएं",
    tablesFound: "टेबल मिलीं",
    connectionOptional:
      "डेटाबेस कनेक्शन वैकल्पिक है। आप डेटाबेस जोड़े बिना क्वेरी जनरेट कर सकते हैं। केवल लाइव डेटाबेस देखने या वास्तविक रिकॉर्ड पर क्वेरी चलाने के लिए कनेक्ट करें।",
    useForGeneration: "क्वेरी जनरेट करते समय इस स्कीमा का उपयोग करें"
  },
  query: {
    title: "एक प्रश्न पूछें",
    placeholder: "सबसे अधिक वेतन वाले 10 कर्मचारियों को दिखाइए।",
    generate: "जनरेट करें",
    generating: "जनरेट हो रहा है…",
    inputLanguage: "इसमें पूछें",
    outputLanguage: "इसमें समझाएं",
    dialect: "डायलेक्ट",
    resetLabel: "साफ़ करें",
    shortcutHint: "जनरेट करने के लिए ⌘/Ctrl + Enter",
    noSchemaYet: "पहले एक स्कीमा जोड़ें — DDL पेस्ट करें या डेटाबेस अपलोड करें।",
    noSchemaHint:
      "कोई स्कीमा नहीं — टेबल और कॉलम के नाम अनुमानित होंगे। आप बिना डेटाबेस जोड़े किसी भी डायलेक्ट के लिए क्वेरी जनरेट कर सकते हैं।"
  },
  result: {
    generatedQuery: "जनरेट की गई क्वेरी",
    explanation: "व्याख्या",
    tablesUsed: "उपयोग की गई टेबल",
    columnsUsed: "उपयोग किए गए कॉलम",
    assumptions: "मान्यताएं",
    confidence: "विश्वास",
    warnings: "चेतावनियाँ",
    safetyValidated: "सत्यापित · केवल-पठन",
    safetyFailed: "सत्यापन विफल",
    syntaxOnlyValidated: "सिंटैक्स सत्यापित · केवल-पठन",
    noSchemaInfo:
      "कोई स्कीमा नहीं दी गई। क्वेरी अनुमानित टेबल और कॉलम नामों से जनरेट की गई है। निष्पादन से पहले अनुमानित पहचानकर्ताओं को अपने वास्तविक डेटाबेस पहचानकर्ताओं से बदलें।",
    inferredIdentifiers: "अनुमानित पहचानकर्ता",
    noSchemaBadge: "कोई स्कीमा नहीं",
    targetDialect: "लक्ष्य डायलेक्ट",
    copy: "कॉपी करें",
    copied: "कॉपी किया गया",
    download: "डाउनलोड करें",
    edit: "संपादित करें",
    format: "फ़ॉर्मेट करें",
    validate: "पुनः सत्यापित करें",
    execute: "निष्पादित करें",
    followUp: "फॉलो-अप पूछें",
    followUpPlaceholder: "केवल पुणे विभाग से।",
    complexity: "जटिलता",
    complexityEasy: "सरल",
    complexityMedium: "मध्यम",
    complexityHard: "कठिन",
    complexityExpert: "विशेषज्ञ",
    semanticValidation: "सिमेंटिक सत्यापन",
    semanticVerified: "अनुरोधित सभी क्लॉज़ जनरेट की गई क्वेरी में मौजूद हैं।",
    executionNotEligible:
      "यह क्वेरी निष्पादन के लिए योग्य नहीं है — पहचानकर्ता या संबंध पूरी तरह सत्यापित नहीं हो सके।"
  },
  clarification: {
    title: "एक और जानकारी चाहिए",
    body: "सुरक्षित क्वेरी बनाने से पहले Text-To-SQL को स्पष्टीकरण चाहिए।",
    respond: "स्पष्टीकरण भेजें"
  },
  sensitiveApproval: {
    title: "संवेदनशील कॉलम स्वीकृति",
    intro:
      "निम्न कॉलम संवेदनशील वर्गीकृत हैं और डिफ़ॉल्ट रूप से AI संदर्भ से बाहर रखे गए हैं। स्वीकृति उन्हें केवल इस क्वेरी के लिए AI को उपलब्ध कराती है।",
    table: "तालिका",
    column: "कॉलम",
    type: "प्रकार",
    reason: "कारण",
    approve: "इस क्वेरी के लिए स्वीकृत करें",
    cancel: "रद्द करें",
    grantedNote: "इस क्वेरी के लिए संवेदनशील-कॉलम स्वीकृति दी गई।"
  },
  confirm: {
    title: "निजी निष्पादन",
    database: "डेटाबेस",
    operation: "ऑपरेशन",
    tables: "टेबल",
    maxRows: "अधिकतम पंक्तियाँ",
    readOnlyNote: "निष्पादन केवल-पठन है। कुछ भी लिखा या बदला नहीं जाता।",
    cancel: "रद्द करें",
    execute: "निष्पादित करें"
  },
  results: {
    title: "परिणाम",
    rows: "पंक्तियाँ",
    executionTime: "निष्पादन समय",
    truncatedNote: "परिणाम को पंक्ति सीमा तक छोटा कर दिया गया।",
    empty: "इस क्वेरी से कोई पंक्ति नहीं मिली।",
    exportCsv: "CSV निर्यात करें",
    showTable: "टेबल",
    showChart: "चार्ट"
  },
  privacy: {
    title: "गोपनीयता",
    databaseUploaded: "डेटाबेस अपलोड किया गया",
    schemaSentToCloud: "क्लाउड मॉडल को भेजी गई स्कीमा",
    rowsSentToCloud: "क्लाउड मॉडल को भेजी गई पंक्तियाँ",
    historyEnabled: "क्वेरी इतिहास",
    telemetryEnabled: "टेलीमेट्री",
    sessionExpiry: "सत्र समाप्ति",
    fileRetention: "अपलोड की गई फ़ाइलें अस्थायी हैं और इस सत्र के साथ हटा दी जाती हैं।",
    deleteSession: "सत्र डेटा हटाएं",
    deleteConfirm:
      "यह आपके सत्र, स्कीमा और किसी भी अपलोड किए गए डेटाबेस को स्थायी रूप से हटा देता है। जारी रखें?",
    yes: "सब कुछ हटाएं",
    no: "सत्र रखें"
  },
  common: {
    loading: "लोड हो रहा है…",
    error: "कुछ गलत हो गया।",
    tryAgain: "पुनः प्रयास करें",
    cancel: "रद्द करें",
    confirm: "पुष्टि करें",
    close: "बंद करें",
    lightMode: "लाइट मोड",
    darkMode: "डार्क मोड"
  }
};

const mr: Dictionary = {
  nav: { workspace: "वर्कस्पेस", start: "वर्कस्पेस सुरू करा", docs: "हे कसे कार्य करते" },
  landing: {
    eyebrow: "गोपनीयता-प्रथम · बहुभाषिक · फक्त-वाचनीय रचना",
    heroTitle: "तुमच्या डेटाला विचारा. साध्या भाषेत.",
    heroSubtitle:
      "Text-To-SQL साध्या भाषेतील प्रश्नाचे डेटाबेस क्वेरीत रूपांतर करते — चालवण्याआधी पडताळणी, स्पष्टीकरण आणि शिक्का दिला जातो.",
    heroNote: "तुम्ही कोणताही डेटाबेस अपलोड न करता क्वेरी तयार करू शकता.",
    ctaStart: "वर्कस्पेस सुरू करा",
    ctaLearn: "पडताळणी कशी कार्य करते ते पहा",
    modesTitle: "काम करण्याचे तीन मार्ग",
    modesSubtitle: "Text-To-SQL ला किती पाहू द्यायचे ते निवडा.",
    securityTitle: "शिक्का लागेपर्यंत काहीही चालत नाही",
    securityBody:
      "प्रत्येक तयार केलेली क्वेरी रचनेत विभागली जाते, सुरक्षित फक्त-वाचनीय कार्यांच्या यादीशी तपासली जाते, आणि उत्तीर्ण झाल्यासच शिक्का मिळतो.",
    languagesTitle: "तुमच्या भाषेत विचारा",
    dialectsTitle: "तुमच्या डेटाबेसची भाषा बोला"
  },
  modes: {
    generator: "क्वेरी जनरेटर",
    generatorDesc: "डेटाबेसमध्ये प्रवेश न करता क्वेरी तयार करा.",
    schemaOnly: "फक्त-स्कीमा",
    schemaOnlyDesc:
      "फक्त स्कीमा मेटाडेटा वापरून क्वेरी तयार करा. कोणत्याही डेटाबेस नोंदी उपलब्ध नाहीत.",
    privateExecution: "खाजगी अंमलबजावणी",
    privateExecutionDesc: "खाजगी डेटाबेस वापरा आणि पडताळलेल्या, फक्त-वाचनीय क्वेरी चालवा."
  },
  sidebar: {
    mode: "मोड",
    database: "डेटाबेस",
    schema: "स्कीमा",
    privacy: "गोपनीयता",
    settings: "सेटिंग्ज"
  },
  schema: {
    title: "स्कीमा",
    pasteDDL: "DDL पेस्ट करा",
    uploadDatabase: "डेटाबेस अपलोड करा",
    manualEntry: "स्वहस्ते नोंदवा",
    ddlPlaceholder:
      "CREATE TABLE employees (\n  id INTEGER PRIMARY KEY,\n  name TEXT,\n  salary NUMERIC\n);",
    parseButton: "स्कीमा पार्स करा",
    uploading: "अपलोड आणि तपासणी सुरू आहे…",
    parsing: "पार्स होत आहे…",
    explorerEmpty: "अजून स्कीमा नाही. DDL पेस्ट करा किंवा डेटाबेस अपलोड करा.",
    explorerTitle: "स्कीमा एक्सप्लोरर",
    sensitiveColumn: "डीफॉल्टनुसार AI संदर्भातून वगळले",
    sensitiveApproved: "या क्वेरीसाठी मंजूर",
    deleteUpload: "काढा",
    tablesFound: "टेबल्स सापडली",
    connectionOptional:
      "डेटाबेस कनेक्शन ऐच्छिक आहे. तुम्ही डेटाबेस न जोडता क्वेरी तयार करू शकता. फक्त लाइव्ह डेटाबेस पाहण्यासाठी किंवा प्रत्यक्ष नोंदींवर क्वेरी चालवण्यासाठी कनेक्ट करा.",
    useForGeneration: "क्वेरी तयार करताना हा स्कीमा वापरा"
  },
  query: {
    title: "प्रश्न विचारा",
    placeholder: "सर्वाधिक पगार असलेले १० कर्मचारी दाखवा.",
    generate: "तयार करा",
    generating: "तयार होत आहे…",
    inputLanguage: "यात विचारा",
    outputLanguage: "यात स्पष्ट करा",
    dialect: "डायलेक्ट",
    resetLabel: "साफ करा",
    shortcutHint: "तयार करण्यासाठी ⌘/Ctrl + Enter",
    noSchemaYet: "आधी स्कीमा जोडा — DDL पेस्ट करा किंवा डेटाबेस अपलोड करा.",
    noSchemaHint:
      "स्कीमा नाही — टेबल आणि कॉलमची नावे अंदाजे असतील. तुम्ही डेटाबेस न जोडता कोणत्याही डायलेक्टसाठी क्वेरी तयार करू शकता."
  },
  result: {
    generatedQuery: "तयार केलेली क्वेरी",
    explanation: "स्पष्टीकरण",
    tablesUsed: "वापरलेली टेबल्स",
    columnsUsed: "वापरलेले कॉलम्स",
    assumptions: "गृहीतके",
    confidence: "विश्वासार्हता",
    warnings: "इशारे",
    safetyValidated: "पडताळलेले · फक्त-वाचनीय",
    safetyFailed: "पडताळणी अयशस्वी",
    syntaxOnlyValidated: "सिंटॅक्स पडताळले · फक्त-वाचनीय",
    noSchemaInfo:
      "स्कीमा दिलेला नाही. क्वेरी अंदाजे टेबल आणि कॉलम नावांनी तयार केली आहे. अंमलबजावणीपूर्वी अंदाजे ओळखी तुमच्या प्रत्यक्ष डेटाबेस ओळींनी बदला.",
    inferredIdentifiers: "अंदाजे ओळखी",
    noSchemaBadge: "स्कीमा नाही",
    targetDialect: "लक्ष्य डायलेक्ट",
    copy: "कॉपी करा",
    copied: "कॉपी झाले",
    download: "डाउनलोड करा",
    edit: "संपादित करा",
    format: "फॉरमॅट करा",
    validate: "पुन्हा पडताळा",
    execute: "अंमलात आणा",
    followUp: "पुढील प्रश्न विचारा",
    followUpPlaceholder: "फक्त पुणे विभागातील.",
    complexity: "गुंतागुंत",
    complexityEasy: "सोपे",
    complexityMedium: "मध्यम",
    complexityHard: "कठीण",
    complexityExpert: "तज्ज्ञ",
    semanticValidation: "सिमेंटिक पडताळणी",
    semanticVerified: "विनंती केलेले सर्व खंड तयार केलेल्या क्वेरीमध्ये आहेत.",
    executionNotEligible:
      "ही क्वेरी अंमलबजावणीसाठी पात्र नाही — ओळखी किंवा संबंध पूर्णपणे पडताळता आले नाहीत."
  },
  clarification: {
    title: "आणखी एक तपशील हवा",
    body: "सुरक्षित क्वेरी तयार करण्यापूर्वी Text-To-SQL ला स्पष्टीकरण हवे आहे.",
    respond: "स्पष्टीकरण पाठवा"
  },
  sensitiveApproval: {
    title: "संवेदनशील स्तंभ मंजुरी",
    intro:
      "खालील स्तंभ संवेदनशील म्हणून वर्गीकृत आहेत आणि डीफॉल्टनुसार AI संदर्भातून वगळले आहेत. मंजुरी त्यांना फक्त या क्वेरीसाठी AI ला उपलब्ध करून देते.",
    table: "तक्ता",
    column: "स्तंभ",
    type: "प्रकार",
    reason: "कारण",
    approve: "या क्वेरीसाठी मंजूर करा",
    cancel: "रद्द करा",
    grantedNote: "या क्वेरीसाठी संवेदनशील-स्तंभ मंजुरी दिली गेली."
  },
  confirm: {
    title: "खाजगी अंमलबजावणी",
    database: "डेटाबेस",
    operation: "कार्य",
    tables: "टेबल्स",
    maxRows: "कमाल नोंदी",
    readOnlyNote: "अंमलबजावणी फक्त-वाचनीय आहे. काहीही लिहिले किंवा बदलले जात नाही.",
    cancel: "रद्द करा",
    execute: "अंमलात आणा"
  },
  results: {
    title: "निकाल",
    rows: "नोंदी",
    executionTime: "अंमलबजावणी वेळ",
    truncatedNote: "निकाल नोंद मर्यादेपर्यंत लहान केला गेला.",
    empty: "या क्वेरीतून कोणतीही नोंद मिळाली नाही.",
    exportCsv: "CSV निर्यात करा",
    showTable: "टेबल",
    showChart: "चार्ट"
  },
  privacy: {
    title: "गोपनीयता",
    databaseUploaded: "डेटाबेस अपलोड केला",
    schemaSentToCloud: "क्लाउड मॉडेलला पाठवलेली स्कीमा",
    rowsSentToCloud: "क्लाउड मॉडेलला पाठवलेल्या नोंदी",
    historyEnabled: "क्वेरी इतिहास",
    telemetryEnabled: "टेलिमेट्री",
    sessionExpiry: "सत्र कालबाह्यता",
    fileRetention: "अपलोड केलेल्या फाइल्स तात्पुरत्या असतात आणि या सत्रासोबत हटवल्या जातात.",
    deleteSession: "सत्र डेटा हटवा",
    deleteConfirm:
      "हे तुमचे सत्र, स्कीमा आणि कोणताही अपलोड केलेला डेटाबेस कायमचा हटवते. सुरू ठेवायचे?",
    yes: "सर्व काही हटवा",
    no: "सत्र ठेवा"
  },
  common: {
    loading: "लोड होत आहे…",
    error: "काहीतरी चुकले.",
    tryAgain: "पुन्हा प्रयत्न करा",
    cancel: "रद्द करा",
    confirm: "पुष्टी करा",
    close: "बंद करा",
    lightMode: "लाइट मोड",
    darkMode: "डार्क मोड"
  }
};

export const dictionaries: Record<UiLanguage, Dictionary> = { en, hi, mr };
