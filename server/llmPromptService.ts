import fs from "node:fs";
import path from "node:path";
import {
  ASSETS_DIR,
  SKILLS_DIR,
  getSettings,
  normalizeLlmSettings,
} from "./config.ts";
import { getAssetById, getAssetFilePath } from "./storage.ts";
import type {
  GenerateH3PromptPayload,
  GenerateH3PromptResult,
  LlmSettings,
  LlmSkillStatus,
  PromptGenImageInput,
  ResolvedTaskMode,
} from "../src/shared/types.ts";

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
};

const BASE_SKILL_FILES = [
  "h3-video-prompt-cn/SKILL.md",
  "h3-video-prompt-cn/references/base-en.txt",
  "h3-video-prompt-cn/references/writing-order.md",
  "h3-video-prompt-cn/references/negation-guard.md",
  "h3-camera-motion-lib/references/00-core-discipline.md",
];

const REF_SKILL_FILES = [
  "h3-video-prompt-cn/SKILL.md",
  "h3-video-prompt-cn/references/ref-en.txt",
  "h3-video-prompt-cn/references/reference-image-roles.md",
  "h3-video-prompt-cn/references/writing-order.md",
  "h3-video-prompt-cn/references/negation-guard.md",
  "h3-camera-motion-lib/references/00-core-discipline.md",
];

function readSkillFile(relPath: string): string | null {
  const fullPath = path.join(SKILLS_DIR, ...relPath.split("/"));
  if (!fs.existsSync(fullPath)) return null;
  try {
    return fs.readFileSync(fullPath, "utf-8").trim();
  } catch {
    return null;
  }
}

export function getLlmSkillStatus(): LlmSkillStatus {
  const candidates = [
    "h3-video-prompt-cn/SKILL.md",
    "h3-video-prompt-cn/references/base-en.txt",
    "h3-video-prompt-cn/references/ref-en.txt",
    "h3-video-prompt-cn/references/reference-image-roles.md",
    "h3-video-prompt-cn/references/writing-order.md",
    "h3-video-prompt-cn/references/negation-guard.md",
    "h3-camera-motion-lib/SKILL.md",
    "h3-camera-motion-lib/references/00-core-discipline.md",
  ];
  const loadedFiles = candidates.filter((rel) =>
    fs.existsSync(path.join(SKILLS_DIR, ...rel.split("/")))
  );
  return {
    available: loadedFiles.includes("h3-video-prompt-cn/SKILL.md"),
    skillDir: SKILLS_DIR,
    loadedFiles,
  };
}

function isRefSkillMode(mode: ResolvedTaskMode): boolean {
  return (
    mode === "r2v" ||
    mode === "flr2v" ||
    mode === "v2v" ||
    mode === "rv2v"
  );
}

function buildSystemPrompt(payload: GenerateH3PromptPayload): {
  systemPrompt: string;
  skillMode: "base" | "ref";
} {
  const useRefMode = isRefSkillMode(payload.taskMode);
  const skillMode: "base" | "ref" = useRefMode ? "ref" : "base";
  const filesToLoad = [...(useRefMode ? REF_SKILL_FILES : BASE_SKILL_FILES)];

  if (payload.videos.length > 0) {
    filesToLoad.push("h3-video-prompt-cn/references/video-reference-modes.md");
  }
  if (payload.audios.length > 0) {
    filesToLoad.push("h3-video-prompt-cn/references/audio-reference.md");
  }

  const sections: string[] = [];
  for (const rel of filesToLoad) {
    const content = readSkillFile(rel);
    if (content) {
      sections.push(`===== SKILL FILE: ${rel} =====\n${content}`);
    }
  }

  const modeRequirement = useRefMode
    ? `当前运行模式为【全参考模式 Ref2VA (${payload.taskMode.toUpperCase()})】：
必须严格按官方六段顺序输出：
subject_definitions:
summary:
retention_analysis:
detailed_description:
overall_soundscape:
non_diegetic_music:`
    : payload.taskMode === "i2v"
      ? `当前运行模式为【基础首帧模式 I2VA (I2V)】：
首行必须输出官方对齐句：
For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.
空一行后严格按顺序输出三段：
integrated_multimodal_description:
overall_soundscape:
non_diegetic_music:`
      : payload.taskMode === "fl2v"
        ? `当前运行模式为【基础首尾帧模式 FL2VA (FL2V)】：
如果同时提供首帧与尾帧，首行输出：
How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot N) aligns with the ${payload.durationSec.toFixed(2)}-second mark of the target video.
（其中 N 替换为实际最后一个镜头编号，例如 1）。如果只有尾帧，则按 L2VA 对齐句书写。
空一行后严格按顺序输出三段：
integrated_multimodal_description:
overall_soundscape:
non_diegetic_music:`
        : `当前运行模式为【基础文生视频模式 T2VA (T2V)】：
直接输出三段（无首行图片对齐句）：
integrated_multimodal_description:
overall_soundscape:
non_diegetic_music:`;

  const systemPrompt = `你是 MiniMax H3 视频生成中文提示词专家，严格遵循下方本地加载的 swan7-py/MiniMax-H3-Skills-Local 规范将用户的简单想法与参考素材改写为高质量、可直接提交给 ComfyUI MiniMax H3 节点的完整中文提示词。

【最高优先级输出契约（必须 100% 遵守）】
1. 只输出最终可直接填入 H3 提示词输入框的【纯文本提示词正文】。
2. 严禁输出任何前言、说明、分析报告、参考图映射表、推荐 LoRA 表、提交前须知、待跑后核对或代码块围栏（禁止使用 \`\`\`）。
3. 严禁在正文中使用任何 Markdown 装饰符（禁止 **加粗**、# 标题、- 列表符号、反引号）。
4. 产出语言默认中文：画面、动作、运镜、光影、氛围、声音描述全部使用中文书写；官方字段名（如 subject_definitions / summary / retention_analysis / detailed_description / integrated_multimodal_description / overall_soundscape / non_diegetic_music）、[Shot N]、At MM:SS.mmm、保留标记（fully_preserved / partially_preserved / weak_reference / attribute_transfer / fully_copy）、<Picture N> / <Subject N> / <Video N> / <Audio N>、对白标记 <d>[Chinese] ... </d> 一律保持英文。
5. 严格遵守【否定式禁用令】：绝不使用 L1 裸否定词（如不晃动、不抖动、不动、保持不变、固定不变、不出现、没有晃动等），全部改写为正向描写。
6. 严格遵守【先现先写】与【已定义对象一律用 <Subject N> 回指】铁律；提示词中严禁出现文件路径或文件名。
7. 严格遵守【参考素材去重铁律（极其重要）】：参考素材（<Picture N> / <Video N> / <Audio N>）本身以及它们附带的「绑定提示词」仅供你理解素材身份、设定与画面内容，**严禁将绑定提示词中或参考图中已有的外貌、五官、发型、气质、服装、鞋袜、配色、材质等静态特征描述再次照抄、改写或展开写进最终生成的提示词里**。
   - 在 subject_definitions 中，凡来自参考素材的对象，只用极简的一句话建立标签映射与身份指代即可（例如：“<Subject 1> 是 <Picture 1> 中的少女。” 或 “<Subject 1> 是 <Picture 1> 中的白衣剑客。”），绝对不要在冒号后面罗列发色、刘海、脸型、五官、衣服款式、裤子、鞋子等素材里已有的细节。
   - 在 retention_analysis、summary、detailed_description / integrated_multimodal_description 中，同样禁止重复描写参考素材里已有的静态外貌与衣着，直接用 <Subject N> 回指并聚焦于动作、表情变化、位置关系、互动与运镜（仅当剧情动作直接涉及某部位时可自然提及该动作部位，例如“抬手拨开刘海”“脚步踩在木地板上”）。
   - 对于**没有参考素材的新增元素**（例如用户想法中新出现的场景、新道具、新配角），仍按 H3 规范正常写出具体的视觉与光影描写。
8. 严格匹配请求的视频时长（${payload.durationSec} 秒），节奏与动作数量合理，避免塞入过量动作。
9. ${modeRequirement}

${sections.join("\n\n")}`;

  return { systemPrompt, skillMode };
}

function splitSubfolder(relPath: string): { fileName: string; subfolder: string } {
  const normalized = relPath.replaceAll("\\", "/").replace(/^\/+/, "");
  const idx = normalized.lastIndexOf("/");
  if (idx === -1) {
    return { fileName: normalized, subfolder: "" };
  }
  return {
    subfolder: normalized.slice(0, idx),
    fileName: normalized.slice(idx + 1),
  };
}

async function resolveImageDataUrl(
  img: PromptGenImageInput,
  comfyUrl: string
): Promise<string | null> {
  // 1. Try local asset library by assetId
  if (img.assetId && !img.assetId.startsWith("comfy_")) {
    const asset = getAssetById(img.assetId);
    if (asset) {
      const absPath = getAssetFilePath(asset);
      if (fs.existsSync(absPath)) {
        try {
          const buf = fs.readFileSync(absPath);
          const ext = path.extname(absPath).toLowerCase();
          const mime = asset.mimeType || MIME_BY_EXT[ext] || "image/png";
          return `data:${mime};base64,${buf.toString("base64")}`;
        } catch {
          // fallback below
        }
      }
    }
  }

  // 2. Try local /media/assets/... URL
  if (img.url && img.url.startsWith("/media/assets/")) {
    try {
      const relDecoded = img.url
        .slice("/media/assets/".length)
        .split("/")
        .map((seg) => decodeURIComponent(seg))
        .join("/");
      const absPath = path.resolve(ASSETS_DIR, ...relDecoded.split("/"));
      const rootResolved = path.resolve(ASSETS_DIR);
      if (
        absPath.startsWith(rootResolved + path.sep) &&
        fs.existsSync(absPath)
      ) {
        const buf = fs.readFileSync(absPath);
        const ext = path.extname(absPath).toLowerCase();
        const mime = MIME_BY_EXT[ext] || "image/png";
        return `data:${mime};base64,${buf.toString("base64")}`;
      }
    } catch {
      // fallback below
    }
  }

  // 3. Try ComfyUI input media
  if (img.comfyRelPath) {
    try {
      const { fileName, subfolder } = splitSubfolder(img.comfyRelPath);
      const q = new URLSearchParams({
        filename: fileName,
        subfolder,
        type: "input",
      });
      const resp = await fetch(`${comfyUrl}/view?${q.toString()}`);
      if (resp.ok) {
        const buf = Buffer.from(await resp.arrayBuffer());
        const mime = resp.headers.get("content-type") || "image/png";
        return `data:${mime};base64,${buf.toString("base64")}`;
      }
    } catch {
      // ignore
    }
  }

  return null;
}

function buildAuthHeaders(llm: LlmSettings): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (llm.apiKey) {
    headers["Authorization"] = `Bearer ${llm.apiKey}`;
  }
  return headers;
}

function cleanGeneratedPrompt(raw: string): string {
  let text = (raw || "").trim();
  // Strip <think>...</think> blocks from reasoning models
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  // Strip wrapping markdown code fence if the model added one
  const fenceMatch = /^```[a-zA-Z0-9_-]*\s*\r?\n([\s\S]*?)\r?\n```\s*$/.exec(text);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }
  // Remove accidental markdown bold markers inside prompt body
  text = text.replace(/\*\*([^*\n]+)\*\*/g, "$1");
  return text.trim();
}

export async function fetchLlmModels(
  override?: Partial<LlmSettings>
): Promise<string[]> {
  const settings = getSettings();
  const llm = normalizeLlmSettings(override, settings.llm);
  const url = `${llm.baseUrl}/models`;

  const res = await fetch(url, {
    method: "GET",
    headers: buildAuthHeaders(llm),
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`拉取模型失败 (HTTP ${res.status}): ${body.slice(0, 200)}`);
  }

  const json = (await res.json()) as {
    data?: Array<{ id?: string }>;
    models?: Array<{ id?: string; name?: string }>;
  };

  const rawList = Array.isArray(json.data)
    ? json.data.map((m) => m.id || "")
    : Array.isArray(json.models)
      ? json.models.map((m) => m.id || m.name || "")
      : [];

  return Array.from(new Set(rawList.filter(Boolean))).sort((a, b) =>
    a.localeCompare(b)
  );
}

export async function testLlmConnection(
  override?: Partial<LlmSettings>
): Promise<{ ok: boolean; message: string; modelsCount?: number }> {
  const settings = getSettings();
  const llm = normalizeLlmSettings(override, settings.llm);

  try {
    if (llm.model) {
      const res = await fetch(`${llm.baseUrl}/chat/completions`, {
        method: "POST",
        headers: buildAuthHeaders(llm),
        body: JSON.stringify({
          model: llm.model,
          messages: [{ role: "user", content: "回复 OK" }],
          max_tokens: 16,
          temperature: 0,
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        return {
          ok: false,
          message: `接口返回 HTTP ${res.status}: ${body.slice(0, 200)}`,
        };
      }
      return {
        ok: true,
        message: `连接成功，模型 ${llm.model} 响应正常`,
      };
    }

    const models = await fetchLlmModels(llm);
    return {
      ok: true,
      message: `接口连通成功，检测到 ${models.length} 个模型（请选择或填写模型名称）`,
      modelsCount: models.length,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

function formatRoleLabel(role: PromptGenImageInput["role"]): string {
  if (role === "startFrame") return "首帧";
  if (role === "endFrame") return "尾帧";
  return "参考图";
}

export async function generateH3Prompt(
  payload: GenerateH3PromptPayload
): Promise<GenerateH3PromptResult> {
  const settings = getSettings();
  const llm = settings.llm;

  if (!llm.baseUrl) {
    throw new Error("请先在设置中配置第三方 LLM 的 API 地址");
  }
  if (!llm.model) {
    throw new Error("请先在设置中选择或填写第三方 LLM 模型名称");
  }

  const { systemPrompt, skillMode } = buildSystemPrompt(payload);

  const lines: string[] = [
    `【镜头参数】`,
    `- 任务模式：${payload.taskMode.toUpperCase()}`,
    `- 视频时长：${payload.durationSec} 秒`,
    `- 画幅比例：${payload.ratio}`,
    ``,
    `【用户核心想法】`,
    payload.idea.trim(),
  ];

  if (payload.existingPrompt && payload.existingPrompt.trim()) {
    lines.push(
      ``,
      `【镜头当前补充描述（仅供参考，如有冲突以用户核心想法为准）】`,
      payload.existingPrompt.trim()
    );
  }

  if (payload.images.length > 0) {
    lines.push(
      ``,
      `【接入的图片素材与绑定提示词（仅供理解身份与画面参考，严禁将下方的外貌/服饰/特征描述重复写进最终生成的提示词）】`
    );
    for (const img of payload.images) {
      const roleText = formatRoleLabel(img.role);
      const bp = img.boundPrompt?.trim()
        ? img.boundPrompt.trim()
        : "（未填写绑定提示词，请结合识图画面或上下文做极简身份映射即可）";
      lines.push(`- ${img.tag}（角色：${roleText}）：绑定提示词 = ${bp}`);
    }
  }

  if (payload.videos.length > 0) {
    lines.push(``, `【接入的视频素材】`);
    for (const v of payload.videos) {
      const bp = v.boundPrompt?.trim() ? `，绑定提示词 = ${v.boundPrompt.trim()}` : "";
      lines.push(`- ${v.tag}（角色：${v.role}）${bp}`);
    }
  }

  if (payload.audios.length > 0) {
    lines.push(``, `【接入的音频素材】`);
    for (const a of payload.audios) {
      const bp = a.boundPrompt?.trim() ? `，绑定提示词 = ${a.boundPrompt.trim()}` : "";
      lines.push(`- ${a.tag}（角色：${a.role}）${bp}`);
    }
  }

  lines.push(
    ``,
    `请严格按照 MiniMax H3 中文提示词规范直接输出完整的最终提示词正文（不要输出任何解释或 Markdown 围栏；切记：参考素材及其绑定提示词里已有的外貌、发型、服饰等静态特征描述不要再次出现在生成的提示词中，subject_definitions 对参考素材只做极简身份映射）。`
  );

  const userText = lines.join("\n");

  let visionImageCount = 0;
  let userContent: string | Array<Record<string, unknown>> = userText;

  if (llm.enableVision && payload.images.length > 0) {
    const parts: Array<Record<string, unknown>> = [
      { type: "text", text: userText },
    ];

    for (const img of payload.images) {
      const dataUrl = await resolveImageDataUrl(img, settings.comfyUrl);
      if (dataUrl) {
        visionImageCount += 1;
        const roleText = formatRoleLabel(img.role);
        const bpNote = img.boundPrompt?.trim()
          ? `，绑定提示词：${img.boundPrompt.trim()}`
          : "";
        parts.push({
          type: "text",
          text: `参考图 ${img.tag}（${roleText}${bpNote}）：`,
        });
        parts.push({
          type: "image_url",
          image_url: { url: dataUrl },
        });
      }
    }

    if (visionImageCount > 0) {
      userContent = parts;
    }
  }

  const reqBody = {
    model: llm.model,
    temperature: llm.temperature ?? 0.5,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
  };

  const resp = await fetch(`${llm.baseUrl}/chat/completions`, {
    method: "POST",
    headers: buildAuthHeaders(llm),
    body: JSON.stringify(reqBody),
    signal: AbortSignal.timeout(180000),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(
      `第三方 LLM 调用失败 (HTTP ${resp.status}): ${errText.slice(0, 300)}`
    );
  }

  const data = (await resp.json()) as {
    choices?: Array<{
      message?: {
        content?:
          | string
          | Array<{ type?: string; text?: string }>;
      };
    }>;
    error?: { message?: string };
  };

  if (data.error?.message) {
    throw new Error(`LLM 返回错误: ${data.error.message}`);
  }

  const rawContent = data.choices?.[0]?.message?.content;
  let text = "";
  if (typeof rawContent === "string") {
    text = rawContent;
  } else if (Array.isArray(rawContent)) {
    text = rawContent
      .map((part) => (typeof part?.text === "string" ? part.text : ""))
      .join("\n");
  }

  const cleaned = cleanGeneratedPrompt(text);
  if (!cleaned) {
    throw new Error("第三方 LLM 返回了空内容，请检查模型配置或重试");
  }

  return {
    prompt: cleaned,
    usedVision: visionImageCount > 0,
    visionImageCount,
    skillMode,
    model: llm.model,
  };
}
