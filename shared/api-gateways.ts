export const API_GATEWAYS = {
  opengateway: {
    label: "OpenGateway",
    keyEnv: "OPENGATEWAY_API_KEY",
    keyUrl: "https://opengateway.ai/docs/platform/api-keys",
    baseUrl: "https://apis.opengateway.ai/v1",
    modelsUrl: "https://apis.opengateway.ai/v1/models",
    messagesUrl: "https://apis.opengateway.ai/v1/messages",
  },
  opencode: {
    label: "OpenCode",
    keyEnv: "OPENCODE_API_KEY",
    keyUrl: "https://opencode.ai/auth",
    baseUrl: "https://opencode.ai/inference/openai/v1",
    modelsUrl: "https://opencode.ai/inference/v1/models",
    messagesUrl: "https://opencode.ai/inference/anthropic/v1/messages",
  },
  infistar: {
    label: "Infistar",
    keyEnv: "INFISTAR_API_KEY",
    keyUrl: "https://doc.infistar.ai/en/api-overview",
    baseUrl: "https://infistar.ai/v1",
    modelsUrl: "https://infistar.ai/v1/models",
    messagesUrl: "https://infistar.ai/v1/messages",
  },
  bedrock: {
    label: "AWS Bedrock",
    keyEnv: "AWS_BEARER_TOKEN_BEDROCK",
    keyUrl: "https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html",
    baseUrl: "https://bedrock-mantle.us-east-1.api.aws/v1",
    modelsUrl: "https://bedrock-mantle.us-east-1.api.aws/v1/models",
    messagesUrl: "https://bedrock-mantle.us-east-1.api.aws/anthropic/v1/messages",
  },
} as const;

export type ApiGatewayBackend = keyof typeof API_GATEWAYS;
export const API_GATEWAY_BACKENDS = Object.keys(API_GATEWAYS) as ApiGatewayBackend[];

export function isApiGatewayBackend(backend: unknown): backend is ApiGatewayBackend {
  return typeof backend === "string" && Object.prototype.hasOwnProperty.call(API_GATEWAYS, backend);
}

export function gatewayChatBaseUrl(backend: ApiGatewayBackend, model: string): string {
  const { baseUrl } = API_GATEWAYS[backend];
  // Mantle lists both path families through /v1/models. GPT OSS remains on /v1.
  const usesOpenAiPath = /^(?:openai\.gpt-(?!oss-)|google\.gemma-)/i.test(model);
  return backend === "bedrock" && usesOpenAiPath ? baseUrl.replace(/\/v1$/, "/openai/v1") : baseUrl;
}
