/**
 * _types.ts — shared Zod schemas for Vercel AI agent endpoints.
 * Imported by extract.ts and brief.ts.
 * Uses .js extensions on relative imports (required by NodeNext moduleResolution).
 */

import { z } from 'zod'

// ── Shared primitive ──────────────────────────────────────────────────────────

export const CartridgeIdSchema = z.enum([
  'coding', 'studying', 'youtube', 'gaming', 'work',
])
export type CartridgeId = z.infer<typeof CartridgeIdSchema>

// ── Task item (mirrors src/types/bios.ts TaskItemSchema) ─────────────────────

export const TaskItemSchema = z.object({
  id:        z.string().min(1),
  text:      z.string().min(1),
  done:      z.boolean(),
  source:    CartridgeIdSchema.optional(),
  createdAt: z.string(),
})
export type TaskItem = z.infer<typeof TaskItemSchema>

// ── /api/agent/extract ────────────────────────────────────────────────────────

export const ExtractRequestSchema = z.object({
  sourceMode: CartridgeIdSchema,
  targetMode: CartridgeIdSchema,
  rawNotes:   z.string(),
  videoTitle: z.string().optional(),
})
export type ExtractRequest = z.infer<typeof ExtractRequestSchema>

export const ExtractResponseSchema = z.object({
  items:   z.array(TaskItemSchema).min(1),
  summary: z.string().min(1),
})
export type ExtractResponse = z.infer<typeof ExtractResponseSchema>

// ── /api/agent/brief ─────────────────────────────────────────────────────────

export const BriefRequestSchema = z.object({
  mode:       CartridgeIdSchema,
  scratchpad: z.string(),
  tasks:      z.array(TaskItemSchema),
})
export type BriefRequest = z.infer<typeof BriefRequestSchema>

export const BriefResponseSchema = z.object({
  bullets: z.tuple([z.string(), z.string(), z.string()]),
})
export type BriefResponse = z.infer<typeof BriefResponseSchema>
