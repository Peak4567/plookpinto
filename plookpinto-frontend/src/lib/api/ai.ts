/**
 * Thin wrapper around the `ai-chat` Edge Function (supabase/DESIGN-V2.md E.8), used by
 * `ai-chat/index.tsx`.
 */
import { callEdge } from './core';
import type { AiChatInput, AiChatOutput } from '../../types/api';

export function sendAiChatMessage(input: AiChatInput): Promise<AiChatOutput> {
  return callEdge<AiChatOutput>('ai-chat', { ...input });
}
