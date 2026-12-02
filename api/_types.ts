/**
 * _types.ts - shared Zod schemas for the optional Cloud AI endpoints.
 * Relative imports use .js extensions (required by NodeNext / ESM on Vercel).
 *
 * The browser app does NOT depend on these endpoints: Local Smart Extract
 * (src/lib/localAgent.ts) is the default. These only run when the deployment sets
 * CLOUD_AI_ENABLED=true and the user opts in.
 */

import { z } from 'zod'

export const CartridgeIdSchema = z.enum(['coding', 'studying', 'youtube', 'gaming', 'work'])
export type CartridgeId = z.infer<typeof CartridgeIdSchema>

// -- Task item (mirrors src/types/bios.ts) -----------------------------------

export const TaskItemSchema = z.object({
  id: z.string().min(1).max(80),
  text: z.string().min(1).max(400),
  done: z.boolean(),
  source: CartridgeIdSchema.optional(),
  createdAt: z.string().max(40),
})
export type TaskItem = z.infer<typeof TaskItemSchema>

// -- /api/agent/extract ------------------------------------------------------

export const ExtractRequestSchema = z.object({
  sourceMode: CartridgeIdSchema,
  targetMode: CartridgeIdSchema,
  rawNotes: z.string().max(8000),
  videoTitle: z.string().max(300).optional(),
})
export type ExtractRequest = z.infer<typeof ExtractRequestSchema>

export const ExtractResponseSchema = z.object({
  items: z.array(TaskItemSchema).min(1).max(8),
  summary: z.string().min(1).max(400),
})
export type ExtractResponse = z.infer<typeof ExtractResponseSchema>

/** What we accept back from the model. Only `text` is trusted; ids and dates are ours. */
export const LlmExtractSchema = z.object({
  items: z.array(z.object({ text: z.string().min(1).max(200) })).min(1).max(8),
  summary: z.string().min(1).max(300),
})

// -- /api/agent/brief --------------------------------------------------------

export const BriefRequestSchema = z.object({
  mode: CartridgeIdSchema,
  scratchpad: z.string().max(8000),
  tasks: z.array(TaskItemSchema).max(50),
})
export type BriefRequest = z.infer<typeof BriefRequestSchema>

const Bullet = z.string().min(1).max(200)

export const BriefResponseSchema = z.object({
  bullets: z.tuple([Bullet, Bullet, Bullet]),
})
export type BriefResponse = z.infer<typeof BriefResponseSchema>
