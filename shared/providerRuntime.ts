export function runtimeForProvider(provider?: string) {
  switch (provider) {
    case 'cli_claude': case 'acp_claude': return 'acp_claude';
    case 'cli_codex': case 'acp_codex': return 'acp_codex';
    case 'acp_gemini': return 'acp_gemini';
    default: return 'native';
  }
}

export function providerCheck(provider: string, key?: string | null) {
  const runtime = runtimeForProvider(provider);
  if (runtime !== 'native') return runtime;
  const variable = key?.trim().toLowerCase();
  if (variable && !['anthropic_api_key', 'openai_api_key', 'gemini_api_key'].includes(variable)) return 'env_' + variable;
  if (variable) return 'env_' + variable.replace('_api_key', '');
  return provider === 'google' ? 'env_gemini' : 'env_' + provider;
}
