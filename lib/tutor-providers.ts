export const tutorProviders = {
  glm: { label: "智谱 GLM", models: "GLM-4.7-Flash（文字）和 GLM-4.6V-Flash（图片）", keyUrl: "https://bigmodel.cn/usercenter/proj-mgmt/apikeys" },
  deepseek: { label: "DeepSeek", models: "DeepSeek Flash", keyUrl: "https://platform.deepseek.com/api_keys" },
  kimi: { label: "Kimi", models: "Kimi K3.1 Pro", keyUrl: "https://platform.kimi.com/" },
  qwen: { label: "阿里千问", models: "Qwen3.8-Flash", keyUrl: "https://bailian.console.aliyun.com/" },
  doubao: { label: "豆包", models: "Doubao Seed 2.0 Lite", keyUrl: "https://console.volcengine.com/ark/region:cn-beijing/apiKey" },
  hunyuan: { label: "腾讯混元", models: "混元 A13B（文字）和 HY Vision 1.5 Instruct（图片）", keyUrl: "https://console.cloud.tencent.com/hunyuan/api-key" },
} as const;

export type TutorProvider = keyof typeof tutorProviders;
export const defaultTutorProvider: TutorProvider = "glm";
export const tutorProviderHeader = "X-MathLab-Provider";
export const qwenWorkspaceHeader = "X-MathLab-Qwen-Workspace";
export const isQwenWorkspace = (value: string) => /^llm-[a-z0-9]{1,59}$/.test(value);

export function isTutorProvider(value: string | null): value is TutorProvider {
  return value !== null && Object.hasOwn(tutorProviders, value);
}
