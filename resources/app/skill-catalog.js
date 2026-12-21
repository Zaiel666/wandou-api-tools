(function () {
  const selectedKey = "wandouSelectedSkillV1";
  const fallbacks = [
    { id: "builtin-imagegen", name: "imagegen", description: "根据场景、构图、光线、材质与文字要求整理绘图提示词。", builtin: true, source: "系统", canDelete: false },
    { id: "builtin-design", name: "design", description: "为海报、品牌与视觉系统补充规范化的设计语言。", builtin: true, source: "个人", canDelete: true },
    { id: "builtin-banner", name: "banner-design", description: "针对海报、横幅和社交媒体画面优化构图与排版。", builtin: true, source: "个人", canDelete: true },
    { id: "builtin-prompt", name: "prompt-optimizer", description: "把零散需求整理成明确、完整且可执行的生成提示词。", builtin: true, source: "个人", canDelete: true }
  ];
  const builtinInstructions = {
    "builtin-imagegen": "把用户内容优化为可直接用于图片生成的提示词。保持原意和语言，明确主体、环境、构图、镜头、光线、材质、色彩、风格、画幅以及必须保留的文字。只返回优化后的提示词。",
    "builtin-design": "以专业视觉设计师的方式整理绘图提示词，补齐视觉层级、网格、留白、字体层级、配色和品牌一致性。保持用户指定内容不变，只返回优化后的提示词。",
    "builtin-banner": "针对海报和横幅生成任务优化提示词，明确版式、视觉焦点、文案区域、比例、安全边距与平台适配。只返回可用于生图的最终提示词。",
    "builtin-prompt": "把用户的绘图需求整理为清晰、无占位符、可直接执行的提示词。保持原意，消除冲突和歧义，只返回最终提示词。"
  };

  // Display-only aliases. Source names, IDs, original instructions and files stay unchanged.
  const labels = {
    "banner-design": ["横幅与海报设计", "为广告、社交平台和网站横幅安排文案、图片和视觉重点。"],
    "brand": ["品牌设计", "整理品牌标志、配色、视觉风格和对外文案的表达方式。"],
    "imagegen": ["图片生成与编辑", "根据描述绘制图片，或按要求调整已有图片。"],
    "design": ["视觉设计", "规划品牌、版式、颜色和界面组件的视觉规范。"],
    "prompt-optimizer": ["提示词优化", "把简短需求改写成清晰、可执行的提示词。"],
    "diffuse-glow-illustration": ["柔光插画", "把已有图片转为柔和发光的简约插画。"],
    "weijing-one-click-detail": ["电商详情页制作", "根据商品资料制作淘宝、天猫商品详情页。"],
    "improve-ui": ["界面检查与优化", "对照已有设计找出页面问题并提出修改方案。"],
    "personal-software-design": ["个人软件开发流程", "按照指定流程设计、修改和验证软件。"],
    "apple-design": ["苹果风格界面设计", "参考苹果平台的布局和动效习惯设计界面。"],
    "ui-styling": ["界面样式设计", "为网页组件设置布局、配色、间距和交互状态。"],
    "ui-ux-pro-max": ["界面与交互设计", "查找适合项目的配色、字体、布局和交互建议。"],
    "create-design-md": ["设计规范文档", "从现有项目整理并更新设计规范文件。"],
    "design-system": ["设计系统", "统一颜色、字号、组件规格和使用规则。"],
    "design-taste-frontend": ["网页视觉优化", "调整网站的排版、层次和视觉风格。"],
    "frontend-design": ["网页界面设计", "设计并实现网页布局、组件和交互。"],
    "algorithmic-art": ["算法艺术", "用代码和可调参数生成图案、纹理和动态作品。"],
    "brand-guidelines": ["品牌视觉规范", "把指定品牌的字体和颜色应用到设计稿。"],
    "canvas-design": ["画布设计", "在画布上制作海报、插图和静态视觉作品。"],
    "internal-comms": ["内部沟通文案", "撰写团队通知、项目进展和内部报告。"],
    "mcp-builder": ["工具连接服务开发", "创建 MCP 服务，让助手调用指定工具或数据源。"],
    "skill-creator": ["技能创建与改进", "编写技能说明，测试执行效果并改进使用流程。"],
    "slack-gif-creator": ["聊天动图制作", "制作适合在 Slack 中发送的 GIF 动图。"],
    "theme-factory": ["主题样式工具", "为演示文稿、文档和网页应用统一配色和字体。"],
    "web-artifacts-builder": ["交互网页制作", "组合网页组件，制作可操作的页面和小工具。"],
    "webapp-testing": ["网页功能测试", "操作浏览器验证页面功能并记录错误和截图。"],
    "doc-coauthoring": ["协作文档写作", "按步骤整理资料、撰写文档并核对读者能否理解。"],
    "claude-api": ["Claude 接口开发", "在软件中接入和使用 Claude 模型服务。"],
    "pdf": ["PDF 文档处理", "读取、生成、合并和拆分 PDF 文档。"],
    "xlsx": ["电子表格处理", "整理工作表、公式和图表，处理表格数据。"],
    "docx": ["Word 文档处理", "创建、编辑和排版 Word 文档。"],
    "pptx": ["演示文稿制作", "制作和修改幻灯片的文字、图片与版式。"]
  };
  function translate(skill) {
    const name = String(skill?.name || skill?.directoryName || "").trim();
    const key = name.toLowerCase();
    const row = Object.hasOwn(labels,key) ? labels[key] : [];
    const source = String(skill?.description || "").trim();
    const chinese = /\p{Script=Han}/u.test(source) && source !== "已安装的本地 Skill";
    return {title:row[0] || name, explanation:chinese ? source : row[1] || "暂无中文释义，请查看原文。"};
  }
  // The two canvas menus are positioned in scaled node coordinates.
  function fitPicker(menu, canvas) {
    const anchor = menu?.offsetParent;
    const list = menu?.querySelector(".generator-skill-options");
    if (!anchor || !list || !canvas) return;
    const rect = anchor.getBoundingClientRect(), bounds = canvas.getBoundingClientRect();
    const scale = rect.width / anchor.offsetWidth || 1;
    const above = (rect.top - Math.max(0, bounds.top)) / scale - 12;
    const below = (Math.min(innerHeight, bounds.bottom) - rect.bottom) / scale - 12;
    // Leave space for the hovered row's description to expand.
    const up = below < Math.min(360, menu.offsetHeight + 48) && above > below;
    const room = Math.min(360, up ? above : below);
    menu.style.top = up ? "auto" : "";
    menu.style.bottom = up ? "calc(100% + 7px)" : "";
    list.style.maxHeight = Math.min(300, Math.max(36, room - list.offsetTop - 10)) + "px";
  }
  // The isolated canvas owns its own selection storage and skill reader.
  if (window.document?.currentScript?.hasAttribute("data-labels-only")) {
    if (window.WandouSkills) Object.assign(window.WandouSkills, { translate, fitPicker });
    return;
  }
  async function list(options = {}) {
    try {
      const installed = await window.wandouShell?.listSkills?.({ force: Boolean(options.force) });
      if (Array.isArray(installed) && installed.length) return installed;
    } catch (_error) {}
    return fallbacks.slice();
  }

  async function read(id) {
    try {
      const result = await window.wandouShell?.readSkill?.(id);
      if (result?.success && result.instructions) return result;
    } catch (_error) {}
    const skill = fallbacks.find((item) => item.id === id);
    if (!skill) return { success: false, error: "Skill 不存在或已卸载" };
    return { success: true, skill, instructions: builtinInstructions[id] || builtinInstructions["builtin-prompt"] };
  }

  function getSelected() {
    try { return JSON.parse(localStorage.getItem(selectedKey) || "null"); } catch (_error) { return null; }
  }

  function setSelected(skill) {
    if (!skill) localStorage.removeItem(selectedKey);
    else localStorage.setItem(selectedKey, JSON.stringify({ id: skill.id, name: skill.name, description: skill.description || "" }));
    window.dispatchEvent(new CustomEvent("wandou-skill-selection", { detail: skill || null }));
  }

  window.WandouSkills = { list, read, getSelected, setSelected, selectedKey, fallbacks, translate, fitPicker };
})();
